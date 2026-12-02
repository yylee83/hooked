-- Growth numbers for the team stats page (/stats; Erin, 2026-12-02), beside team_stats():
-- - logs.auto: true when Hooked logged the episode for you (autolog, 20261202180000_autolog.sql), so stats can tell
--   logs people added themselves from automatic ones. Only from today: earlier logs all count as added by hand. It
--   stays true if the log is rated later (the app only ever sends auto: true, never false).
-- - team_growth(tz): who has ever logged (and how long it took), logs per week, and who follows a real friend.
--   Team only, like team_stats. Deleted accounts are left out.

alter table public.logs add column if not exists auto boolean not null default false;

create or replace function public.team_growth(p_tz text default 'UTC')
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  tz text := 'UTC';
  this_week date;
  result jsonb;
begin
  if me is null or not exists (select 1 from public.team_members t where t.user_id = me) then
    raise exception 'team only' using errcode = '42501';
  end if;
  begin
    perform now() at time zone p_tz;
    tz := p_tz;
  exception when others then
    tz := 'UTC';
  end;
  this_week := date_trunc('week', now() at time zone tz)::date;

  with
  people as (
    select p.id, p.created_at from public.profiles p where p.deleted_at is null
  ),
  firsts as (
    select l.user_id, min(l.logged_at) as first_any, min(l.logged_at) filter (where not l.auto) as first_self
    from public.logs l join people p on p.id = l.user_id
    group by l.user_id
  ),
  -- Monday to Sunday in the viewer's time zone, this week and the 7 before it.
  week_list as (
    select (this_week - (7 * n))::date as week from generate_series(0, 7) n
  ),
  week_logs as (
    select date_trunc('week', l.logged_at at time zone tz)::date as week, l.user_id, l.auto
    from public.logs l join people p on p.id = l.user_id
    where l.logged_at >= (this_week - 49)::timestamp at time zone tz
  ),
  -- Anything that shows a person was here, for "logs per active person".
  week_active as (
    select date_trunc('week', x.at at time zone tz)::date as week, x.user_id
    from (
      select user_id, logged_at as at from public.logs
      union all select author_id, created_at from public.comments
      union all select user_id, created_at from public.reactions
      union all select from_id, created_at from public.recommendations
      union all select user_id, created_at from public.list_items
      union all select user_id, started_at from public.listening_sessions where heard_seconds > 0
      union all select user_id, minute from public.app_minutes
    ) x
    join people p on p.id = x.user_id
    where x.at >= (this_week - 49)::timestamp at time zone tz
  ),
  weeks as (
    select w.week,
      (select count(*) from week_logs l where l.week = w.week)::int as logs,
      (select count(*) from week_logs l where l.week = w.week and not l.auto)::int as self_logs,
      (select count(distinct l.user_id) from week_logs l where l.week = w.week)::int as loggers,
      (select count(distinct l.user_id) from week_logs l where l.week = w.week and not l.auto)::int as self_loggers,
      (select count(distinct a.user_id) from week_active a where a.week = w.week)::int as active
    from week_list w
  ),
  -- Following a real friend: not the team (everyone follows them automatically) and not whoever invited you (also
  -- automatic).
  friendly as (
    select distinct f.follower_id
    from public.follows f
    join people p on p.id = f.follower_id
    join people q on q.id = f.followee_id
    where not exists (select 1 from public.team_members t where t.user_id = f.followee_id)
      and not exists (select 1 from public.invite_uses i where i.user_id = f.follower_id and i.inviter_id = f.followee_id)
  )
  select jsonb_build_object(
    'tz', tz,
    'ever', jsonb_build_object(
      'people', (select count(*) from people),
      'logged_any', (select count(*) from firsts),
      'logged_self', (select count(*) from firsts where first_self is not null),
      'median_hours_to_first', (
        select round((percentile_cont(0.5) within group (order by extract(epoch from f.first_any - p.created_at)) / 3600)::numeric, 1)
        from firsts f join people p on p.id = f.user_id)
    ),
    'weeks', coalesce((select jsonb_agg(to_jsonb(w) order by w.week desc) from weeks w), '[]'::jsonb),
    'friends', jsonb_build_object(
      'people', (select count(*) from people),
      'following_friend', (select count(*) from friendly)
    )
  ) into result;
  return result;
end;
$$;
revoke execute on function public.team_growth(text) from public, anon, authenticated;
grant execute on function public.team_growth(text) to authenticated;
