import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fileName } from "../../src/model";
import type { TgChannelMessage } from "../../src/server/ingest/tg/client";
import {
  cleanTgText,
  groupAlbums,
  normalizeTgPost,
  type TgChannelRef,
} from "../../src/server/ingest/tg/normalize";
import {
  isNormalizeSkip,
  type NormalizedPost,
} from "../../src/server/ingest/types";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures/tg");
const load = (name: string) =>
  JSON.parse(readFileSync(join(fixtures, name), "utf8")) as unknown;

type FixtureMessage = {
  id: number;
  date: number;
  text: string;
  hasPhoto: boolean;
  groupedId: string | null;
};

const channel = load("normalize-channel.json") as TgChannelRef;

function messages(name: string): TgChannelMessage[] {
  return (load(name) as FixtureMessage[]).map((item) => ({
    id: item.id,
    date: new Date(item.date * 1000),
    text: item.text,
    hasPhoto: item.hasPhoto,
    groupedId: item.groupedId,
  }));
}

function grouped(name: string) {
  const groups = groupAlbums(messages(name));
  expect(groups).toHaveLength(1);
  return groups[0];
}

function expectPost(name: string): NormalizedPost {
  const result = normalizeTgPost(grouped(name), channel);
  expect(isNormalizeSkip(result)).toBe(false);
  return result as NormalizedPost;
}

describe("Telegram groupAlbums", () => {
  it("склеивает альбом с одним groupedId и берёт подпись с любого кадра", () => {
    const group = grouped("normalize-album.json");
    expect(group.id).toBe(50);
    expect(group.groupedId).toBe("9876543210987654321");
    expect(group.text).toBe("Фотоотчёт с дня открытых дверей.");
    expect(group.photoMessageIds).toEqual([50, 51, 52]);
    expect(group.messages.map((item) => item.id)).toEqual([50, 51, 52]);
    expect(group.date).toEqual(new Date(1700000700 * 1000));
  });

  it("берёт подпись с первого кадра альбома", () => {
    const group = grouped("normalize-album-caption-first.json");
    expect(group.text).toBe("Подпись стоит на первом кадре альбома.");
    expect(group.photoMessageIds).toEqual([60, 61]);
  });

  it("сортирует кадры альбома по id, даже если история пришла в обратном порядке", () => {
    const group = grouped("normalize-album-reversed.json");
    expect(group.id).toBe(90);
    expect(group.messages.map((item) => item.id)).toEqual([90, 91, 92]);
    expect(group.photoMessageIds).toEqual([90, 91, 92]);
    expect(group.text).toBe("Подпись на среднем кадре.");
    expect(group.date).toEqual(new Date(1700001400 * 1000));
  });

  it("не смешивает одиночные посты с соседним альбомом", () => {
    const groups = groupAlbums(messages("normalize-mixed.json"));
    expect(groups.map((item) => item.id)).toEqual([70, 71, 73]);
    expect(groups[0].photoMessageIds).toEqual([]);
    expect(groups[1].text).toBe("Альбом после текстового поста.");
    expect(groups[1].photoMessageIds).toEqual([71, 72]);
    expect(groups[2].text).toBe("Ещё один одиночный пост.");
  });

  it("пустой список даёт пустой результат", () => {
    expect(groupAlbums([])).toEqual([]);
  });
});

describe("Telegram normalize", () => {
  it("мапит текстовый пост в объявление news/txt", () => {
    const result = expectPost("normalize-text.json");
    expect(result).toEqual({
      externalId: "fvt_news:41",
      sourceUrl: "https://t.me/fvt_news/41",
      publishedAt: new Date(1700000400 * 1000),
      title: "Открыта запись на олимпиаду.",
      description:
        "Открыта запись на олимпиаду.\nПодробности в деканате до пятницы.",
      tags: "ФВТ Новости",
      filename: fileName("Открыта запись на олимпиаду."),
      template: "txt",
      category: "news",
      photoUrls: [],
      photoRefs: [],
    });
    expect(result.title.length).toBeLessThanOrEqual(100);
    expect(result.description.length).toBeLessThanOrEqual(4000);
  });

  it("для одного фото ставит photoRefs и шаблон photo", () => {
    const result = expectPost("normalize-photo.json");
    expect(result.photoRefs).toEqual([42]);
    expect(result.photoUrls).toEqual([]);
    expect(result.template).toBe("photo");
    expect(result.title).toBe("Снимок с хакатона");
    expect(result.filename).toBe(fileName("Снимок с хакатона"));
    expect(result.sourceUrl).toBe("https://t.me/fvt_news/42");
  });

  it("альбом даёт один пост с id первого сообщения и шаблон print", () => {
    const result = expectPost("normalize-album.json");
    expect(result.externalId).toBe("fvt_news:50");
    expect(result.sourceUrl).toBe("https://t.me/fvt_news/50");
    expect(result.description).toBe("Фотоотчёт с дня открытых дверей.");
    expect(result.photoRefs).toEqual([50, 51, 52]);
    expect(result.template).toBe("print");
  });

  it("обрезает заголовок до 100 символов", () => {
    const result = expectPost("normalize-long-title.json");
    expect(result.title.length).toBe(100);
    expect(result.description.startsWith(result.title)).toBe(true);
    expect(result.filename.endsWith(".EXE")).toBe(true);
  });

  it("обрезает описание до 4000 символов", () => {
    const result = expectPost("normalize-long-description.json");
    expect(result.description.length).toBe(4000);
    expect(result.title.length).toBeLessThanOrEqual(100);
  });

  it("чистит лишние пробелы и пустые строки", () => {
    expect(cleanTgText("  Первая строка.  \r\n\r\n\r\nВторая   строка.  ")).toBe(
      "Первая строка.\n\nВторая строка.",
    );
    const result = expectPost("normalize-whitespace.json");
    expect(result.description).toBe("Первая строка.\n\nВторая строка.");
    expect(result.title).toBe("Первая строка.");
  });

  it("пропускает пустой пост без текста и фото", () => {
    expect(normalizeTgPost(grouped("normalize-empty.json"), channel)).toEqual({
      skip: true,
      reason: "empty",
      externalId: "fvt_news:80",
    });
  });

  it("пост только с фото получает заголовок из имени канала", () => {
    const result = expectPost("normalize-photo-only.json");
    expect(result.title).toBe("ФВТ Новости");
    expect(result.description).toBe("");
    expect(result.template).toBe("photo");
    expect(result.photoRefs).toEqual([43]);
    expect(result.tags).toBe("ФВТ Новости");
    expect(result.category).toBe("news");
  });

  it("снимает @ у username канала", () => {
    const result = normalizeTgPost(grouped("normalize-text.json"), {
      username: "@fvt_news",
      title: "ФВТ Новости",
    }) as NormalizedPost;
    expect(result.externalId).toBe("fvt_news:41");
    expect(result.sourceUrl).toBe("https://t.me/fvt_news/41");
  });
});
