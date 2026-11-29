-- Send a list to friends inside Hooked (YY, 2026-11-29), the way episodes are sent (recommendations).
--
-- * A list's Share sheet now has "Send in Hooked": pick people you follow, add an optional note, Send.
-- * Each send is a row here. Private, like episode sends: only the sender and the person it went to can see it.
-- * The person gets a 'list' notification (the bell, and the notification email), which opens the list.
-- * A listener's list (briefs table) is sent by its id; a built-in featured list (lib/briefs.js) by its slug. Drafts
--   can't be sent: nobody else can open them.
-- * The same rules as episode sends: clean language in the note (HKW01), and nothing between two people when either
--   blocked the other (HKB01). Blocking also clears list sends between them.

create table public.brief_sends (
  id uuid primary key default gen_random_uuid(),
  from_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  to_id uuid not null references public.profiles (id) on delete cascade,
  brief_id uuid references public.briefs (id) on delete cascade,      -- a listener's list
  brief_slug text check (brief_slug ~ '^[a-z0-9-]{1,80}$'),            -- a built-in list
  note text check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  check (num_nonnulls(brief_id, brief_slug) = 1),
  check (from_id <> to_id)
);
create index brief_sends_to on public.brief_sends (to_id, created_at desc);
create index brief_sends_from on public.brief_sends (from_id, created_at desc);

alter table public.brief_sends enable row level security;
create policy "brief sends read own" on public.brief_sends for select
  using ((select auth.uid()) = from_id or (select auth.uid()) = to_id);
create policy "brief sends send" on public.brief_sends for insert with check ((select auth.uid()) = from_id);
create policy "brief sends delete own" on public.brief_sends for delete
  using ((select auth.uid()) = from_id or (select auth.uid()) = to_id);
-- No update policy: a send can't be changed afterwards.

-- Before a send is saved: the list must be a published one, the two people mustn't have blocked each other, and the
-- note must be clean (it may quote the list's own title and episodes).
create function public.brief_sends_check() returns trigger
language plpgsql security definer set search_path = public
as $$
declare
  b public.briefs;
  bad text;
begin
  if new.brief_id is not null then
    select * into b from public.briefs where id = new.brief_id;
    if not found or b.draft then
      raise exception 'Only published lists can be sent.' using errcode = 'HKL01';
    end if;
  end if;
  if public.blocked_between(new.from_id, new.to_id) then
    raise exception 'blocked' using errcode = 'HKB01';
  end if;
  new.note := nullif(btrim(new.note), '');
  bad := public.banned_word_in(new.note, concat_ws(' / ', b.title, b.items::text));
  if bad is not null then
    raise exception 'Please edit out “%”. Hooked keeps it clean.', bad using errcode = 'HKW01', detail = bad;
  end if;
  return new;
end;
$$;
revoke execute on function public.brief_sends_check() from public, anon, authenticated;
create trigger brief_sends_check before insert on public.brief_sends for each row execute function public.brief_sends_check();

-- ---------- the notification ----------
-- Which list a 'list' notification is about. The title is copied from our own briefs table (null for built-in lists:
-- the app knows their titles from lib/briefs.js), never from what the sender's app says.
alter table public.notifications add column brief_id uuid references public.briefs (id) on delete cascade;
alter table public.notifications add column brief_slug text;

alter table public.notifications drop constraint notifications_type_check;
alter table public.notifications add constraint notifications_type_check
  check (type in ('follow', 'rec', 'comment', 'reply', 'reaction', 'topic', 'mention', 'list'));

create function public.notify_brief_send() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, actor_id, type, brief_id, brief_slug, title, body)
  values (new.to_id, new.from_id, 'list', new.brief_id, new.brief_slug,
          (select title from public.briefs where id = new.brief_id), left(new.note, 140));
  return new;
end;
$$;
revoke execute on function public.notify_brief_send() from public, anon, authenticated;
create trigger on_brief_send after insert on public.brief_sends for each row execute function public.notify_brief_send();

-- ---------- blocks ----------
-- Blocking someone also clears the lists you sent each other (same as 20261124200000, plus brief_sends).
create or replace function public.blocks_after_insert() returns trigger
language plpgsql security definer set search_path = public
as $$
begin
  delete from public.follows
    where (follower_id = new.blocker_id and followee_id = new.blocked_id)
       or (follower_id = new.blocked_id and followee_id = new.blocker_id);
  delete from public.recommendations
    where (from_id = new.blocked_id and to_id = new.blocker_id)
       or (from_id = new.blocker_id and to_id = new.blocked_id);
  delete from public.brief_sends
    where (from_id = new.blocked_id and to_id = new.blocker_id)
       or (from_id = new.blocker_id and to_id = new.blocked_id);
  delete from public.notifications
    where (user_id = new.blocker_id and actor_id = new.blocked_id)
       or (user_id = new.blocked_id and actor_id = new.blocker_id);
  return null;
end;
$$;
revoke execute on function public.blocks_after_insert() from public, anon, authenticated;
