-- Whole shows in lists (YY, 2026-11-30): a list item can be a show ({"kind":"show", "showRef" or "feedId"}) as well
-- as an episode. Test: node scripts/check-list-shows.mjs
--
-- Same rule as episodes (security fix 20261126120000): saving a list only looks things up, never creates them. A show
-- item keeps only a show we already have, and its name and cover are rebuilt from our own shows table, so a list
-- can't show a made-up title or picture. A show item we can't find is dropped. Episode items work exactly as before.
create or replace function public.fill_refs_briefs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  ep text;
  sh text;
  s public.shows%rowtype;
  result jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(new.items) <> 'array' then
    return new;
  end if;
  for it in select x from jsonb_array_elements(new.items) as x loop
    if it ->> 'kind' = 'show' then
      s := null;
      if it ->> 'showRef' ~ '^[a-z2-9]{8}$' then
        select x.* into s from public.shows x where x.id = it ->> 'showRef';
      end if;
      if s.id is null and it ->> 'feedId' ~ '^\d{1,15}$' then
        select x.* into s from public.shows x where x.podcastindex_id = (it ->> 'feedId')::bigint;
      end if;
      if s.id is not null then
        result := result || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
          'kind', 'show', 'showRef', s.id, 'feedId', s.podcastindex_id, 'show', s.title, 'image', s.image_url, 'author', s.author)));
      end if;
      continue;
    end if;
    ep := null;
    sh := null;
    if it ->> 'episodeRef' ~ '^[a-z2-9]{8}$' then
      select e.id, e.show_id into ep, sh from public.episodes e where e.id = it ->> 'episodeRef';
    end if;
    if ep is null and it ->> 'episodeId' ~ '^\d{1,15}$' then
      select e.id, e.show_id into ep, sh from public.episodes e where e.podcastindex_id = (it ->> 'episodeId')::bigint;
    end if;
    if ep is not null then
      it := it || jsonb_build_object('episodeRef', ep, 'showRef', sh);
    else
      it := it - 'episodeRef' - 'showRef'; -- never keep an id that isn't ours
    end if;
    result := result || jsonb_build_array(it);
  end loop;
  new.items := result;
  return new;
end;
$$;
revoke execute on function public.fill_refs_briefs() from public, anon, authenticated;
