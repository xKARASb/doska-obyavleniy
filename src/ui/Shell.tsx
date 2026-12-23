import { isStaff, type User, type Category } from "../model";
import type { ReactNode } from "react";
export function Panel({
  title,
  children,
  wide = false,
  close = "/",
}: {
  title: string;
  children: ReactNode;
  wide?: boolean;
  close?: string;
}) {
  return (
    <section className={"window panel" + (wide ? " wide" : "")}>
      <div className="bar">
        <h1>{title}</h1>
        <a className="btn" aria-label="Закрыть" href={close}>
          ×
        </a>
      </div>
      <div className="pad">{children}</div>
    </section>
  );
}
const chromeHost = "studspace.pnzgu.ru";
const chromeBase = "/news";
const chromeTitle = chromeHost + " — Microsoft Internet Explorer";
const menuSlugs = ["market", "lost", "job", "warranty", "master", "news"];
function chromeAddress(home: boolean, path: string) {
  return "http://" + chromeHost + chromeBase + (home ? "/2026.html" : path);
}
export function Shell({
  u,
  cats,
  children,
  home,
  path,
}: {
  u?: User;
  cats: Category[];
  children: ReactNode;
  home: boolean;
  count?: number;
  path: string;
}) {
  return (
    <div className="shell window">
      <a className="skip" href="#main">
        К содержанию
      </a>
      <header>
        <div className="bar">
          <a href="/" title={chromeTitle}>
            {chromeTitle}
          </a>
          <a href="#bottom" className="btn" aria-label="Вниз">
            _
          </a>
          <a href="/" className="btn" aria-label="На главную">
            □
          </a>
          <a href="/" className="btn" aria-label="Закрыть">
            ×
          </a>
        </div>
        <nav>
          <details>
            <summary>Файл</summary>
            <div className="window dropdown">
              {[
                ["/", "Все объявления"],
                ["/favorites", "Избранное"],
                ["/profile/drafts", "Черновики"],
                ["/rules", "Правила"],
                ["/about", "О проекте"],
                ...cats.map((c) => ["/category/" + c.slug, c.name]),
              ].map(([href, name]) => (
                <a href={href} key={href}>
                  {name}
                </a>
              ))}
            </div>
          </details>
          <a href="/">Объявления</a>
          {menuSlugs.map((slug) => {
            const c = cats.find((item) => item.slug === slug);
            return (
              c && (
                <a
                  className="desktop"
                  key={c.slug}
                  href={"/category/" + c.slug}
                >
                  {c.name}
                </a>
              )
            );
          })}
          <a className="push" href="/search">
            Поиск
          </a>
          {isStaff(u) && <a href="/admin">Админ</a>}
          <a href={u ? "/profile" : "/auth"}>{u ? "Кабинет" : "Вход"}</a>
          <a className="create" href="/create">
            + Подать
          </a>
        </nav>
        <form action="/search" className="address">
          <label htmlFor="address">Адрес:</label>
          <input
            id="address"
            name="q"
            maxLength={100}
            aria-label="Быстрый поиск"
            placeholder={chromeAddress(home, path)}
          />
          <a className="btn down" href="/search" aria-label="Открыть фильтры">
            ▼
          </a>
          <button>OK</button>
        </form>
      </header>
      <main id="main">
        {home && (
          <div className="mast">
            <span>
              100%
              <br />
              ФВТ!!!
            </span>
            <div>
              <h1>ДОСКА ОБЪЯВЛЕНИЙ ФВТ</h1>
              <b>СУПЕР-МЕГА ПОРТАЛ СТУДЕНЧЕСКОЙ РЕКЛАМЫ НОВОГО ПОКОЛЕНИЯ!!!</b>
            </div>
            <img src="/art/f1.webp" alt="" />
            <strong>
              ХИТ
              <br />
              2026!!!
            </strong>
          </div>
        )}
        {children}
      </main>
      <footer id="bottom">
        <span>Готово · ФВТ</span>
        <a href="/favorites">Избранное</a>
        <a href="/rules">Правила</a>
        <a href="/about">О проекте</a>
        <a href="#main">Наверх ↑</a>
      </footer>
    </div>
  );
}
