-- A caption on each item of a list (YY, 2026-12-01), shown under it on the list page. Test: node scripts/check-list-shows.mjs
--
-- Same function as 20261130230000_list_shows.sql, plus: each item's caption is trimmed, cut to 200 characters (empty
-- ones are dropped), kept on whole shows too, and checked for banned words like a review (HKW01); it may quote the
-- episode's or show's own title. The list's own title/description check (check_words) still runs after this one.
create or replace function public.fill_refs_briefs() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  it jsonb;
  ep text;
  sh text;
  s public.shows%rowtype;
  cap text;
  bad text;
  result jsonb := '[]'::jsonb;
begin
  if jsonb_typeof(new.items) <> 'array' then
    return new;
  end if;
  for it in select x from jsonb_array_elements(new.items) as x loop
    cap := case when jsonb_typeof(it -> 'caption') = 'string' then nullif(left(btrim(it ->> 'caption'), 200), '') end;
    it := it - 'caption';
    if it ->> 'kind' = 'show' then
      s := null;
      if it ->> 'showRef' ~ '^[a-z2-9]{8}$' then
        select x.* into s from public.shows x where x.id = it ->> 'showRef';
      end if;
      if s.id is null and it ->> 'feedId' ~ '^\d{1,15}$' then
        select x.* into s from public.shows x where x.podcastindex_id = (it ->> 'feedId')::bigint;
      end if;
      if s.id is not null then
        if cap is not null then
          bad := public.banned_word_in(cap, coalesce(s.title, ''));
          if bad is not null then
            raise exception 'Please edit out “%”. Hooked keeps it clean.', bad using errcode = 'HKW01', detail = bad;
          end if;
        end if;
        result := result || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
          'kind', 'show', 'showRef', s.id, 'feedId', s.podcastindex_id, 'show', s.title, 'image', s.image_url, 'author', s.author,
          'caption', cap)));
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
    if cap is not null then
      bad := public.banned_word_in(cap, coalesce(public.episode_words(ep), ''));
      if bad is not null then
        raise exception 'Please edit out “%”. Hooked keeps it clean.', bad using errcode = 'HKW01', detail = bad;
      end if;
      it := it || jsonb_build_object('caption', cap);
    end if;
    result := result || jsonb_build_array(it);
  end loop;
  new.items := result;
  return new;
end;
$$;
revoke execute on function public.fill_refs_briefs() from public, anon, authenticated;
