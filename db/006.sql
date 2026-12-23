-- Home wall must see ingest membership without exposing ingested rows to guests.
create function ingested_post(post uuid) returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists(select 1 from ingested where announcement_id = post);
$$;
revoke all on function ingested_post(uuid) from public;
grant execute on function ingested_post(uuid) to fvt_app;
