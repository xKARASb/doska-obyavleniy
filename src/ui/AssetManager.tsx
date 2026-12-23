"use client";
import { useState } from "react";
import { type Asset } from "../model";
import { Action, Upload } from "./Actions";
export function AssetManager({ assets }: { assets: Asset[] }) {
  const [a, pick] = useState<Asset>(),
    [q, set] = useState("");
  return (
    <div className="stack">
      <Upload
        done={(b) => pick({ ...b, position: 0, active: true, category: "ФВТ" })}
      />
      {a && (
        <div className="record" key={a.id}>
          <img className="avatar" alt={a.title} src={a.path} />
          <Action op="asset" data={{ id: a.id }} label="Сохранить в библиотеке">
            <div className="line">
              {(
                [
                  ["title", "Название"],
                  ["category", "Раздел"],
                  ["tags", "Теги"],
                  ["source", "Источник"],
                  ["license", "Лицензия"],
                  ["position", "Порядок"],
                ] as const
              ).map(([field, label]) => (
                <label key={field}>
                  {label}
                  <input
                    required={field !== "tags"}
                    defaultValue={a[field]}
                    name={field}
                  />
                </label>
              ))}
            </div>
            <label>
              <input defaultChecked={a.active} type="checkbox" name="active" />{" "}
              Включено
            </label>
            <label>
              <input
                defaultChecked={a.sticker}
                type="checkbox"
                name="sticker"
              />{" "}
              Наклейка
            </label>
          </Action>
          {assets.some((x) => x.id === a.id) && (
            <Upload replace={a.id} done={() => location.reload()} />
          )}
        </div>
      )}
      <label>
        Найти файл
        <input value={q} onChange={(e) => set(e.target.value)} />
      </label>
      <div className="catalog admin-assets">
        {assets
          .filter((b) =>
            (b.title + b.tags + b.category)
              .toLowerCase()
              .includes(q.toLowerCase()),
          )
          .map((b) => (
            <button key={b.id} title={b.title} onClick={() => pick(b)}>
              <img alt="" loading="lazy" src={b.path} />
              <span className="admin-asset-name">
                {b.active ? "" : "[Выкл] "}
                {b.title}
              </span>
            </button>
          ))}
      </div>
    </div>
  );
}
