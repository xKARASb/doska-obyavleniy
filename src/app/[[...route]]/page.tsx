import { randomUUID } from "node:crypto";
import { z } from "zod";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { transaction } from "../../server/db";
import { hash } from "../../server/security";
import { categories, posts, library } from "../../server/read";
import { homeWallPage } from "../../server/wall/compose";
import { blank, isStaff, states, type Theme } from "../../model";
import { Shell, Panel } from "../../ui/Shell";
import { Wall } from "../../ui/Poster";
import {
  Search,
  Detail,
  Paging,
  ProfileMenu,
  PostActions,
} from "../../ui/Pages";
import { Auth, Action, Settings } from "../../ui/Actions";
import { Editor } from "../../ui/Editor";
import { Admin } from "../../ui/Admin";
export const dynamic = "force-dynamic";
type Props = {
  params: Promise<{ route?: string[] }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};
export default async function Page(props: Props) {
  const route = (await props.params).route || [],
    path = "/" + route.join("/");
  const s = Object.fromEntries(
    Object.entries(await props.searchParams).map(([k, v]) => [
      k,
      String(v || "").slice(0, 200),
    ]),
  );
  const page = Math.max(1, Math.min(10000, parseInt(s.page) || 1));
  return transaction(async (db, u) => {
    const cats = await categories(db);
    const shell = (body: React.ReactNode, count?: number) => (
      <Shell u={u} cats={cats} path={path} home={path === "/"} count={count}>
        {body}
      </Shell>
    );
    const paging = (more: boolean) => (
      <Paging s={s} page={page} path={path} more={more} />
    );
    if (path === "/auth")
      return shell(
        <Panel title="Доступ к доске">
          <Auth mode={s.mode} />
        </Panel>,
      );
    if (path === "/about")
      return shell(
        <Panel title="О проекте">
          <p>
            Доска объявлений ФВТ — студенческий портал в стиле интернета 2006
            года. Здесь можно найти подработку, обменяться учебниками или
            вернуть потерянный рюкзак.
          </p>
          <p>
            Демонстрационные публикации вымышлены. Адреса example.invalid не
            принимают почту.
          </p>
          <a href="/rules">Правила публикации</a>
        </Panel>,
      );
    if (path === "/rules")
      return shell(
        <Panel title="Правила публикации">
          <ol>
            <li>
              Публикуйте свои фото и контакты. Сначала получите согласие всех,
              кто изображён или упомянут.
            </li>
            <li>
              Не размещайте спам, угрозы, травлю, незаконные предложения, чужие
              работы и ответы на экзамены.
            </li>
            <li>
              Указывайте честную цену. Когда предложение потеряет актуальность,
              отправьте его в архив.
            </li>
            <li>
              При анонимной публикации имя скрыто от читателей. Текст,
              фотографии и указанные контакты открыты всем. Модератор видит
              аккаунт автора.
            </li>
            <li>
              О нарушении сообщите через «Пожаловаться» в объявлении. Модератор
              может снять публикацию или вернуть её на доработку.
            </li>
          </ol>
        </Panel>,
      );
    if (
      path === "/" ||
      path === "/search" ||
      path === "/favorites" ||
      (route[0] === "category" && route.length === 2)
    ) {
      if (path === "/favorites" && !u) redirect("/auth");
      const category = cats.find((c) => c.slug === route[1]);
      if (route[0] === "category" && !category) notFound();
      if (category) s.category = category.slug;
      if (path === "/") {
        const pool = await posts(db, "home", s);
        const wall = homeWallPage(pool, page);
        return shell(
          <>
            <Wall home={page === 1} items={wall.items} kind="home" />
            {paging(wall.hasMore)}
          </>,
          wall.items.length,
        );
      }
      const favorites = path === "/favorites",
        limit = favorites ? 12 : 11;
      const list = await posts(db, favorites ? "favorites" : "wall", s, page);
      return shell(
        <>
          <Panel
            title={
              category?.name || (favorites ? "Избранное" : "Поиск объявлений")
            }
            wide
          >
            <Search s={s} cats={cats} action={favorites ? path : "/search"} />
          </Panel>
          <Wall
            home={false}
            items={list.slice(0, limit)}
            kind={
              favorites
                ? s.q
                  ? "search"
                  : "favorites"
                : path === "/search" || s.q
                  ? "search"
                  : category?.slug === "news"
                    ? "news"
                    : "board"
            }
          />
          {paging(list.length > limit)}
        </>,
        Math.min(limit, list.length),
      );
    }
    const id = route[1];
    const edit =
      route[0] === "announcement" && route.length === 3 && route[2] === "edit";
    if (route[0] === "announcement" && !edit && route.length === 2) {
      if (!z.uuid().safeParse(id).success) notFound();
      const a = (await posts(db, "one", { id }))[0];
      if (
        !a ||
        (!a.mine && !isStaff(u) && !cats.some((c) => c.slug === a.category))
      )
        notFound();
      if (a.status === "published" && !a.mine) {
        const h = await headers();
        const visitor = hash(
          u?.id ||
            [
              process.env.TRUST_PROXY === "1" ? h.get("x-real-ip") : "",
              h.get("user-agent"),
              new Date().toISOString().slice(0, 10),
            ].join("|"),
        );
        const r = await db.query(
          "insert into views(post,visitor) values($1,$2) on conflict do nothing",
          [id, visitor],
        );
        if (r.rowCount) a.views = (a.views || 0) + 1;
      }
      return shell(
        <Detail
          a={a}
          u={u}
          category={cats.find((c) => c.slug === a.category)?.name || a.category}
        />,
      );
    }
    if (!["profile", "admin", "create"].includes(route[0]) && !edit) notFound();
    if (!u) redirect("/auth");
    if (edit || path === "/create") {
      if (edit && !z.uuid().safeParse(id).success) notFound();
      const enabled: Theme[] = (
        await db.query("select slug from templates where active order by slug")
      ).rows.map((r) => r.slug);
      const initial = edit
        ? (await posts(db, "one", { id }))[0]
        : blank(
            randomUUID(),
            u,
            cats.find((c) => c.slug === "other")?.slug || cats[0]?.slug,
          );
      if (!initial || (edit && !initial.mine)) notFound();
      if (!cats.length)
        return shell(
          <Panel title="Публикация недоступна">Нет активных категорий</Panel>,
        );
      if (!enabled.includes(initial.template)) initial.template = enabled[0];
      if (!cats.some((c) => c.slug === initial.category))
        initial.category = cats[0].slug;
      const review = (await db.query("select review from settings")).rows[0]
        .review;
      return shell(
        <Panel
          wide
          title="POSTER.EXE — Конструктор объявления"
          close="/profile/announcements"
        >
          <Editor
            initial={initial}
            cats={cats}
            assets={await library(db)}
            enabled={enabled}
            userId={u.id}
            review={review}
          />
        </Panel>,
      );
    }
    if (route[0] === "admin") {
      if (!isStaff(u)) notFound();
      return shell(await Admin(db, u, path, s, page));
    }
    const avatar = u.avatar
      ? (
          await db.query("select path from assets where id=$1 and active", [
            u.avatar,
          ])
        ).rows[0]?.path
      : undefined;
    if (path === "/profile")
      return shell(
        <Panel title="Личная папка">
          <div className="stack cabinet">
            <ProfileMenu />
            {avatar && <img className="avatar" alt="Аватар" src={avatar} />}
            <h2>{u.name}</h2>
            <p className="cabinet-mail">{u.email}</p>
            <a className="btn" href="/create">
              Создать объявление
            </a>
            <Action op="logout" label="Выйти" />
          </div>
        </Panel>,
      );
    if (path === "/profile/settings")
      return shell(
        <Panel title="Настройки" close="/profile">
          <Settings u={u} src={avatar} />
        </Panel>,
      );
    if (!["/profile/drafts", "/profile/announcements"].includes(path))
      notFound();
    const drafts = path.endsWith("drafts");
    const list = await posts(
      db,
      "mine",
      drafts ? { status: "draft" } : s,
      page,
    );
    return shell(
      <Panel title={drafts ? "Черновики" : "Мои объявления"} wide>
        <div className="stack cabinet">
          <ProfileMenu />
          {!drafts && <Search personal action={path} s={s} cats={cats} />}
          {!list.length && (
            <p>
              Пока пусто.{" "}
              <a className="btn" href="/create">
                Создать объявление
              </a>
            </p>
          )}
          {list.slice(0, 12).map((a) => (
            <div className="record" key={a.id}>
              <h2>
                <a href={"/announcement/" + a.id}>{a.title || a.filename}</a>
              </h2>
              <p>
                {a.sold ? "Продано" : states[a.status]} {a.reason}
              </p>
              <PostActions a={a} />
            </div>
          ))}
          {paging(list.length > 12)}
        </div>
      </Panel>,
    );
  });
}
