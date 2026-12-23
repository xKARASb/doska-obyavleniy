"use client";
import { useEffect, useState, type ReactNode } from "react";
export function WindowSlot({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const [hidden, set] = useState(false);
  return (
    <div className="slot">
      {!hidden && children}
      <button
        type="button"
        className={hidden ? "restore" : "hide-ad"}
        onClick={() => set(!hidden)}
        aria-label={(hidden ? "Вернуть " : "Скрыть ") + title}
      >
        {hidden ? (
          "Вернуть окно · " + title
        ) : (
          <span className="hide-ad-x" aria-hidden="true">
            ×
          </span>
        )}
      </button>
    </div>
  );
}
export function Connection() {
  const [info, set] = useState("");
  useEffect(() => {
    const refresh = () =>
      set(navigator.onLine ? "" : "Нет сети. Проверьте соединение.");
    const away = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey ||
        event.button
      )
        return;
      const link =
        event.target instanceof Element ? event.target.closest("a") : null;
      if (
        link &&
        link.target !== "_blank" &&
        link.origin === location.origin &&
        !link.hash &&
        navigator.onLine
      )
        set("Открываю файл…");
    };
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        const menu =
          document.querySelector<HTMLDetailsElement>("nav details[open]");
        if (menu) {
          menu.open = false;
          menu.querySelector("summary")?.focus();
        }
      }
    };
    refresh();
    window.addEventListener("pageshow", refresh);
    window.addEventListener("offline", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("click", away);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      window.removeEventListener("click", away);
      window.removeEventListener("keydown", close);
    };
  }, []);
  return info ? (
    <span className="connection window" aria-live="polite">
      {info}
    </span>
  ) : null;
}
