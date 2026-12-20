import { existsSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import type { Queryable } from "../../src/server/media";
import {
  GENERIC_LIBRARY_IDS,
  chooseLibraryAsset,
  hashText,
  pickLibraryAsset,
  scoreLibraryAsset,
  stemRu,
  tokenizeRu,
  tokensMatch,
  type LibraryAsset,
  type LibraryNews,
} from "../../src/server/images/library";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.OWNER_URL;

const catalog: LibraryAsset[] = [
  {
    id: "g0",
    title: "Компьютер ЭЛТ",
    tags: "Компьютер ЭЛТ Компьютеры",
    category: "Компьютеры",
  },
  {
    id: "g12",
    title: "Ноутбук",
    tags: "Ноутбук Техника и авто",
    category: "Техника и авто",
  },
  {
    id: "g16",
    title: "Кот в очках",
    tags: "Кот в очках Животные",
    category: "Животные",
  },
  {
    id: "g17",
    title: "Котёнок",
    tags: "Котёнок Животные",
    category: "Животные",
  },
  { id: "g24", title: "Пицца", tags: "Пицца Еда", category: "Еда" },
  { id: "g30", title: "Чай", tags: "Чай Еда", category: "Еда" },
  { id: "g32", title: "Учебники", tags: "Учебники Учёба", category: "Учёба" },
  { id: "g35", title: "Тетрадь", tags: "Тетрадь Учёба", category: "Учёба" },
  { id: "g39", title: "Рюкзак", tags: "Рюкзак Учёба", category: "Учёба" },
  {
    id: "g42",
    title: "Чайник",
    tags: "Чайник Общежитие",
    category: "Общежитие",
  },
  { id: "g62", title: "Ключ", tags: "Ключ Быт", category: "Быт" },
];

const news = (over: Partial<LibraryNews> = {}): LibraryNews => ({
  title: "",
  description: "",
  tags: "",
  ...over,
});

describe("stemRu / tokensMatch", () => {
  it("снимает простые русские окончания и ё", () => {
    expect(stemRu("Компьютеры")).toBe(stemRu("компьютер"));
    expect(stemRu("котёнок")).toBe(stemRu("котенок"));
    expect(tokenizeRu("Сессия и учебники!")).toEqual(["сессия", "учебники"]);
  });
  it("матчит префикс основы, но не чай и чайник", () => {
    expect(tokensMatch("компьютеры", "компьютер")).toBe(true);
    expect(tokensMatch("пиццу", "пицца")).toBe(true);
    expect(tokensMatch("чай", "чайник")).toBe(false);
    expect(tokensMatch("кот", "котёнок")).toBe(false);
  });
});

describe("scoreLibraryAsset", () => {
  it("пицца ближе к g24, чем к монитору", () => {
    const n = news({
      title: "Пицца в столовой",
      description: "Скидка на пиццу",
    });
    expect(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g24")!,
      ),
    ).toBeGreaterThan(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g0")!,
      ),
    );
  });
  it("сессия поднимает учебники по карте синонимов", () => {
    const n = news({
      title: "Сессия близко",
      description: "Готовимся к экзамену",
    });
    expect(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g32")!,
      ),
    ).toBeGreaterThan(0);
    expect(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g24")!,
      ),
    ).toBe(0);
  });
  it("чай не цепляет чайник", () => {
    const n = news({ title: "Берите чай" });
    expect(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g30")!,
      ),
    ).toBeGreaterThan(
      scoreLibraryAsset(
        n,
        catalog.find((a) => a.id === "g42")!,
      ),
    );
  });
});

describe("chooseLibraryAsset", () => {
  it("выбирает подходящий g* по тексту", () => {
    expect(chooseLibraryAsset(catalog, news({ title: "Продам пиццу" }))).toBe(
      "g24",
    );
    expect(
      ["g16", "g17"].includes(
        chooseLibraryAsset(
          catalog,
          news({ title: "Котёнок ищет дом", description: "Рыжий кот" }),
        )!,
      ),
    ).toBe(true);
  });
  it("при равенстве очков разные тексты не всегда берут одну картинку", () => {
    const tied: LibraryAsset[] = [
      { id: "g16", title: "Кот", tags: "кот", category: "Животные" },
      { id: "g18", title: "Кот", tags: "кот", category: "Животные" },
    ];
    const picks = new Set(
      ["Кот во дворе", "Кот на окне", "Кот у корпуса", "Кот в холле"].map(
        (title) => chooseLibraryAsset(tied, news({ title })),
      ),
    );
    expect(picks.size).toBeGreaterThan(1);
    expect(chooseLibraryAsset(tied, news({ title: "Кот во дворе" }))).toBe(
      chooseLibraryAsset(tied, news({ title: "Кот во дворе" })),
    );
  });
  it("без совпадений берёт запасной кампусный ассет", () => {
    const id = chooseLibraryAsset(
      catalog,
      news({ title: "Объявление деканата", description: "Собрание в пятницу" }),
    );
    expect(GENERIC_LIBRARY_IDS).toContain(id);
  });
  it("пустой каталог даёт null", () => {
    expect(chooseLibraryAsset([], news({ title: "Пицца" }))).toBeNull();
  });
  it("хеш стабилен", () => {
    expect(hashText("пицца")).toBe(hashText("пицца"));
    expect(hashText("пицца")).not.toBe(hashText("кот"));
  });
});

describe("pickLibraryAsset mock db", () => {
  it("читает только библиотечные g* и возвращает id", async () => {
    const calls: string[] = [];
    const db: Queryable = {
      async query(sql) {
        calls.push(sql);
        return {
          rows: [
            ...catalog,
            {
              id: "s0",
              title: "СРОЧНО!",
              tags: "наклейка",
              category: "Наклейки",
            },
            {
              id: "f0",
              title: "Космос",
              tags: "космос",
              category: "ФВТ",
            },
          ],
          rowCount: catalog.length + 2,
        };
      },
    };
    await expect(
      pickLibraryAsset(db, news({ title: "Пицца на этаже" })),
    ).resolves.toBe("g24");
    expect(calls[0]).toMatch(/owner is null/);
    expect(calls[0]).toMatch(/sticker = false/);
    expect(calls[0]).toMatch(/\^g\[0-9\]\+\$/);
  });
});

describe.skipIf(!url)("pickLibraryAsset + postgres", () => {
  const c = new Client({ connectionString: url });
  beforeAll(async () => {
    await c.connect();
  });
  afterAll(async () => {
    await c.end();
  });
  it("подбирает g* из seed и не берёт наклейки", async () => {
    const pizza = await pickLibraryAsset(c, {
      title: "Пицца в холле",
      description: "Раздаём пиццу после пар",
      tags: "еда",
    });
    expect(pizza).toBe("g24");
    const tea = await pickLibraryAsset(c, {
      title: "Чай перед парой",
      description: "",
      tags: "",
    });
    expect(tea).toBe("g30");
    const fallback = await pickLibraryAsset(c, {
      title: "Собрание деканата",
      description: "Явка обязательна",
      tags: "фвт",
    });
    expect(fallback).toMatch(/^g\d+$/);
    expect(GENERIC_LIBRARY_IDS).toContain(fallback);
    const again = await pickLibraryAsset(c, {
      title: "Пицца в холле",
      description: "Раздаём пиццу после пар",
      tags: "еда",
    });
    expect(again).toBe(pizza);
    const stickers = await c.query(
      "select 1 from assets where id=$1 and sticker",
      [pizza],
    );
    expect(stickers.rowCount).toBe(0);
  });
});
