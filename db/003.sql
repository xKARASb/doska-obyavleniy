-- Ingest sources and fetched posts for VK/TG parsers.
create table sources(
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('vk','tg')),
 external_id text not null,
 title text not null default '',
 enabled boolean not null default true,
 cursor text,
 last_error text,
 created timestamptz not null default now(),
 updated timestamptz not null default now(),
 unique(kind, external_id));
create index sources_enabled on sources(enabled) where enabled;
create table ingested(
 source_id uuid not null references sources on delete cascade,
 external_post_id text not null,
 announcement_id uuid references announcements on delete set null,
 raw jsonb not null default '{}',
 fetched_at timestamptz not null default now(),
 primary key(source_id, external_post_id));
create index ingested_announcement on ingested(announcement_id) where announcement_id is not null;
alter table announcements add column source_url text;
grant select on sources, ingested to fvt_app;
alter table sources enable row level security;
alter table ingested enable row level security;
create policy staff_sources on sources for select using(staff());
create policy staff_ingested on ingested for select using(staff());
