import { type DB } from "./db";
import type { Ad, Category, Asset } from "../model";
import { safeSourceUrl } from "../source";
export type Params = Record<string, string>;
export type QueueFrom = "ingest" | "users" | "all";
export function queueFrom(s: Params): QueueFrom {
  return s.from === "ingest" || s.from === "users" ? s.from : "all";
}
export type SourceRow = {
  id: string;
  kind: "vk" | "tg";
  external_id: string;
  title: string;
  enabled: boolean;
  cursor: string | null;
  last_error: string | null;
  updated: Date;
  ingested: number;
};
export async function sources(db: DB): Promise<SourceRow[]> {
  return (
    await db.query(
      `select s.id,s.kind,s.external_id,s.title,s.enabled,s.cursor,s.last_error,s.updated,
 count(i.external_post_id)::int as ingested
 from sources s left join ingested i on i.source_id=s.id
 where staff()
 group by s.id
 order by s.kind,s.title,s.external_id`,
    )
  ).rows;
}
export async function categories(db: DB, all = false): Promise<Category[]> {
  return (
    await db.query(
      "select * from categories c where $1 or (active and not exists(select 1 from categories p where p.slug=c.parent and not p.active)) order by position,name",
      [all],
    )
  ).rows;
}
export async function library(db: DB, all = false): Promise<Asset[]> {
  return (
    await db.query(
      "select id,path,title,category,tags,sticker,position,source,license,active from assets where owner is null and ($1 or active) order by position,created desc,id",
      [all],
    )
  ).rows;
}
export async function posts(
  db: DB,
  scope: "wall" | "home" | "mine" | "favorites" | "one" | "admin",
  s: Params,
  page = 1,
): Promise<Ad[]> {
  const limit = scope === "wall" ? 11 : 12;
  const paged = scope !== "one" && scope !== "home";
  const full = scope === "one" || scope === "admin";
  const params: unknown[] = [];
  const bind = (v: unknown) => "$" + params.push(v);
  const where = ["a.deleted is null"];
  const state =
    "case when a.status='published' and a.expires<=now() then 'expired' else a.status end";
  if (scope === "one") where.push("a.id=" + bind(s.id));
  if (scope === "mine") where.push("a.author=actor()");
  if (scope === "admin") where.push("staff() and a.status<>'draft'");
  if (scope === "wall" || scope === "home" || scope === "favorites")
    where.push(
      "a.status='published' and a.expires>now() and c.active and coalesce(parent.active,true)",
    );
  if (scope === "home") where.push("ingested_post(a.id)");
  if (scope === "favorites") where.push("f.uid is not null");
  if (s.category) {
    const x = bind(s.category);
    where.push("(a.category=" + x + " or c.parent=" + x + ")");
  }
  if (s.status) where.push(state + "=" + bind(s.status));
  if (s.q)
    where.push(
      "(a.title||' '||a.description||' '||a.tags) ilike " +
        bind("%" + s.q.slice(0, 100).replace(/[\\%_]/g, "\\$&") + "%"),
    );
  if (s.price)
    where.push(s.price === "yes" ? "a.price is not null" : "a.price is null");
  if (scope === "admin") {
    const from = queueFrom(s);
    if (from === "ingest")
      where.push(
        "exists(select 1 from ingested ing where ing.announcement_id=a.id)",
      );
    else if (from === "users")
      where.push(
        "not exists(select 1 from ingested ing where ing.announcement_id=a.id)",
      );
  }
  const q = `select a.id,a.version,a.category,a.title,a.filename,a.tags,coalesce(a.price::text,'') as price,a.currency,a.anonymous,a.template,a.design_config,a.sold,
 ${full ? "a.description,a.contact" : "left(a.description,540) as description,case when length(a.contact)<40 then a.contact else null end as contact"},
 ${scope === "one" ? "a.source_url," : ""}
 case when not a.anonymous or staff() or a.author=actor() then p.name else 'Аноним' end as name,
 ${full ? "case when staff() then p.email end as owner_email," : ""}
 case when a.author=actor() or staff() then a.reason end as reason,
 ${state} as status,a.published,a.expires,coalesce(a.author=actor(),false) as mine,f.uid is not null as saved,likes(a.id) as likes,
 (select count(*)::int from views where post=a.id) as views,
 coalesce((select json_agg(json_build_object('id',b.id,'path',b.path,'title',b.title,'crop',i.crop,'sticker',b.sticker) order by i.position) from images i join assets b on b.id=i.asset and b.active where i.post=a.id),'[]') as images${
   scope === "admin"
     ? ",(select src.kind from ingested ing join sources src on src.id=ing.source_id where ing.announcement_id=a.id order by ing.fetched_at desc limit 1) as ingest_kind"
     : ""
 }
 from announcements a join profiles p on p.id=a.author join categories c on c.slug=a.category left join categories parent on parent.slug=c.parent left join favorites f on f.post=a.id and f.uid=actor()
 where ${where.join(" and ")} order by ${s.sort === "popular" ? "likes desc,views desc," : scope === "admin" || scope === "mine" ? "a.updated desc," : ""}a.published desc nulls last,a.id${
   paged ? " limit " + (limit + 1) + " offset " + bind((page - 1) * limit) : ""
 }`;
  const rows = (await db.query(q, params)).rows as Ad[];
  if (scope !== "one") return rows;
  return rows.map((row) => ({
    ...row,
    source_url: safeSourceUrl(row.source_url)?.href ?? null,
  }));
}
