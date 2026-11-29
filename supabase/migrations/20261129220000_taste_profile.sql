-- Your taste profile: one private picture of what each person likes, read by For You and by Wrapped (YY, 2026-11-29).
-- Plan: "Hooked: smarter Wrapped and For You" (Claude Docs).
--
-- Every action adds points to a show: finishing an episode counts more than a star rating, and points fade by half
-- every 60 days. Matching between people (taste twins, "fans of this also loved") uses public logs only (Erin,
-- 2026-11-11): nobody's private listening shapes anyone else's picks. Your own listening shapes only your own.
--
-- Two new private tables, closed to the app like listening_sessions (written through functions, never read back):
--   pick_events: which For You picks were shown, and from which source, so For You can learn what works for you.
--   not_for_me:  shows you said "Not for me" to on For You (hidden from your picks for 90 days).

create table public.pick_events (
  user_id uuid not null references public.profiles (id) on delete cascade,
  episode_ref text not null references public.episodes (id) on delete cascade,
  source text not null check (source in ('loved', 'twins', 'also', 'friends', 'topics', 'popular', 'new')),
  shown_on date not null default current_date,
  shown_at timestamptz not null default now(),
  primary key (user_id, episode_ref, shown_on)
);
create index pick_events_user on public.pick_events (user_id, shown_at desc);

create table public.not_for_me (
  user_id uuid not null references public.profiles (id) on delete cascade,
  show_ref text not null references public.shows (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, show_ref)
);

alter table public.pick_events enable row level security;
alter table public.not_for_me enable row level security;
revoke all on public.pick_events from anon, authenticated;
revoke all on public.not_for_me from anon, authenticated;

-- ---------- writing (the app) ----------

-- The picks For You just showed: [{"ref": "<our episode id>", "source": "loved"}, ...]. Once per episode per day.
create function public.record_picks(p_picks jsonb)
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
  where p.source in ('loved', 'twins', 'also', 'friends', 'topics', 'popular', 'new')
  on conflict do nothing;
end $$;

-- "Not for me" on a For You pick (p_undo = true takes it back).
create function public.set_not_for_me(p_show_ref text, p_undo boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or p_show_ref is null then return; end if;
  if p_undo then
    delete from public.not_for_me where user_id = me and show_ref = p_show_ref;
  else
    insert into public.not_for_me (user_id, show_ref) select me, s.id from public.shows s where s.id = p_show_ref
    on conflict (user_id, show_ref) do update set created_at = now();
  end if;
end $$;

-- ---------- reading: your own taste ----------

create function public.my_taste(p_tz text default 'UTC')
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
  -- each episode you've played here, once: how much you heard, whether you finished, when
  listens as (
    select l.episode_ref, e.show_id, bool_or(l.finished) as finished, sum(l.heard_seconds)::int as heard,
           min(l.started_at) as first_play, max(l.started_at) as last_play, e.published_at
    from public.listening_sessions l join public.episodes e on e.id = l.episode_ref
    where l.user_id = me and l.heard_seconds > 0
    group by l.episode_ref, e.show_id, e.published_at
  ),
  my_logs as (
    select g.episode_ref, e.show_id, g.rating, g.hook, g.logged_at
    from public.logs g join public.episodes e on e.id = g.episode_ref
    where g.user_id = me
  ),
  -- every signal as (show, points, when, kind); see the plan's table
  signals as (
    select show_id, case when finished then 3 when heard >= 1200 then 1 else 0 end::numeric as pts, last_play as at,
           case when finished then 'finished' else 'listened' end as kind
    from listens where finished or heard >= 1200
    union all
    -- a quick no: started and gave up inside 3 minutes (at most one a day per show)
    select show_id, -1, max(first_play), 'quit'
    from listens where not finished and heard < 180
    group by show_id, (first_play at time zone tz)::date
    union all
    select show_ref, 4, now(), 'hooked' from public.hooked_shows where user_id = me
    union all
    select show_id, case when rating >= 5 then 3 when rating >= 4 then 2 when rating >= 3 then 0.5 when rating > 0 then -2 else 1 end,
           logged_at, 'rated'
    from my_logs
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
      'vs', (select jsonb_build_object('n', n, 'mine', round(mine::numeric, 2), 'theirs', round(theirs::numeric, 2)) from vs where n >= 3)
    )
  ) into result;
  return result;
end $$;

-- Signed-in people only. Supabase lets the app's roles run new functions unless they're named here.
revoke execute on function public.record_picks(jsonb) from public, anon, authenticated;
revoke execute on function public.set_not_for_me(text, boolean) from public, anon, authenticated;
revoke execute on function public.my_taste(text) from public, anon, authenticated;
grant execute on function public.record_picks(jsonb) to authenticated;
grant execute on function public.set_not_for_me(text, boolean) to authenticated;
grant execute on function public.my_taste(text) to authenticated;

-- Picks shown are kept a year, like the rest of the history.
create or replace function public.prune_history() returns void language sql volatile security definer set search_path = '' as $$
  delete from public.listening_sessions where started_at < now() - interval '1 year';
  delete from public.search_events where created_at < now() - interval '1 year';
  delete from public.share_events where created_at < now() - interval '1 year';
  delete from public.app_minutes where minute < now() - interval '1 year';
  delete from public.pick_events where shown_at < now() - interval '1 year';
$$;
revoke execute on function public.prune_history() from public, anon, authenticated;
grant execute on function public.prune_history() to service_role;
