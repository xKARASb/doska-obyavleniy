"use client";
import { useEffect, useRef } from "react";
export function AdminTabs({
  sections,
  current,
}: {
  sections: string[][];
  current: string;
}) {
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = strip.current;
    const active = nav?.querySelector("[aria-current='page']");
    if (!nav || !(active instanceof HTMLElement)) return;
    const left = active.offsetLeft - (nav.clientWidth - active.clientWidth) / 2;
    nav.scrollTo({ left: Math.max(0, left) });
  }, [current]);
  return (
    <nav className="line admin-tabs" aria-label="Разделы админки" ref={strip}>
      {sections.map(([key, title]) => (
        <a
          className="btn"
          key={key}
          href={"/admin" + (key ? "/" + key : "")}
          aria-current={key === current ? "page" : undefined}
        >
          {title}
        </a>
      ))}
    </nav>
  );
}
