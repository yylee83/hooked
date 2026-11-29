-- Every new account follows the people who make Hooked (YY, 2026-11-29: "when people sign up, they do not
-- automatically follow me and erin. i thought that was built in").
--
-- It was built in, but only in the app's "Follow a few people" step (components/FollowAFew.js). Most ways of signing
-- up never reach that step: signing up from a "Sign in" button on Home, an episode, a profile or the player goes
-- straight back to that page, and anyone who closed the app on step 1 never got there either. So the database does it
-- now, the moment the profile is made, like follow_inviter. "The people who make Hooked" are the team_members rows
-- (Erin and YY), so a handle change can't break it. Unfollowing later sticks: this runs once per account.
--
-- Then, once, the same for people who already signed up without it, except anyone who followed a team member before
-- and unfollowed (their old 'follow' notification is still there) and anyone with a block either way. The follow
-- notifications this makes are marked read, so Erin and YY don't get a pile of them or the emails.

create function public.follow_team()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  begin
    insert into public.follows (follower_id, followee_id)
    select new.id, t.user_id
    from public.team_members t
    where t.user_id <> new.id and not public.blocked_between(new.id, t.user_id)
    on conflict do nothing;
  exception when others then
    -- Never stop an account being made over this.
    null;
  end;
  return new;
end $$;
revoke execute on function public.follow_team() from public, anon, authenticated;
create trigger profiles_follow_team after insert on public.profiles
  for each row execute function public.follow_team();

-- ---------- once: people who signed up before this ----------
create temporary table follow_team_backfill as
select p.id as follower_id, t.user_id as followee_id
from public.profiles p
cross join public.team_members t
where p.id <> t.user_id
  and not exists (select 1 from public.follows f where f.follower_id = p.id and f.followee_id = t.user_id)
  and not exists (
    select 1 from public.notifications n
    where n.user_id = t.user_id and n.actor_id = p.id and n.type = 'follow'
  )
  and not public.blocked_between(p.id, t.user_id);

insert into public.follows (follower_id, followee_id)
select follower_id, followee_id from follow_team_backfill
on conflict do nothing;

update public.notifications n
set read_at = now()
from follow_team_backfill b
where n.user_id = b.followee_id and n.actor_id = b.follower_id and n.type = 'follow' and n.read_at is null;

drop table follow_team_backfill;
