import { z } from "zod";
import {
  form,
  transition,
  isStaff,
  effective,
  fileName,
  type User,
  type State,
} from "../model";
import { check, type DB, Failure } from "./db";
import { postLimit } from "./limits";
export const identity = z.object({ id: z.uuid() });
export async function audit(
  db: DB,
  action: string,
  target: string,
  reason = "",
) {
  await db.query(
    "insert into audit(actor,action,target,reason) values(actor(),$1,$2,$3)",
    [action, target, reason],
  );
}
export async function change(db: DB, u: User, action: string, raw: unknown) {
  const { id } = identity.parse(raw);
  const settings = (await db.query("select * from settings")).rows[0];
  const editing = ["draft", "publish"].includes(action);
  if (editing)
    await db.query("select id from profiles where id=actor() for update");
  const old = (
    await db.query(
      "select *,author=actor() as mine from announcements where id=$1 and deleted is null for update",
      [id],
    )
  ).rows[0];
  const state: State = old ? effective(old.status, old.expires) : "draft";
  if (editing) {
    const a = form.parse(raw);
    if (action === "publish")
      check(
        z.object({ agreed: z.literal(true) }).safeParse(raw).success,
        "Подтвердите правила",
        422,
      );
    check(!old || old.mine);
    check(
      (old?.version ?? 0) === a.version,
      "Объявление изменилось. Обновите страницу.",
      409,
    );
    check(
      action !== "publish" || (a.title.trim() && a.description.trim()),
      "Нужны заголовок и описание",
      422,
    );
    check(
      (
        await db.query("select 1 from templates where slug=$1 and active", [
          a.template,
        ])
      ).rowCount,
      "Шаблон отключён",
      422,
    );
    check(
      (
        await db.query(
          "select 1 from categories c where c.slug=$1 and active and not exists(select 1 from categories p where p.slug=c.parent and not p.active)",
          [a.category],
        )
      ).rowCount,
      "Выберите доступную категорию",
      422,
    );
    if (!old) {
      const count = (
        await db.query(
          "select count(a.id)::int as num, p.created>now()-interval '1 day' as fresh, p.unlimited_posts from profiles p left join announcements a on a.author=p.id and (a.deleted is null or a.created>now()-interval '1 day') where p.id=actor() group by p.id",
        )
      ).rows[0];
      check(
        count.num <
          postLimit(
            count.unlimited_posts,
            count.fresh,
            settings.max_posts,
            settings.new_limit,
          ),
        "Исчерпан лимит объявлений",
        429,
      );
    }
    const next = transition(state, action, settings.review);
    check(next, "Нельзя сохранить поверх публикации", 409);
    const values = [
      id,
      a.title,
      a.filename.trim() || fileName(a.title),
      a.description,
      a.category,
      a.price || null,
      a.currency,
      a.tags,
      a.anonymous,
      a.contact,
      a.template,
      a.design_config,
      next,
      settings.days,
    ];
    const publish =
      "case when $13='published' then now() end,case when $13='published' then now()+$14::int*interval '1 day' end";
    if (!old)
      await db.query(
        `insert into announcements(id,author,title,filename,description,category,price,currency,tags,anonymous,contact,template,design_config,status,published,expires) values($1,actor(),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,${publish})`,
        values,
      );
    else
      await db.query(
        `update announcements set (title,filename,description,category,price,currency,tags,anonymous,contact,template,design_config,status,published,expires)=($2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,${publish}),version=version+1,sold=false,reason='',updated=now() where id=$1`,
        values,
      );
    await db.query("delete from images where post=$1", [id]);
    for (const [index, pic] of a.images.entries()) {
      check(
        (
          await db.query(
            "select 1 from assets where id=$1 and active and sticker=$2 and (owner is null or owner=actor())",
            [pic.id, pic.sticker],
          )
        ).rowCount,
        "Нет доступа к изображению",
      );
      await db.query("insert into images values($1,$2,$3,$4)", [
        id,
        pic.id,
        index,
        pic.crop,
      ]);
    }
    return {
      version: a.version + 1,
      status: next,
      url: action === "publish" ? "/announcement/" + id : undefined,
    };
  }
  check(old, "Объявление недоступно", 404);
  const mod = action.startsWith("moderate.");
  check(mod ? isStaff(u) : old.mine);
  const { version, reason = "" } = z
    .object({
      version: z.number(),
      reason: z.string().trim().max(500).optional(),
    })
    .parse(raw);
  check(version === old.version, "Данные изменились, обновите страницу", 409);
  const op = mod ? action.slice(9) : action;
  if (
    !(
      mod
        ? ["approve", "reject", "remove", "archive"]
        : ["delete", "archive", "renew", "sold"]
    ).includes(op)
  )
    throw new Failure("Нет такой операции");
  const next = transition(state, op, settings.review, mod);
  check(next, "Статус изменился, обновите страницу", 409);
  if (["reject", "remove"].includes(op)) check(reason, "Укажите причину", 422);
  await db.query(
    `update announcements set status=$2,updated=now(),version=version+1,reason=$3,
 sold=($4='sold'),deleted=case when $4='delete' then now() end,
 published=case when $4='approve' then now() else published end,
 expires=case when $4 in ('approve','renew') then now()+$5::int*interval '1 day' else expires end where id=$1`,
    [id, next, reason, op, settings.days],
  );
  if (mod) await audit(db, action, id, reason);
  return { url: op === "delete" ? "/profile/announcements" : undefined };
}
