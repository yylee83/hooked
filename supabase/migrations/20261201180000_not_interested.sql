-- "Not interested" on Home's episode cards (YY, 2026-11-30, from a listener who wanted Spotify's thumbs down).
-- A small "…" on Trending episodes and New from your shows offers:
--   * Not interested in this episode: hides that one episode from Home (and For You) for good.
--   * Not interested in this show: the same "Not for me" as For You (public.not_for_me, 90 days), which also
--     lowers the show in your taste profile. Now Home hides it too.
-- Private like not_for_me: only you can see or change your own, through the functions below.

create table public.not_interested_episodes (
  user_id uuid not null references public.profiles (id) on delete cascade,
  episode_ref text not null references public.episodes (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, episode_ref)
);

alter table public.not_interested_episodes enable row level security;
revoke all on public.not_interested_episodes from anon, authenticated;

-- "Not interested in this episode" (p_undo = true takes it back).
create function public.set_not_interested_episode(p_episode_ref text, p_undo boolean default false)
returns void language plpgsql volatile security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null or p_episode_ref is null then return; end if;
  if p_undo then
    delete from public.not_interested_episodes where user_id = me and episode_ref = p_episode_ref;
  else
    insert into public.not_interested_episodes (user_id, episode_ref)
    select me, e.id from public.episodes e where e.id = p_episode_ref
    on conflict (user_id, episode_ref) do update set created_at = now();
  end if;
end $$;

-- What you've said you're not interested in: { "episodes": [our episode ids], "shows": [our show ids] }.
-- Shows only from the last 90 days, like For You.
create function public.my_not_interested()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when (select auth.uid()) is null then null else jsonb_build_object(
    'episodes', coalesce((select jsonb_agg(episode_ref order by created_at desc) from public.not_interested_episodes
                          where user_id = (select auth.uid())), '[]'::jsonb),
    'shows', coalesce((select jsonb_agg(show_ref order by created_at desc) from public.not_for_me
                       where user_id = (select auth.uid()) and created_at > now() - interval '90 days'), '[]'::jsonb)
  ) end
$$;

revoke execute on function public.set_not_interested_episode(text, boolean) from public, anon, authenticated;
revoke execute on function public.my_not_interested() from public, anon, authenticated;
grant execute on function public.set_not_interested_episode(text, boolean) to authenticated;
grant execute on function public.my_not_interested() to authenticated;
