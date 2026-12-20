-- Service ingest authors skip per-user post caps (max_posts / new_limit).
alter table profiles add column unlimited_posts boolean not null default false;
