-- Deleting an account keeps what the person said in public, Reddit style (YY, 2026-12-01: "keep the conversation
-- there"). Their reviews, replies and published lists stay, shown as by "[deleted]"; everything private goes: email,
-- name, follows, sends, Up next, listening and search history, drafts, notifications, thumbs and the rest. Anyone
-- who wants their reviews gone too ticks "Also delete my reviews and replies", and the whole profile goes as before.
-- Called only by the server (app/api/account/delete/route.js). Test: node scripts/check-account-delete.mjs

-- When a profile was turned into "[deleted]". Its handle becomes deleted-<8 letters>, which no one can pick (handles
-- are letters, numbers, dots and underscores), so the app can tell from the handle alone.
alter table public.profiles add column deleted_at timestamptz;
alter table public.profiles add constraint profiles_deleted_handle
  check (handle is null or handle not like 'deleted-%' or deleted_at is not null);

-- The profile no longer has to vanish with the sign-in account (a kept "[deleted]" profile outlives it). Deleting a
-- sign-in account any other way (Supabase → Authentication) still removes its profile and everything with it, as before.
alter table public.profiles drop constraint if exists profiles_id_fkey;

create function public.profile_follows_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.profiles where id = old.id and deleted_at is null;
  return old;
end $$;
revoke execute on function public.profile_follows_account() from public, anon, authenticated;
create trigger profile_follows_account after delete on auth.users
  for each row execute function public.profile_follows_account();

-- Deletes one person's account data. keep_posts: keep their reviews (logs), replies (comments), published lists
-- and the replies and thumbs others left on them, under "[deleted]"; otherwise remove the profile and everything with it.
create function public.delete_account(p_user uuid, p_keep_posts boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  addr text;
begin
  if p_user is null then
    raise exception 'No account given.';
  end if;

  -- Rows that hold the id or email with no link to the profile, so nothing removes them by itself.
  select lower(u.email) into addr from auth.users u where u.id = p_user;
  delete from public.invite_uses where user_id = p_user;
  delete from public.log_sends_archive where user_id = p_user;
  if addr is not null then
    delete from public.allowed_emails where email = addr;
    delete from public.waitlist where email = addr;
  end if;
  -- Reports keep the words that were reported (the team's safety record), but not who wrote them: the handle and link
  -- copied in at the time, and the id of the review a reported reply was under.
  update public.reports set reported_handle = null, link = null where reported_user_id = p_user;
  update public.reports set log_user_id = null, link = null where log_user_id = p_user;

  if not coalesce(p_keep_posts, false) then
    delete from public.profiles where id = p_user;
    return;
  end if;

  -- Everything else that points at the person: removed, or (where the table says "set null", like reports) cleared.
  -- Found from the database itself, so a table added later is covered without changing this.
  for r in
    select c.conrelid::regclass::text as tbl, a.attname::text as col, c.confdeltype as act
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.profiles'::regclass and array_length(c.conkey, 1) = 1
  loop
    -- Kept: their reviews and replies, their lists, and what others said or tapped on their reviews.
    continue when (r.tbl, r.col) in (
      ('public.logs', 'user_id'), ('public.comments', 'author_id'), ('public.comments', 'log_user_id'),
      ('public.reactions', 'log_user_id'), ('public.notifications', 'log_user_id'), ('public.briefs', 'author_id'));
    if r.act = 'n' then
      execute format('update %s set %I = null where %I = $1', r.tbl, r.col, r.col) using p_user;
    else
      execute format('delete from %s where %I = $1', r.tbl, r.col) using p_user;
    end if;
  end loop;
  delete from public.briefs where author_id = p_user and draft;

  update public.profiles set
    handle = 'deleted-' || substr(md5(p_user::text), 1, 8),
    display_name = null,
    now_playing = null,
    now_playing_at = null,
    interests = '[]'::jsonb,
    email_digest = false,
    email_notify = false,
    handle_auto = false,
    deleted_at = now()
  where id = p_user;
end $$;
revoke execute on function public.delete_account(uuid, boolean) from public, anon, authenticated;
grant execute on function public.delete_account(uuid, boolean) to service_role;
