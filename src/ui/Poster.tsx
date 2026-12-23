import { WindowSlot } from "./WindowTools";
import { type Ad, type Pic, rows, width, fileName } from "../model";
export function Picture({ pic, full = false }: { pic: Pic; full?: boolean }) {
  const { x, y, zoom } = pic.crop;
  return (
    <span className="picture">
      <img
        alt={pic.title}
        loading="lazy"
        src={pic.path + (full && pic.path.startsWith("/media/") ? "?full" : "")}
        style={{
          transform: "scale(" + zoom + ")",
          transformOrigin: x + "% " + y + "%",
          objectPosition: x + "% " + y + "%",
          objectFit: zoom > 1 ? "cover" : "contain",
        }}
      />
    </span>
  );
}
export function Poster({ a, preview = false }: { a: Ad; preview?: boolean }) {
  const { template: t, images, design_config: d } = a;
  const pics = images.filter((i) => !i.sticker),
    stickers = images.filter((i) => i.sticker);
  const title = a.title || "Ваш заголовок",
    lines = a.description.split("\n"),
    credit = a.anonymous ? "Аноним" : a.name;
  const price =
    a.price !== ""
      ? Number(a.price).toLocaleString("ru-RU") + " " + a.currency
      : "";
  const footer = price || d.accent || credit;
  const headline = <strong className="headline">{title}</strong>;
  const photo = pics[0] && <Picture pic={pics[0]} />;
  const body = (
    <span className="copy">{a.description || "Текст объявления"}</span>
  );
  const inner = (
    <>
      <span className="bar">
        <span>{a.filename || fileName(a.title)}</span>
      </span>
      <span className={"poster " + d.palette + " pos-" + d.position}>
        {t === "friend" ? (
          <>
            <span className="score">
              {photo || <b>{d.accent || "?!"}</b>}
              <small>НЕ ДЛЯ СЕБЯ!</small>
            </span>
            <span className="friendbody">
              {headline}
              {body}
              <span className="fake">
                От: {credit} {price}
              </span>
            </span>
          </>
        ) : t === "lots" ? (
          <>
            <span className="lothead">
              {photo}
              <span className="lotcopy">
                {headline}
                <span className="lotby">
                  {credit}
                  {price ? " · " + price : ""}
                </span>
                {d.accent ? (
                  <span className="lotaccent">{d.accent}</span>
                ) : null}
              </span>
            </span>
            <span className="lots">
              {(lines.length > 1 ? lines : a.description.split(". "))
                .slice(0, 4)
                .map((l, i) => (
                  <span key={i}>
                    <b>
                      {i + 1}. {l.split(" — ")[0]}
                    </b>
                    {l.split(" — ").slice(1).join(" — ")}
                  </span>
                ))}
            </span>
          </>
        ) : t === "pro" ? (
          <>
            <span className="probody">
              {photo}
              <span>
                {headline}
                {lines.slice(0, 3).map((l, i) => (
                  <span key={i}>{l}</span>
                ))}
              </span>
            </span>
            <span className="fake">{footer}</span>
          </>
        ) : (
          <>
            <span className="content">
              {t === "course" && pics[1] && (
                <span className="second">
                  <Picture pic={pics[1]} />
                </span>
              )}
              {["cars", "txt", "dialog"].includes(t) && headline}
              {photo}
              {t === "cars" && pics[1] && <Picture pic={pics[1]} />}
              {!["cars", "txt", "dialog"].includes(t) && headline}
              {t === "course" && <b>{d.accent}</b>}
              {body}
            </span>
            <span className="credit">
              {t === "print" ? (
                <>
                  {credit}
                  <span className="fake">
                    {price || a.contact || "Подробнее"}
                  </span>
                </>
              ) : t === "dialog" ? (
                <span className="fake">ОК</span>
              ) : (
                footer
              )}
            </span>
          </>
        )}
        {stickers.length > 0 && (
          <span className="stickers">
            {stickers.map((s, i) => (
              <Picture pic={s} key={i} />
            ))}
          </span>
        )}
      </span>
    </>
  );
  const cls = "window ad t-" + t + " size-" + d.size;
  return preview ? (
    <div className={cls}>{inner}</div>
  ) : (
    <a className={cls} href={"/announcement/" + a.id}>
      {inner}
    </a>
  );
}
export type EmptyKind = "home" | "news" | "favorites" | "search" | "board";
const emptyCopy: Record<
  EmptyKind,
  { file: string; title: string; text: string; href: string; ok: string }
> = {
  home: {
    file: "NEWS.TXT",
    title: "Новостей пока нет",
    text: "Одобренные записи из VK и Telegram появятся на этой полосе.",
    href: "/about",
    ok: "ОК",
  },
  news: {
    file: "NEWS.TXT",
    title: "В «Новостях» пока пусто",
    text: "Когда запись одобрят, она появится в этом разделе.",
    href: "/",
    ok: "ОК",
  },
  favorites: {
    file: "FAVORITES.TXT",
    title: "В избранном пока ничего нет",
    text: "Откройте объявление и сохраните его в избранное.",
    href: "/search",
    ok: "ОК",
  },
  search: {
    file: "SEARCH.TXT",
    title: "Ничего не найдено",
    text: "Попробуйте другой запрос или снимите фильтры.",
    href: "/search",
    ok: "Изменить поиск",
  },
  board: {
    file: "BOARD.TXT",
    title: "Здесь пока нет объявлений",
    text: "В этом разделе пока пусто.",
    href: "/search",
    ok: "Изменить поиск",
  },
};
function EmptyWall({ kind }: { kind: EmptyKind }) {
  const c = emptyCopy[kind];
  return (
    <section className={"window empty empty-" + kind} role="status">
      <div className="bar">
        <span>{c.file}</span>
        <a className="btn" href="/" aria-label="Закрыть">
          ×
        </a>
      </div>
      <div className="empty-body">
        <b className="empty-icon" aria-hidden="true">
          i
        </b>
        <div>
          <strong>{c.title}</strong>
          <p>{c.text}</p>
        </div>
        <a className="btn" href={c.href}>
          {c.ok}
        </a>
      </div>
    </section>
  );
}
export function Wall({
  items,
  home = false,
  kind,
}: {
  items: Ad[];
  home?: boolean;
  kind?: EmptyKind;
}) {
  if (!items.length)
    return <EmptyWall kind={kind || (home ? "home" : "board")} />;
  const groups = rows(items);
  return (
    <div className="wall">
      {groups.map((group, i) => {
        const stamp =
          home && group.length === 1 && group[0].template === "course";
        return (
          <div
            className="row"
            key={i}
            style={{
              gridTemplateColumns:
                group.map((a) => width(a) + "fr").join(" ") +
                (stamp ? " 214fr" : ""),
            }}
          >
            {group.map((a) => (
              <WindowSlot key={a.id} title={a.title}>
                <Poster a={a} />
              </WindowSlot>
            ))}
            {stamp && (
              <a className="stamp" href="/about">
                <span>
                  ОДОБРЕНО
                  <br />
                  ДАЖЕ КОТАМИ
                  <br />И ФВТ!!!
                </span>
                <img src="/art/f8.webp" alt="Удивлённый кот" />
                <span className="url">WWW.STUDSPACE.PNZGU.RU/NEWS</span>
              </a>
            )}
          </div>
        );
      })}
    </div>
  );
}
