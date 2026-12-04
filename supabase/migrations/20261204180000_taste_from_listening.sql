-- Your taste profile learns from everything you play in Hooked (YY, 2026-12-04; first version 20261129220000).
-- New in my_taste:
--   * how much of each episode you heard: most of it (75%+) counts nearly like finishing; a good part (40%+) a little
--   * jumping over 30%+ of an episode halves what it counts
--   * binges (3+ episodes of one show within 7 days) and digging into episodes 2+ months old count extra
--   * stopping early and not coming back for 3 days counts a little against the show, like quitting in 3 minutes
--   * Home's grey X ("Not interested") on an episode counts a little against its show
--   * an autolog with no stars no longer adds a second point on top of finishing
--   * loved_episodes (for the guests you keep hearing: For You's "More with …" and Wrapped), and Wrapped's binge of the
--     month and shows you gave up on
-- Still private: only your own activity shapes your own picks. Nothing new is collected.
-- For You gets a new kind of pick, 'guests'.

alter table public.pick_events drop constraint if exists pick_events_source_check;
alter table public.pick_events add constraint pick_events_source_check
  check (source in ('loved', 'twins', 'also', 'friends', 'topics', 'popular', 'new', 'guests'));

create or replace function public.record_picks(p_picks jsonb)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or jsonb_typeof(p_picks) <> 'array' then return; end if;
  insert into public.pick_events (user_id, episode_ref, source)
  select me, p.ref, p.source
  from (select distinct on (x->>'ref') x->>'ref' as ref, x->>'source' as source
        from jsonb_array_elements(p_picks) with ordinality as a(x, n)
        where n <= 20) p
  join public.episodes e on e.id = p.ref
  where p.source in ('loved', 'twins', 'also', 'friends', 'topics', 'popular', 'new', 'guests')
  on conflict do nothing;
end $$;

create or replace function public.my_taste(p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  tz text := 'UTC';
  result jsonb;
begin
  if me is null then return null; end if;
  begin
    perform now() at time zone p_tz;
    tz := p_tz;
  exception when others then
    tz := 'UTC';
  end;

  with
  -- each episode you've played here, once: how much you heard, how much of it that was, how much you jumped over, when
  listens as (
    select l.episode_ref, e.show_id, bool_or(l.finished) as finished, sum(l.heard_seconds)::int as heard,
           sum(l.skipped_seconds)::int as skipped, coalesce(nullif(max(l.duration), 0), e.duration_seconds) as len,
           min(l.started_at) as first_play, max(l.started_at) as last_play, e.published_at
    from public.listening_sessions l join public.episodes e on e.id = l.episode_ref
    where l.user_id = me and l.heard_seconds > 0
    group by l.episode_ref, e.show_id, e.published_at, e.duration_seconds
  ),
  -- share: how much of the episode you heard (0 to 1, null when its length is unknown); skimmed: jumped over 30%+ of it
  heard_share as (
    select *, case when len > 0 then least(1, heard::numeric / len) end as share,
           coalesce(len > 0 and skipped >= 0.3 * len, false) as skimmed
    from listens
  ),
  -- episodes you really listened to: 10+ minutes, or to the end
  engaged as (select * from heard_share where finished or heard >= 600),
  -- binges: the most episodes of one show you got into within 7 days (3 or more counts)
  binges as (
    select distinct on (show_id) show_id, n, at
    from (select a.show_id, a.first_play as at, count(distinct b.episode_ref) as n
          from engaged a join engaged b on b.show_id = a.show_id
            and b.first_play > a.first_play - interval '7 days' and b.first_play <= a.first_play
          group by a.show_id, a.episode_ref, a.first_play) x
    where n >= 3 and show_id is not null
    order by show_id, n desc, at desc
  ),
  -- digging into the back catalog: episodes that were 2+ months old when you played them (at most 3 per show)
  dug as (
    select show_id, first_play from (
      select show_id, first_play, row_number() over (partition by show_id order by first_play desc) as k
      from engaged where published_at is not null and first_play - published_at > interval '60 days'
    ) x where k <= 3
  ),
  my_logs as (
    select g.episode_ref, e.show_id, g.rating, g.hook, g.logged_at, coalesce(g.auto, false) as auto
    from public.logs g join public.episodes e on e.id = g.episode_ref
    where g.user_id = me
  ),
  -- every signal as (show, points, when, kind); see the plan's table (2026-12-04: how much you heard, binges, old
  -- episodes, skipping, giving up halfway and Home's "Not interested" added)
  signals as (
    -- to the end: 3 (half that if you jumped over a lot of it)
    select show_id, case when skimmed then 1.5 else 3 end::numeric as pts, last_play as at, 'finished' as kind
    from heard_share where finished
    union all
    -- most of it, not quite to the end: 2.5; a good part (40%+, or 20+ minutes): 1; halved when skimmed
    select show_id, (case when share >= 0.75 then 2.5 else 1 end) * (case when skimmed then 0.5 else 1 end), last_play,
           'listened'
    from heard_share where not finished and (share >= 0.4 or heard >= 1200)
    union all
    -- a quick no: started and gave up inside 3 minutes (at most one a day per show)
    select show_id, -1, max(first_play), 'quit'
    from heard_share where not finished and heard < 180
    group by show_id, (first_play at time zone tz)::date
    union all
    -- a slower no: stopped before 40% and 20 minutes, and didn't come back for 3 days (at most one a day per show)
    select show_id, -0.5, max(last_play), 'gave_up'
    from heard_share
    where not finished and heard >= 180 and heard < 1200 and coalesce(share, 0) < 0.4 and last_play < now() - interval '3 days'
    group by show_id, (last_play at time zone tz)::date
    union all
    select show_id, 3, at, 'binge' from binges
    union all
    select show_id, 1, first_play, 'dug' from dug
    union all
    select show_ref, 4, now(), 'hooked' from public.hooked_shows where user_id = me
    union all
    -- stars; a log with no stars counts 1, except one Hooked made for you (autolog), already counted as finished
    select show_id, case when rating >= 5 then 3 when rating >= 4 then 2 when rating >= 3 then 0.5 when rating > 0 then -2 else 1 end,
           logged_at, 'rated'
    from my_logs where not (auto and coalesce(rating, 0) = 0)
    union all
    select show_id, 1, logged_at, 'wrote' from my_logs where coalesce(btrim(hook), '') <> ''
    union all
    select coalesce(e.show_id, i.show_ref), 1, i.created_at, 'queued'
    from public.list_items i left join public.episodes e on e.id = i.episode_ref where i.user_id = me
    union all
    select e.show_id, 1, r.created_at, 'queued'
    from public.reactions r join public.episodes e on e.id = r.episode_ref where r.user_id = me and r.kind = 'adding'
    union all
    select e.show_id, 2, r.created_at, 'sent'
    from public.recommendations r join public.episodes e on e.id = r.episode_ref where r.from_id = me
    union all
    -- something a friend sent you that you then played
    select e.show_id, 1, r.created_at, 'sent_played'
    from public.recommendations r join public.episodes e on e.id = r.episode_ref
    where r.to_id = me and exists (select 1 from listens l where l.episode_ref = r.episode_ref and l.first_play >= r.created_at)
    union all
    select show_ref, -4, created_at, 'not_for_me' from public.not_for_me where user_id = me
    union all
    -- Home's grey X on an episode: a small no for its show
    select e.show_id, -1, n.created_at, 'not_interested'
    from public.not_interested_episodes n join public.episodes e on e.id = n.episode_ref where n.user_id = me
  ),
  scored as (
    select show_id,
           -- hooked shows stay strong: their points never fade below half
           sum(pts * case when kind = 'hooked' then 1 else greatest(0.05, power(0.5, extract(epoch from now() - at) / 86400 / 60)) end) as score,
           count(*) filter (where kind = 'finished') as finished,
           bool_or(kind = 'hooked') as hooked,
           avg(pts) filter (where kind = 'rated') as rated_pts
    from signals where show_id is not null
    group by show_id
  ),
  shows_out as (
    select s.show_id, round(s.score::numeric, 2) as score, s.finished, s.hooked, sh.categories,
           (select round(avg(g.rating)::numeric, 1) from my_logs g where g.show_id = s.show_id and g.rating > 0) as avg_rating
    from scored s join public.shows sh on sh.id = s.show_id
  ),
  cats as (
    select c.name, round(sum(o.score)::numeric, 2) as score
    from shows_out o
    cross join lateral jsonb_array_elements_text(case when jsonb_typeof(o.categories) = 'array' then o.categories else '[]'::jsonb end) as c(name)
    where o.score > 0
    group by c.name order by score desc limit 12
  ),
  hidden as (
    select show_ref as show_id from public.not_for_me where user_id = me and created_at > now() - interval '90 days'
    union select show_id from shows_out where score <= -2
  ),
  blocked as (
    select blocked_id as id from public.blocks where blocker_id = me
    union select blocker_id from public.blocks where blocked_id = me
  ),

  -- ---------- taste twins, from public logs only ----------
  -- Two people who logged the same episode count as closer the nearer their stars are; each show you both logged
  -- adds a little.
  ep_overlap as (
    select o.user_id, count(*) as shared,
           sum(case when m.rating > 0 and o.rating > 0 then 1 - abs(m.rating - o.rating) / 4.0 else 0.5 end) as agree,
           count(*) filter (where m.rating >= 4 and o.rating >= 4) as both_loved
    from my_logs m join public.logs o on o.episode_ref = m.episode_ref and o.user_id <> me
    group by o.user_id
  ),
  show_overlap as (
    select o.user_id, count(distinct e.show_id) as shows
    from public.logs o join public.episodes e on e.id = o.episode_ref
    where o.user_id <> me and e.show_id in (select show_id from my_logs)
    group by o.user_id
  ),
  twins as (
    select p.id as user_id, p.handle,
           coalesce(eo.agree, 0) + 0.3 * coalesce(so.shows, 0) as sim,
           coalesce(eo.shared, 0)::int as shared, coalesce(eo.both_loved, 0)::int as both_loved, coalesce(so.shows, 0)::int as shows
    from public.profiles p
    left join ep_overlap eo on eo.user_id = p.id
    left join show_overlap so on so.user_id = p.id
    where p.id <> me and p.handle is not null and p.id not in (select id from blocked)
      and (coalesce(eo.shared, 0) >= 2 or coalesce(so.shows, 0) >= 3)
    order by sim desc limit 12
  ),
  -- what your twins rated 4+ lately that you haven't logged
  twin_picks as (
    select o.episode_ref, sum(t.sim * o.rating / 5) as score,
           (array_agg(t.handle order by t.sim desc))[1] as who, max(o.rating) as rating
    from twins t join public.logs o on o.user_id = t.user_id
    join public.episodes e on e.id = o.episode_ref
    where o.rating >= 4 and o.logged_at > now() - interval '120 days'
      and o.episode_ref not in (select episode_ref from my_logs)
      and e.show_id not in (select show_id from hidden)
    group by o.episode_ref order by score desc limit 15
  ),

  -- ---------- fans of your shows also loved (public logs only) ----------
  my_top as (select show_id from shows_out where score > 0 order by score desc limit 8),
  fans as (
    select distinct o.user_id, e.show_id as because
    from public.logs o join public.episodes e on e.id = o.episode_ref
    where e.show_id in (select show_id from my_top) and o.rating >= 4 and o.user_id <> me
      and o.user_id not in (select id from blocked)
  ),
  also_eps as (
    select o.episode_ref, e.show_id, count(distinct f.user_id) as fans, avg(o.rating) as rating,
           (array_agg(f.because order by f.because))[1] as because
    from fans f join public.logs o on o.user_id = f.user_id and o.rating >= 4
    join public.episodes e on e.id = o.episode_ref
    where e.show_id not in (select show_id from shows_out)
      and e.show_id not in (select show_id from hidden)
    group by o.episode_ref, e.show_id
  ),
  -- the best-loved episode of each such show
  also_picks as (
    select distinct on (show_id) episode_ref, show_id, fans, because
    from also_eps order by show_id, fans desc, rating desc
  ),

  -- ---------- what For You learned: how often each kind of pick worked for you ----------
  -- A pick "worked" if you played 2+ minutes of it, logged it or added it to Up next within a week of seeing it.
  picks as (
    select p.source,
           exists (select 1 from listens l where l.episode_ref = p.episode_ref and l.last_play >= p.shown_at
                     and l.first_play < p.shown_at + interval '7 days' and (l.heard >= 120 or l.finished))
           or exists (select 1 from my_logs g where g.episode_ref = p.episode_ref and g.logged_at >= p.shown_at
                        and g.logged_at < p.shown_at + interval '14 days')
           or exists (select 1 from public.list_items i where i.user_id = me and i.episode_ref = p.episode_ref and i.created_at >= p.shown_at)
           as won
    from (select distinct on (episode_ref) episode_ref, source, shown_at from public.pick_events
          where user_id = me and shown_at > now() - interval '60 days' order by episode_ref, shown_at) p
  ),

  -- ---------- for Wrapped ----------
  recent as (select * from listens where last_play > now() - interval '30 days'),
  first_by_show as (select show_id, min(first_play) as first from listens group by show_id),
  regulars as (
    select l.show_id, count(distinct date_trunc('week', l.first_play at time zone tz)) as weeks,
           percentile_cont(0.5) within group (order by extract(epoch from l.first_play - l.published_at) / 3600)
             filter (where l.published_at is not null and l.first_play - l.published_at between interval '0' and interval '30 days') as lag_hours
    from listens l where l.show_id is not null group by l.show_id
  ),
  -- episodes you loved (to the end, most of it, or 4+ stars), newest first: For You and Wrapped look for the guests
  -- in their titles
  loved_eps as (
    select episode_ref, max(at) as at from (
      select episode_ref, last_play as at from heard_share where (finished and not skimmed) or share >= 0.75
      union all select episode_ref, logged_at from my_logs where rating >= 4
    ) x group by episode_ref order by at desc limit 25
  ),
  -- shows you tried a few times this season and always gave up on (never finished one)
  gave_up as (
    select h.show_id, count(*) as n from heard_share h
    where not h.finished and h.heard < 1200 and coalesce(h.share, 0) < 0.4 and h.last_play > now() - interval '90 days'
      and h.last_play < now() - interval '3 days' and h.show_id is not null
      and not exists (select 1 from heard_share f where f.show_id = h.show_id and (f.finished or f.share >= 0.75))
      and h.show_id not in (select show_ref from public.hooked_shows where user_id = me)
    group by h.show_id having count(*) >= 2
  ),
  vs as (
    select count(*) as n, avg(m.rating) as mine, avg(o.others) as theirs
    from my_logs m
    join (select episode_ref, avg(rating) as others from public.logs where user_id <> me and rating > 0 group by episode_ref) o
      on o.episode_ref = m.episode_ref
    where m.rating > 0
  )

  select jsonb_build_object(
    'shows', coalesce((select jsonb_agg(jsonb_build_object('id', o.show_id, 'score', o.score, 'finished', o.finished,
                         'hooked', o.hooked, 'rating', o.avg_rating) order by o.score desc)
                       from (select * from shows_out where score > 0 order by score desc limit 40) o), '[]'::jsonb),
    'hidden', coalesce((select jsonb_agg(show_id) from hidden), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'score', score) order by score desc) from cats), '[]'::jsonb),
    'typical_length', (select round(percentile_cont(0.5) within group (order by e.duration_seconds))::int
                       from listens l join public.episodes e on e.id = l.episode_ref where e.duration_seconds > 0),
    'twins', coalesce((select jsonb_agg(jsonb_build_object('handle', handle, 'shared', shared, 'both_loved', both_loved, 'shows', shows)
                         order by sim desc) from (select * from twins limit 3) t), '[]'::jsonb),
    'twin_picks', coalesce((select jsonb_agg(jsonb_build_object('ref', episode_ref, 'who', who, 'rating', rating) order by score desc) from twin_picks), '[]'::jsonb),
    'also_picks', coalesce((select jsonb_agg(jsonb_build_object('ref', a.episode_ref, 'fans', a.fans, 'because', s.title)
                              order by a.fans desc)
                            from (select * from also_picks order by fans desc limit 12) a join public.shows s on s.id = a.because), '[]'::jsonb),
    'loved_episodes', coalesce((select jsonb_agg(jsonb_build_object('ref', e.id, 'title', e.title, 'show_id', s.id, 'show', s.title)
                                  order by le.at desc)
                                from loved_eps le join public.episodes e on e.id = le.episode_ref
                                left join public.shows s on s.id = e.show_id), '[]'::jsonb),
    'learned', coalesce((select jsonb_object_agg(source, jsonb_build_object('shown', shown, 'won', won))
                         from (select source, count(*)::int as shown, count(*) filter (where won)::int as won from picks group by source) x), '{}'::jsonb),
    'wrapped', jsonb_build_object(
      'recent_seconds', coalesce((select sum(heard) from recent), 0)::int,
      'new_show_seconds', coalesce((select sum(r.heard) from recent r join first_by_show f on f.show_id = r.show_id
                                    where f.first > now() - interval '30 days'), 0)::int,
      'started', (select count(*) from listens where heard >= 120 or finished)::int,
      'finished', (select count(*) from listens where finished)::int,
      'regulars', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'image', s.image_url,
                              'podcastindex_id', s.podcastindex_id, 'weeks', r.weeks, 'lag_hours', round(r.lag_hours::numeric))
                              order by r.weeks desc, r.lag_hours nulls last)
                            from (select * from regulars where weeks >= 3 order by weeks desc limit 3) r
                            join public.shows s on s.id = r.show_id), '[]'::jsonb),
      'binge', (select jsonb_build_object('id', s.id, 'title', s.title, 'image', s.image_url, 'podcastindex_id', s.podcastindex_id, 'n', b.n)
                from binges b join public.shows s on s.id = b.show_id
                where b.at > now() - interval '30 days' order by b.n desc, b.at desc limit 1),
      'gave_up', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'title', s.title, 'n', g.n) order by g.n desc)
                           from (select * from gave_up order by n desc limit 3) g join public.shows s on s.id = g.show_id), '[]'::jsonb),
      'vs', (select jsonb_build_object('n', n, 'mine', round(mine::numeric, 2), 'theirs', round(theirs::numeric, 2)) from vs where n >= 3)
    )
  ) into result;
  return result;
end $$;

-- create or replace keeps the earlier grants; said again so this file stands on its own.
revoke execute on function public.record_picks(jsonb) from public, anon, authenticated;
revoke execute on function public.my_taste(text) from public, anon, authenticated;
grant execute on function public.record_picks(jsonb) to authenticated;
grant execute on function public.my_taste(text) to authenticated;
