import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { fileName } from "../../src/model";
import { vkGroup, vkWallPost } from "../../src/server/ingest/vk/client";
import {
  cleanVkText,
  normalizeVkPost,
} from "../../src/server/ingest/vk/normalize";
import {
  isNormalizeSkip,
  type NormalizedPost,
} from "../../src/server/ingest/types";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "fixtures/vk");
const load = (name: string) =>
  JSON.parse(readFileSync(join(fixtures, name), "utf8")) as unknown;

const group = vkGroup.parse(load("normalize-group.json"));
const post = (name: string) => vkWallPost.parse(load(name));

function expectPost(name: string): NormalizedPost {
  const result = normalizeVkPost(post(name), group);
  expect(isNormalizeSkip(result)).toBe(false);
  return result as NormalizedPost;
}

describe("VK normalize", () => {
  it("мапит текстовый пост в объявление news/txt", () => {
    const result = expectPost("normalize-text.json");
    expect(result).toEqual({
      externalId: "-100_41",
      sourceUrl: "https://vk.com/wall-100_41",
      publishedAt: new Date(1700000400 * 1000),
      title: "Открыта запись на олимпиаду.",
      description:
        "Открыта запись на олимпиаду.\nПодробности в деканате до пятницы.",
      tags: "ФВТ Новости",
      filename: fileName("Открыта запись на олимпиаду."),
      template: "txt",
      category: "news",
      photoUrls: [],
    });
    expect(result.title.length).toBeLessThanOrEqual(100);
    expect(result.description.length).toBeLessThanOrEqual(4000);
  });

  it("берёт самый большой размер фото и шаблон photo для короткого поста", () => {
    const result = expectPost("normalize-photo.json");
    expect(result.photoUrls).toEqual(["https://example.invalid/w.jpg"]);
    expect(result.template).toBe("photo");
    expect(result.title).toBe("Снимок с хакатона");
    expect(result.filename).toBe(fileName("Снимок с хакатона"));
  });

  it("для нескольких фото выбирает orig_photo и шаблон print", () => {
    const result = expectPost("normalize-multi-photo.json");
    expect(result.photoUrls).toEqual([
      "https://example.invalid/a-orig.jpg",
      "https://example.invalid/b-y.jpg",
    ]);
    expect(result.template).toBe("print");
  });

  it("чистит разметку VK вида [club1|name]", () => {
    expect(
      cleanVkText(
        "Встреча с [club123|кафедрой ИВТ] и [id1|Иваном Петровым].<br>Пишите в [public100|ФВТ Новости]. &amp; не забудьте паспорт.",
      ),
    ).toBe(
      "Встреча с кафедрой ИВТ и Иваном Петровым.\nПишите в ФВТ Новости. & не забудьте паспорт.",
    );
    const result = expectPost("normalize-markup.json");
    expect(result.description).toBe(
      "Встреча с кафедрой ИВТ и Иваном Петровым.\nПишите в ФВТ Новости. & не забудьте паспорт.",
    );
    expect(result.description).not.toMatch(/\[(?:club|id|public)/);
    expect(result.title).toBe("Встреча с кафедрой ИВТ и Иваном Петровым.");
  });

  it("обрезает заголовок до 100 символов", () => {
    const result = expectPost("normalize-long-title.json");
    expect(result.title.length).toBe(100);
    expect(result.description.startsWith(result.title)).toBe(true);
    expect(result.filename.endsWith(".EXE")).toBe(true);
  });

  it("пропускает рекламу marked_as_ads", () => {
    expect(normalizeVkPost(post("normalize-ads.json"), group)).toEqual({
      skip: true,
      reason: "ads",
      externalId: "-100_46",
    });
  });

  it("для репоста берёт оригинальный текст и фото", () => {
    const result = expectPost("normalize-repost.json");
    expect(result.externalId).toBe("-100_47");
    expect(result.sourceUrl).toBe("https://vk.com/wall-100_47");
    expect(result.description).toBe(
      "Оригинальный текст репоста из другого паблика.",
    );
    expect(result.photoUrls).toEqual(["https://example.invalid/repost-z.jpg"]);
    expect(result.publishedAt).toEqual(new Date(1700001000 * 1000));
  });

  it("сохраняет комментарий к репосту вместе с оригинальным текстом", () => {
    const result = expectPost("normalize-repost-comment.json");
    expect(result.description).toBe(
      "Делимся важным объявлением.\n\nЗавтра не будет пар у второго курса.",
    );
    expect(result.title).toBe("Делимся важным объявлением.");
  });

  it("пропускает пустой пост без текста и фото", () => {
    expect(normalizeVkPost(post("normalize-empty.json"), group)).toEqual({
      skip: true,
      reason: "empty",
      externalId: "-100_49",
    });
  });

  it("пост только с фото получает заголовок из имени паблика", () => {
    const result = expectPost("normalize-photo-only.json");
    expect(result.title).toBe("ФВТ Новости");
    expect(result.description).toBe("");
    expect(result.template).toBe("photo");
    expect(result.photoUrls).toEqual(["https://example.invalid/only.jpg"]);
    expect(result.tags).toBe("ФВТ Новости");
    expect(result.category).toBe("news");
  });

  it("читает существующую фикстуру стены клиента", () => {
    const page = load("wall-page-1.json") as {
      response: { items: unknown[] };
    };
    const wallPost = vkWallPost.parse(page.response.items[0]);
    const result = normalizeVkPost(wallPost, group);
    expect(isNormalizeSkip(result)).toBe(false);
    const normalized = result as NormalizedPost;
    expect(normalized.sourceUrl).toBe("https://vk.com/wall-100_30");
    expect(normalized.photoUrls).toEqual(["https://example.invalid/x.jpg"]);
    expect(normalized.template).toBe("photo");
  });
});
