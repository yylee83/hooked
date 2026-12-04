-- Hooked shows in the order you choose (Erin, 2026-12-04): My log → Hooked on → "Edit order" lets you drag your hooked
-- shows, so the 4 that show first on your profile (and My log) are up to you.
--
-- `sort_at` is the order, newest first, kept apart from `created_at` (when you hooked it), which other things still read.
-- A newly hooked show gets now(), so it goes first, like before (Erin: new shows first). Saving an order stamps your
-- shows a millisecond apart, just before now, in the order you dragged them.

alter table public.hooked_shows add column sort_at timestamptz not null default now();
update public.hooked_shows set sort_at = created_at;
create index hooked_shows_user_sort on public.hooked_shows (user_id, sort_at desc);

-- Runs with the caller's rights, so row-level security still limits it to your own rows ("hooked write own").
create function public.reorder_hooked_shows(refs text[])
returns void
language sql
security invoker
set search_path = public
as $$
  update public.hooked_shows h
     set sort_at = now() - (o.n * interval '1 millisecond')
    from unnest(refs[1:1000]) with ordinality as o(ref, n)
   where h.user_id = auth.uid() and h.show_ref = o.ref;
$$;

revoke execute on function public.reorder_hooked_shows(text[]) from public, anon, authenticated;
grant execute on function public.reorder_hooked_shows(text[]) to authenticated;

-- Don't lean on Supabase's automatic grants (see CLAUDE.md): the function needs to update this one column.
grant update (sort_at) on public.hooked_shows to authenticated;
