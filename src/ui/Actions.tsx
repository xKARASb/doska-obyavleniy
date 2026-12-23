"use client";
import { useEffect, useState, type ReactNode } from "react";
import { type Asset, type User } from "../model";
export async function send(action: string, data: object = {}) {
  const res = await fetch("/api", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...data, action }),
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error);
  return out;
}
export function Action({
  op,
  data = {},
  label,
  children,
  danger = false,
  primary = false,
}: {
  op: string;
  data?: object;
  label: string;
  children?: ReactNode;
  danger?: boolean;
  primary?: boolean;
}) {
  const [state, set] = useState(""),
    [busy, wait] = useState(false);
  const [ready, enable] = useState(false);
  useEffect(() => enable(true), []);
  return (
    <form
      method="post"
      className={children ? "stack" : "line"}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || (danger && !window.confirm(label + "?"))) return;
        const f = new FormData(e.currentTarget);
        const fields: Record<string, unknown> = Object.fromEntries(f);
        for (const box of e.currentTarget.querySelectorAll<HTMLInputElement>(
          "input[type=checkbox]",
        ))
          fields[box.name] = box.checked;
        if (op === "settings") fields.enabled = f.getAll("enabled");
        if (op === "verify" || op === "reset")
          fields.code = location.hash.slice(1);
        wait(true);
        set("");
        try {
          const result = await send(op, { ...data, ...fields });
          if (result.url) {
            if (op === "logout") {
              try {
                for (const k of Object.keys(localStorage))
                  if (k.startsWith("fvt:")) localStorage.removeItem(k);
              } catch {}
            }
            location.assign(result.url);
          } else if (result.message) {
            set(result.message);
            wait(false);
          } else location.reload();
        } catch (err) {
          set(err instanceof Error ? err.message : "Ошибка связи");
          wait(false);
        }
      }}
    >
      {children}
      <div className="line">
        <button className={primary ? "primary" : ""} disabled={!ready || busy}>
          {busy ? "Подождите…" : label}
        </button>
        {state && (
          <span className="note" role="status">
            {state}
          </span>
        )}
      </div>
    </form>
  );
}
export function Auth({ mode }: { mode: string }) {
  const options = {
    login: "Войти",
    register: "Зарегистрироваться",
    forgot: "Получить ссылку",
    verify: "Подтвердить почту",
    reset: "Сменить пароль",
  };
  const op = Object.hasOwn(options, mode)
    ? (mode as keyof typeof options)
    : "login";
  return (
    <div className="stack auth">
      <div className="auth-nav" role="navigation" aria-label="Доступ к доске">
        <a
          className="btn"
          href="/auth"
          aria-current={op === "login" ? "page" : undefined}
        >
          Вход
        </a>
        <a
          className="btn"
          href="/auth?mode=register"
          aria-current={op === "register" ? "page" : undefined}
        >
          Регистрация
        </a>
        <a
          className="btn"
          href="/auth?mode=forgot"
          aria-current={op === "forgot" ? "page" : undefined}
        >
          Забыли пароль?
        </a>
      </div>
      <Action op={op} label={options[op]} primary>
        {op === "register" && (
          <label>
            Имя на доске
            <input name="name" required minLength={2} maxLength={48} />
          </label>
        )}
        {op !== "verify" && op !== "reset" && (
          <label>
            Электронная почта
            <input type="email" name="email" autoComplete="email" required />
          </label>
        )}
        {op !== "verify" && op !== "forgot" && (
          <label>
            Пароль · от 10 символов
            <input
              name="password"
              autoComplete={
                op === "login" ? "current-password" : "new-password"
              }
              type="password"
              minLength={10}
              maxLength={128}
              required
            />
          </label>
        )}
      </Action>
    </div>
  );
}
export function Share() {
  const [msg, set] = useState("Поделиться");
  return (
    <button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(location.href);
          set("Ссылка скопирована");
        } catch {
          window.prompt("Скопируйте ссылку", location.href);
        }
      }}
    >
      {msg}
    </button>
  );
}
export function Upload({
  done,
  replace,
}: {
  done: (a: Asset) => void;
  replace?: string;
}) {
  const [progress, set] = useState<number>(),
    [error, fail] = useState("");
  function upload(file?: File) {
    if (!file || progress !== undefined) return;
    fail("");
    set(0);
    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      "/api" + (replace ? "?replace=" + encodeURIComponent(replace) : ""),
    );
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => set(Math.round((100 * e.loaded) / e.total));
    xhr.onloadend = () => {
      set(undefined);
      if (xhr.status === 200) done(xhr.response.asset);
      else fail(xhr.response?.error || "Не удалось загрузить фото");
    };
    xhr.send(file);
  }
  return (
    <div
      className="note"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        upload(e.dataTransfer.files[0]);
      }}
    >
      <label>
        {replace ? "Заменить файл" : "Загрузить или перетащить фото"}
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          disabled={progress !== undefined}
          onChange={(e) => {
            upload(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      {progress !== undefined && (
        <progress value={progress} max={100} aria-label="Загрузка" />
      )}
      {error && <span role="alert">{error}</span>}
    </div>
  );
}
export function Settings({ u, src }: { u: User; src?: string }) {
  const [avatar, set] = useState(u.avatar),
    [path, show] = useState(src);
  return (
    <div className="stack cabinet">
      {path && (
        <div>
          <img className="avatar" alt="Аватар" src={path} />
          <button
            onClick={() => {
              set(null);
              show(undefined);
            }}
          >
            Убрать
          </button>
        </div>
      )}
      <Upload
        done={(a) => {
          set(a.id);
          show(a.path);
        }}
      />
      <Action op="profile" label="Сохранить профиль" data={{ avatar }}>
        <label>
          Имя
          <input
            name="name"
            required
            minLength={2}
            maxLength={48}
            defaultValue={u.name}
          />
        </label>
        <label>
          Контакт для новых объявлений
          <input name="contact" maxLength={200} defaultValue={u.contact} />
        </label>
        <label>
          <input
            name="anonymous"
            type="checkbox"
            defaultChecked={u.anonymous}
          />{" "}
          Новые объявления анонимны по умолчанию
        </label>
      </Action>
    </div>
  );
}
