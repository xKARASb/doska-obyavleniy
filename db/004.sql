-- Category for imported VK/Telegram news. Safe to re-run after seed.
insert into categories(slug, name, parent, position, active)
values ('news', 'Новости', null, 14, true)
on conflict (slug) do nothing;
