import {
  type Ad,
  type Category,
  type User,
  states,
  isStaff,
  templates,
} from "../model";
import { safeSourceUrl } from "../source";
import { Action, Share } from "./Actions";
import { Panel } from "./Shell";
import { Poster } from "./Poster";
import type { Params } from "../server/read";
export function Paging({
  page,
  more,
  s,
  path,
}: {
  page: number;
  more: boolean;
  s: Params;
  path: string;
}) {
  const url = (p: number) =>
    path + "?" + new URLSearchParams({ ...s, page: String(p) });
  return more || page > 1 ? (
    <div className="paging">
      {page > 1 && (
        <a className="btn" href={url(page - 1)}>
          ← Назад
        </a>
      )}
      {more && (
        <a className="btn" href={url(page + 1)}>
          Дальше →
        </a>
      )}
    </div>
  ) : null;
}
export function Search({
  cats,
  s,
  personal = false,
  action = "/search",
}: {
  cats: Category[];
  s: Params;
  personal?: boolean;
  action?: string;
}) {
  return (
    <form action={action} className="line search">
      <label>
        Поиск
        <input name="q" maxLength={100} defaultValue={s.q} />
      </label>
      <label>
        Раздел
        <select defaultValue={s.category} name="category">
          <option value="">Все</option>
          {cats.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Цена
        <select name="price" defaultValue={s.price}>
          <option value="">Любая</option>
          <option value="yes">Указана</option>
          <option value="no">Без цены</option>
        </select>
      </label>
      <label>
        Порядок
        <select name="sort" defaultValue={s.sort}>
          <option value="">Сначала новые</option>
          <option value="popular">Популярные</option>
        </select>
      </label>
      {personal && (
        <label>
          Статус
          <select name="status" defaultValue={s.status}>
            <option value="">Все</option>
            {Object.entries(states)
              .filter(([id]) => !action.startsWith("/admin") || id !== "draft")
              .map(([id, l]) => (
                <option key={id} value={id}>
                  {l}
                </option>
              ))}
          </select>
        </label>
      )}
      {action === "/admin/announcements" && (
        <label>
          Откуда
          <select
            name="from"
            defaultValue={
              s.from === "ingest" || s.from === "users" ? s.from : "all"
            }
          >
            <option value="all">Все</option>
            <option value="ingest">Импорт</option>
            <option value="users">Пользователи</option>
          </select>
        </label>
      )}
      <button className="primary">Найти</button>
    </form>
  );
}
export function ModerationPreview({ a }: { a: Ad }) {
  return (
    <details className="moderation-preview" open>
      <summary>Превью на стене · {templates[a.template]}</summary>
      <Poster a={a} preview />
    </details>
  );
}
export function PostActions({ a, admin = false }: { a: Ad; admin?: boolean }) {
  const data = { id: a.id, version: a.version };
  return (
    <div className={admin ? "moderate-actions" : "line"}>
      {admin ? (
        <>
          {a.status === "pending_review" && (
            <Action
              op="moderate.approve"
              label="Одобрить"
              primary
              data={data}
            />
          )}
          {["published", "pending_review"].includes(a.status) && (
            <>
              <Action
                op="moderate.reject"
                label="Вернуть на доработку"
                data={data}
              >
                <label>
                  Причина возврата
                  <input name="reason" maxLength={500} required />
                </label>
              </Action>
              <Action op="moderate.archive" label="В архив" data={data} />
            </>
          )}
          {a.status !== "removed" && (
            <Action op="moderate.remove" label="Снять" data={data}>
              <label>
                Причина снятия
                <input name="reason" maxLength={500} required />
              </label>
            </Action>
          )}
        </>
      ) : (
        <>
          <a className="btn" href={"/announcement/" + a.id + "/edit"}>
            {a.status === "draft" ? "Продолжить" : "Редактировать"}
          </a>
          {a.status === "published" && (
            <>
              <Action op="renew" label="Продлить" data={data} />
              <Action op="sold" label="Продано" data={data} />
            </>
          )}
          {["published", "pending_review", "expired"].includes(a.status) && (
            <Action op="archive" label="В архив" data={data} />
          )}
          <Action op="delete" label="Удалить" danger data={data} />
        </>
      )}
    </div>
  );
}
export function Detail({
  a,
  u,
  category,
}: {
  a: Ad & { owner_email?: string };
  u?: User;
  category: string;
}) {
  const date = (v?: string) => v && new Date(v).toLocaleDateString("ru-RU");
  const source = safeSourceUrl(a.source_url);
  return (
    <Panel title={a.filename}>
      <div className="stack detail">
        <Poster a={a} preview />
        <div className="note">
          <h2>{a.title}</h2>
          <p>{a.description}</p>
          {a.price && (
            <p>
              <b>
                {a.price} {a.currency}
              </b>
            </p>
          )}
          <div className="gallery">
            {a.images
              .filter((p) => !p.sticker)
              .map((p, i) => (
                <a
                  key={i}
                  href={p.path + (p.path.startsWith("/media/") ? "?full" : "")}
                  target="_blank"
                >
                  <img src={p.path} alt={p.title} />
                </a>
              ))}
          </div>
          <p>{a.tags}</p>
          <p>
            <a href={"/category/" + a.category}>{category}</a> ·{" "}
            {a.anonymous ? "Аноним" : a.name} ·{" "}
            {a.sold ? "Продано" : states[a.status]}
          </p>
          {a.contact && <p>Связь — {a.contact}</p>}
          {source && (
            <p className="source">
              Источник: {source.label} ·{" "}
              <a
                className="btn"
                href={source.href}
                target="_blank"
                rel="noopener noreferrer nofollow"
              >
                открыть оригинал
              </a>
            </p>
          )}
          {a.published && (
            <p>
              {date(a.published)} — {date(a.expires)}
            </p>
          )}
          {a.reason && <p>Модератор — {a.reason}</p>}
          {a.views} просмотров · В избранном у {a.likes}
        </div>
        {a.status === "published" && (
          <>
            <div className="line">
              <Share />
              {u ? (
                <Action
                  op="favorite"
                  data={{ id: a.id, on: !a.saved }}
                  label={a.saved ? "Убрать из избранного" : "В избранное"}
                />
              ) : (
                <a href="/auth">Войдите для избранного и жалоб</a>
              )}
            </div>
            {u && !a.mine && (
              <details>
                <summary>Пожаловаться</summary>
                <Action
                  op="report"
                  label="Отправить жалобу"
                  data={{ id: a.id }}
                >
                  <label>
                    Что нарушено?
                    <textarea required name="reason" maxLength={500} />
                  </label>
                </Action>
              </details>
            )}
          </>
        )}
        {a.mine && <PostActions a={a} />}
        {isStaff(u) && a.status !== "draft" && (
          <>
            <p>
              Автор для модератора — {a.name}, {a.owner_email}
            </p>
            <PostActions a={a} admin />
          </>
        )}
      </div>
    </Panel>
  );
}
export function ProfileMenu() {
  return (
    <div className="line">
      {[
        ["", "Кабинет"],
        ["/announcements", "Мои объявления"],
        ["/drafts", "Черновики"],
        ["/settings", "Настройки"],
      ].map(([p, l]) => (
        <a key={p} className="btn" href={"/profile" + p}>
          {l}
        </a>
      ))}
      <a className="btn" href="/favorites">
        Избранное
      </a>
    </div>
  );
}
