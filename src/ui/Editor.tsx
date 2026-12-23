"use client";
import { useEffect, useRef, useState } from "react";
import {
  type Ad,
  type Asset,
  type Category,
  type Theme,
  templates,
  palettes,
  positions,
  sizes,
  fileName,
  original,
  form,
  width,
} from "../model";
import { Poster, Picture } from "./Poster";
import { Upload, send } from "./Actions";
function Select({
  label,
  values,
  value,
  update,
}: {
  label: string;
  values: Record<string, string>;
  value: string;
  update: (s: string) => void;
}) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => update(e.target.value)}>
        {Object.entries(values).map(([v, n]) => (
          <option key={v} value={v}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}
export function Editor({
  initial,
  cats,
  assets,
  enabled,
  userId,
  review,
}: {
  initial: Ad;
  cats: Category[];
  assets: Asset[];
  enabled: Theme[];
  userId: string;
  review: boolean;
}) {
  const [a, set] = useState(initial),
    [tab, show] = useState(0),
    [mode, view] = useState(0),
    [selected, select] = useState(0);
  const [query, filter] = useState(""),
    [group, groupBy] = useState(""),
    [picked, pick] = useState<Asset>();
  const [message, tell] = useState(""),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [dirty, mark] = useState(false);
  const [agreed, agree] = useState(false),
    [attempt, retry] = useState(0);
  const modal = useRef<HTMLDialogElement>(null);
  const draft = initial.status === "draft";
  const key = "fvt:" + userId + ":" + (initial.version ? initial.id : "new");
  const storage = useRef(key),
    [publishing, publishLock] = useState(false);
  const saving = useRef(false),
    revision = useRef(0),
    version = useRef(initial.version);
  const latest = useRef(initial);
  const config = a.design_config;
  function patch(values: Partial<Ad>) {
    const next = { ...latest.current, ...values };
    latest.current = next;
    set(next);
    revision.current++;
    mark(true);
    fail("");
    tell("Есть изменения");
    try {
      localStorage.setItem(
        storage.current,
        JSON.stringify({ ...next, version: version.current }),
      );
    } catch {
      tell("Локальное сохранение недоступно");
    }
  }
  useEffect(() => {
    try {
      const item = JSON.parse(localStorage.getItem(key) || "null");
      if (
        item &&
        item.version === initial.version &&
        form.safeParse(item).success
      ) {
        latest.current = item;
        set(item);
        mark(true);
        tell("Изменения восстановлены");
      }
    } catch {}
  }, [key, initial.version]);
  async function save(publish = false, manual = true) {
    if (saving.current) {
      if (manual) tell("Идёт автосохранение. Нажмите ещё раз через секунду.");
      return;
    }
    if (
      publish &&
      (!agreed ||
        !latest.current.title.trim() ||
        !latest.current.description.trim())
    ) {
      fail("Добавьте заголовок, описание и согласитесь с правилами.");
      show(0);
      return;
    }
    const snapshot = latest.current,
      rev = revision.current;
    saving.current = true;
    wait(true);
    publishLock(publish);
    tell("Сохраняю…");
    fail("");
    try {
      const result = await send(publish ? "publish" : "draft", {
        ...snapshot,
        agreed,
        version: version.current,
      });
      version.current = result.version;
      if (publish) {
        localStorage.removeItem(storage.current);
        location.assign(result.url);
        return;
      }
      if (!initial.version) {
        localStorage.removeItem(key);
        storage.current = "fvt:" + userId + ":" + snapshot.id;
        history.replaceState(
          history.state,
          "",
          "/announcement/" + snapshot.id + "/edit",
        );
      }
      if (rev === revision.current) {
        mark(false);
        localStorage.removeItem(storage.current);
        tell("Черновик сохранён");
      } else {
        localStorage.setItem(
          storage.current,
          JSON.stringify({ ...latest.current, version: version.current }),
        );
        retry((v) => v + 1);
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : "Нет связи");
      tell("Изменения не отправлены");
      if (!manual && e instanceof TypeError && attempt < 3)
        setTimeout(() => retry((v) => v + 1), 4000);
    } finally {
      saving.current = false;
      wait(false);
      publishLock(false);
    }
  }
  useEffect(() => {
    if (!dirty || !draft || saving.current) return;
    const timer = setTimeout(() => void save(false, false), 1000);
    return () => clearTimeout(timer);
    // save reads the latest revision through refs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, dirty, draft, attempt]);
  const photos = a.images.filter((p) => !p.sticker),
    current = photos[selected];
  function add(asset: Asset, replace = false) {
    const images = [...latest.current.images];
    const index = replace && current ? images.indexOf(current) : -1;
    if (
      index < 0 &&
      images.filter((i) => i.sticker === asset.sticker).length >=
        (asset.sticker ? 3 : 4)
    ) {
      fail("Можно добавить 4 фото и 3 наклейки");
      return;
    }
    const pic = { ...asset, crop: original };
    if (index < 0) images.push(pic);
    else images[index] = pic;
    if (!asset.sticker && index < 0) select(photos.length);
    patch({ images });
    modal.current?.close();
  }
  const options = Object.fromEntries(enabled.map((t) => [t, templates[t]]));
  return (
    <>
      <div className="line mobile editor-tabs">
        {["Текст", "Вид", "Графика"].map((l, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => show(i)}>
            {l}
          </button>
        ))}
      </div>
      <fieldset
        disabled={publishing}
        className="editor"
        data-tab={tab}
        style={{ border: 0, padding: 0, margin: 0 }}
      >
        <div className="stack">
          <Select
            label="Категория"
            values={Object.fromEntries(cats.map((c) => [c.slug, c.name]))}
            value={a.category}
            update={(category) => patch({ category })}
          />
          <label>
            Заголовок
            <input
              maxLength={100}
              value={a.title}
              onChange={(e) => patch({ title: e.target.value })}
            />
          </label>
          <label>
            Имя окна
            <input
              maxLength={56}
              placeholder={fileName(a.title)}
              value={a.filename}
              onChange={(e) => patch({ filename: e.target.value })}
            />
          </label>
          <label>
            Описание
            <textarea
              maxLength={4000}
              value={a.description}
              onChange={(e) => patch({ description: e.target.value })}
            />
          </label>
          <label>
            Теги
            <input
              value={a.tags}
              maxLength={180}
              onChange={(e) => patch({ tags: e.target.value })}
            />
          </label>
          <div className="line">
            <label>
              Цена
              <input
                type="number"
                min="0"
                max="9999999999"
                step="0.01"
                value={a.price}
                onChange={(e) => patch({ price: e.target.value })}
              />
            </label>
            <Select
              label="Валюта"
              values={{ "₽": "₽", "₸": "₸", $: "$", "€": "€" }}
              value={a.currency}
              update={(currency) =>
                patch({ currency: currency as Ad["currency"] })
              }
            />
          </div>
          <label>
            <input
              type="checkbox"
              checked={a.anonymous}
              onChange={(e) =>
                patch({
                  anonymous: e.target.checked,
                  contact: e.target.checked ? "" : a.contact,
                })
              }
            />{" "}
            Скрыть имя
          </label>
          <label>
            Контакт для всех читателей
            <input
              maxLength={200}
              value={a.contact}
              onChange={(e) => patch({ contact: e.target.value })}
            />
          </label>
          <Select
            label="Шаблон"
            values={options}
            value={a.template}
            update={(t) => patch({ template: t as Theme })}
          />
          <label>
            Акцент или подпись
            <input
              maxLength={28}
              value={config.accent}
              onChange={(e) =>
                patch({ design_config: { ...config, accent: e.target.value } })
              }
            />
          </label>
          {(
            [
              ["palette", "Цвет", palettes],
              ["size", "Формат", sizes],
              ["position", "Рисунок", positions],
            ] as const
          ).map(([key, label, values]) => (
            <Select
              key={key}
              label={label}
              values={values}
              value={config[key]}
              update={(v) => patch({ design_config: { ...config, [key]: v } })}
            />
          ))}
        </div>
        <div className="stage">
          <div className="line">
            {["Стена", "Развернуть", "Телефон"].map((l, i) => (
              <button key={i} aria-pressed={mode === i} onClick={() => view(i)}>
                {l}
              </button>
            ))}
          </div>
          <div
            className="preview-frame"
            style={{
              maxWidth: [width(a) * 2, 1200, 350][mode],
              margin: "auto",
            }}
          >
            <Poster
              a={{
                ...a,
                description:
                  mode === 1 ? a.description : a.description.slice(0, 540),
              }}
              preview
            />
          </div>
          {mode === 1 && (
            <div className="note">
              {a.description}
              <p>{a.contact}</p>
            </div>
          )}
        </div>
        <div className="tools stack">
          <Upload done={add} />
          <div className="line">
            {a.images.map((p, i) => (
              <div key={i}>
                {p.sticker ? (
                  <img alt={p.title} width="60" src={p.path} />
                ) : (
                  <button
                    aria-pressed={p === current}
                    onClick={() => select(photos.indexOf(p))}
                  >
                    Фото {photos.indexOf(p) + 1}
                  </button>
                )}
                <button
                  aria-label={"Убрать " + p.title}
                  onClick={() => {
                    patch({ images: a.images.filter((x) => x !== p) });
                    select(0);
                  }}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
          {current && (
            <div className="note">
              <div style={{ height: 130, display: "grid" }}>
                <Picture pic={current} />
              </div>
              {(["zoom", "x", "y"] as const).map((field, i) => (
                <label key={field}>
                  {["Масштаб", "По горизонтали", "По вертикали"][i]}{" "}
                  <input
                    type="range"
                    min={i ? 0 : 1}
                    max={i ? 100 : 4}
                    step={i ? 1 : 0.1}
                    value={current.crop[field]}
                    onChange={(e) =>
                      patch({
                        images: a.images.map((p) =>
                          p === current
                            ? {
                                ...p,
                                crop: {
                                  ...p.crop,
                                  [field]: Number(e.target.value),
                                },
                              }
                            : p,
                        ),
                      })
                    }
                  />
                </label>
              ))}
              {selected > 0 && (
                <button
                  onClick={() => {
                    patch({
                      images: [
                        current,
                        ...a.images.filter((p) => p !== current),
                      ],
                    });
                    select(0);
                  }}
                >
                  Сделать главным
                </button>
              )}
            </div>
          )}
          <label>
            Поиск в библиотеке
            <input
              type="search"
              value={query}
              onChange={(e) => filter(e.target.value)}
            />
          </label>
          <Select
            label="Коллекция"
            values={{
              "": "Все файлы",
              ...Object.fromEntries(
                assets.map((b) => [b.category, b.category]),
              ),
            }}
            value={group}
            update={groupBy}
          />
          <div className="catalog">
            {assets
              .filter(
                (b) =>
                  (!group || b.category === group) &&
                  (b.title + " " + b.tags)
                    .toLowerCase()
                    .includes(query.toLowerCase()),
              )
              .map((b) => (
                <button
                  key={b.id}
                  onClick={() => {
                    pick(b);
                    modal.current?.showModal();
                  }}
                >
                  <img loading="lazy" alt="" src={b.path} />
                  {b.title}
                </button>
              ))}
          </div>
          <dialog className="window" ref={modal} aria-label="Выбор файла">
            {picked && (
              <>
                <img src={picked.path} alt={picked.title} />
                <div className="line">
                  <button onClick={() => add(picked)}>Добавить</button>
                  {current && !picked.sticker && (
                    <button onClick={() => add(picked, true)}>Заменить</button>
                  )}
                  <button onClick={() => modal.current?.close()}>
                    Закрыть
                  </button>
                </div>
              </>
            )}
          </dialog>
        </div>
      </fieldset>
      <div className="stack pad editor-actions">
        <label>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => agree(e.target.checked)}
          />{" "}
          Согласен с{" "}
          <a href="/rules" target="_blank">
            правилами
          </a>
          . Имею право публиковать фото и контакты.
        </label>
        <div className="line">
          {draft && (
            <button disabled={busy} onClick={() => save()}>
              <span className="editor-draft-full">Сохранить черновик</span>
              <span className="editor-draft-short">Черновик</span>
            </button>
          )}
          <button
            disabled={busy}
            className="primary"
            onClick={() => save(true)}
          >
            {review ? "На модерацию" : "Опубликовать"}
          </button>
          <span role="status">{message}</span>
        </div>
        {error && (
          <div role="alert" className="error">
            {error}
          </div>
        )}
      </div>
    </>
  );
}
