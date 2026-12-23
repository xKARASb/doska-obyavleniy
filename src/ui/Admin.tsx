import { notFound } from "next/navigation";
import { states, templates as templateNames, type User } from "../model";
import { Panel } from "./Shell";
import { type DB } from "../server/db";
import {
  posts,
  categories,
  library,
  sources,
  type Params,
} from "../server/read";
import { Search, PostActions, Paging, ModerationPreview } from "./Pages";
import { Action } from "./Actions";
import { AssetManager } from "./AssetManager";
import { AdminTabs } from "./AdminTabs";
export async function Admin(
  db: DB,
  u: User,
  path: string,
  s: Params,
  page: number,
) {
  const admin = u.role === "admin",
    offset = (page - 1) * 12;
  const sections = [
    ["", "Журнал"],
    ["announcements", "Модерация"],
    ["reports", "Жалобы"],
    ["sources", "Источники"],
    ...(admin
      ? [
          ["users", "Пользователи"],
          ["categories", "Категории"],
          ["assets", "Библиотека"],
        ]
      : []),
  ];
  const section = sections.find(
    ([key]) => path === "/admin" + (key ? "/" + key : ""),
  );
  if (!section) notFound();
  const wrap = (content: React.ReactNode, len = 0) => (
    <Panel title={"ADMIN.EXE — " + section[1]} wide>
      <div className="stack">
        <AdminTabs sections={sections} current={section[0]} />
        {content}
        <Paging s={s} page={page} more={len > 12} path={path} />
      </div>
    </Panel>
  );
  if (section[0] === "sources") {
    const list = await sources(db);
    return wrap(
      <>
        {!list.length && "Источников нет"}
        {!!list.length && (
          <>
            <div className="scroll admin-sources-table">
              <table className="grid">
                <thead>
                  <tr>
                    <th>Тип</th>
                    <th>Внешний id</th>
                    <th>Название</th>
                    <th>Вкл.</th>
                    <th>Курсор</th>
                    <th>Ошибка</th>
                    <th>Постов</th>
                    <th>Обновлено</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((row) => (
                    <tr key={row.id}>
                      <td>{row.kind}</td>
                      <td>{row.external_id}</td>
                      <td>{row.title}</td>
                      <td>{row.enabled ? "да" : "нет"}</td>
                      <td>{row.cursor || "—"}</td>
                      <td className={row.last_error ? "error" : undefined}>
                        {row.last_error || "—"}
                      </td>
                      <td>{row.ingested}</td>
                      <td>{row.updated.toLocaleString("ru-RU")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="admin-source-cards">
              {list.map((row) => (
                <article className="record admin-source-card" key={row.id}>
                  <p>
                    <b>Тип</b> {row.kind === "vk" ? "VK" : "TG"}
                  </p>
                  <p>
                    <b>Название</b> {row.title || row.external_id}
                  </p>
                  <p className={row.last_error ? "error" : undefined}>
                    <b>Ошибка</b> {row.last_error || "—"}
                  </p>
                  <p>
                    <b>Курсор</b> {row.cursor || "—"}
                  </p>
                </article>
              ))}
            </div>
          </>
        )}
      </>,
    );
  }
  if (section[0] === "assets")
    return wrap(<AssetManager assets={await library(db, true)} />);
  if (section[0] === "announcements") {
    const params = { status: "pending_review", ...s };
    const list = await posts(db, "admin", params, page);
    return wrap(
      <>
        <Search
          s={params}
          cats={await categories(db, true)}
          personal
          action={path}
        />
        {!list.length && "Очередь пуста"}
        {list.slice(0, 12).map((a) => (
          <div className="record" key={a.id}>
            <h2>
              <a href={"/announcement/" + a.id}>{a.title}</a>
            </h2>
            <p>
              {a.name} · {states[a.status]}
              {(a.ingest_kind === "vk" || a.ingest_kind === "tg") && (
                <>
                  {" "}
                  <span className="src">
                    {a.ingest_kind === "vk" ? "VK" : "TG"}
                  </span>
                </>
              )}{" "}
              <span className="tpl">{templateNames[a.template]}</span>
            </p>
            <ModerationPreview a={a} />
            {a.description}
            <PostActions a={a} admin />
          </div>
        ))}
      </>,
      list.length,
    );
  }
  if (section[0] === "reports") {
    const list = (
      await db.query(
        "select r.*,a.title from reports r join announcements a on a.id=r.post order by r.resolved nulls first,r.created desc limit 13 offset $1",
        [offset],
      )
    ).rows;
    return wrap(
      <>
        {!list.length && "Жалоб нет"}
        {list.slice(0, 12).map((r) => (
          <div className="record" key={r.id}>
            <a href={"/announcement/" + r.post}>{r.title}</a>
            <p>{r.reason}</p>
            {r.resolved ? (
              "Рассмотрена"
            ) : (
              <Action
                op="resolve"
                label="Отметить рассмотренной"
                data={{ id: r.id }}
              />
            )}
          </div>
        ))}
      </>,
      list.length,
    );
  }
  if (section[0] === "users") {
    const list = (
      await db.query(
        "select id,email,name,role,blocked_until,contact,created from profiles where (email||' '||name) ilike $1 order by created desc,id limit 13 offset $2",
        ["%" + (s.q || "") + "%", offset],
      )
    ).rows;
    return wrap(
      <>
        <form>
          <label>
            Имя или почта
            <input name="q" defaultValue={s.q} />
          </label>
          <button>Найти</button>
        </form>
        {list.slice(0, 12).map((p) => (
          <div className="record" key={p.id}>
            <b>
              {p.name} · {p.email}
            </b>
            <p>
              {p.role} · {p.created.toLocaleDateString("ru-RU")} · {p.contact}{" "}
              {p.blocked_until > Date.now() &&
                "Заблокирован до " +
                  p.blocked_until.toLocaleDateString("ru-RU")}
            </p>
            {p.id !== u.id && (
              <Action op="user" label="Применить" data={{ id: p.id }}>
                <div className="line">
                  <label>
                    Роль
                    <select name="role" defaultValue={p.role}>
                      <option>user</option>
                      <option>moderator</option>
                      <option>admin</option>
                    </select>
                  </label>
                  <label>
                    Блокировка
                    <select name="days">
                      <option value="-1">Не менять</option>
                      <option value="0">Снять</option>
                      <option value="1">Сутки</option>
                      <option value="7">Неделя</option>
                      <option value="30">Месяц</option>
                    </select>
                  </label>
                </div>
              </Action>
            )}
          </div>
        ))}
      </>,
      list.length,
    );
  }
  if (section[0] === "categories") {
    const cats = await categories(db, true);
    return wrap(
      [
        { slug: "", name: "", parent: null, active: true, position: 0 },
        ...cats,
      ].map((c) => (
        <div className="record" key={c.slug}>
          <Action
            op="category"
            label={c.slug ? "Сохранить" : "Добавить категорию"}
          >
            <div className="line">
              <label>
                Код в URL
                <input
                  required
                  pattern="[a-z0-9\-]+"
                  name="slug"
                  readOnly={!!c.slug}
                  defaultValue={c.slug}
                />
              </label>
              <label>
                Название
                <input
                  required
                  maxLength={40}
                  name="name"
                  defaultValue={c.name}
                />
              </label>
              <label>
                Родитель
                <select name="parent" defaultValue={c.parent || ""}>
                  <option value="">Нет</option>
                  {cats
                    .filter((p) => !p.parent && p.slug !== c.slug)
                    .map((p) => (
                      <option key={p.slug} value={p.slug}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Порядок
                <input
                  name="position"
                  type="number"
                  defaultValue={c.position}
                />
              </label>
              <label>
                <input
                  name="active"
                  type="checkbox"
                  defaultChecked={c.active}
                />{" "}
                Включено
              </label>
            </div>
          </Action>
        </div>
      )),
    );
  }
  const log = (
    await db.query(
      "select a.*,p.name from audit a join profiles p on p.id=a.actor order by a.id desc limit 13 offset $1",
      [offset],
    )
  ).rows;
  const conf = (await db.query("select * from settings")).rows[0];
  const templates = (await db.query("select * from templates order by name"))
    .rows;
  return wrap(
    <>
      {admin && (
        <Action op="settings" label="Сохранить настройки">
          <h2>Публикация</h2>
          <label>
            <input type="checkbox" name="review" defaultChecked={conf.review} />{" "}
            Проверять перед публикацией
          </label>
          <div className="line">
            {Object.entries({
              max_posts: "Лимит объявлений",
              new_limit: "В первые сутки",
              max_mb: "Фото, МБ (до 10)",
              days: "Срок в днях",
            }).map(([k, l]) => (
              <label key={k}>
                {l}
                <input
                  name={k}
                  type="number"
                  min={1}
                  required
                  defaultValue={conf[k]}
                />
              </label>
            ))}
          </div>
          <div className="line admin-templates">
            {templates.map((t) => (
              <label key={t.slug}>
                <input
                  name="enabled"
                  type="checkbox"
                  value={t.slug}
                  defaultChecked={t.active}
                />{" "}
                {t.name}
              </label>
            ))}
          </div>
        </Action>
      )}
      <h2>Журнал действий</h2>
      {!log.length && "Пока пусто"}
      {log.slice(0, 12).map((r) => (
        <div key={r.id} className="note">
          {r.created.toLocaleString("ru-RU")} · {r.name} · {r.action} ·{" "}
          {r.target} {r.reason}
        </div>
      ))}
    </>,
    log.length,
  );
}
