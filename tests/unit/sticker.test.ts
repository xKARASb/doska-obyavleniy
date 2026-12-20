import { describe, expect, it } from "vitest";
import type { Queryable } from "../../src/server/media";
import {
  STICKER_LABELS,
  matchStickerTone,
  pickSticker,
  type StickerNews,
} from "../../src/server/images/sticker";

const news = (title: string, description = ""): StickerNews => ({
  title,
  description,
});

function mockDb(found: string | null) {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("from assets") && found)
        return { rows: [{ id: found }], rowCount: 1 };
      return { rows: [], rowCount: 0 };
    },
  };
  return { db, calls };
}

describe("matchStickerTone", () => {
  it("держит подписи seed s0–s25", () => {
    expect(Object.keys(STICKER_LABELS)).toEqual(
      Array.from({ length: 26 }, (_, i) => "s" + i),
    );
    expect(STICKER_LABELS.s0).toBe("СРОЧНО!");
    expect(STICKER_LABELS.s1).toBe("ХИТ!");
    expect(STICKER_LABELS.s6).toBe("NEW!");
  });
  it("срочно и дедлайн → s0", () => {
    expect(matchStickerTone(news("Срочно! Сдача до пятницы"))).toBe("s0");
    expect(
      matchStickerTone(news("Дедлайн заявок", "Успейте подать работу")),
    ).toBe("s0");
    expect(matchStickerTone(news("Deadline tonight"))).toBe("s0");
    expect(matchStickerTone(news("Крайний срок подачи"))).toBe("s0");
    expect(matchStickerTone(news("Это крайне полезно"))).toBeNull();
  });
  it("концерт и афиша → s1 ХИТ", () => {
    expect(matchStickerTone(news("Концерт в актовом зале"))).toBe("s1");
    expect(matchStickerTone(news("Афиша фестиваля"))).toBe("s1");
    expect(matchStickerTone(news("Хит сезона"))).toBe("s1");
  });
  it("новое и набор → s6 NEW", () => {
    expect(matchStickerTone(news("Новое расписание сессии"))).toBe("s6");
    expect(matchStickerTone(news("Открыт набор в клуб"))).toBe("s6");
    expect(matchStickerTone(news("NEW lab hours"))).toBe("s6");
  });
  it("авария → s18 SOS, молния → s11", () => {
    expect(matchStickerTone(news("Пожарная тревога, эвакуация"))).toBe("s18");
    expect(matchStickerTone(news("SOS: нет воды в общежитии"))).toBe("s18");
    expect(matchStickerTone(news("Экстренное отключение света"))).toBe("s11");
  });
  it("топ, hot, wow, внимание", () => {
    expect(matchStickerTone(news("Победители олимпиады"))).toBe("s4");
    expect(matchStickerTone(news("Горячие новости деканата"))).toBe("s25");
    expect(matchStickerTone(news("Вау, какой результат"))).toBe("s7");
    expect(matchStickerTone(news("Внимание студентам"))).toBe("s17");
  });
  it("не цепляет чужие слова и нейтральный текст", () => {
    expect(matchStickerTone(news("Хитрость на зачёте"))).toBeNull();
    expect(matchStickerTone(news("Новость кафедры"))).toBeNull();
    expect(
      matchStickerTone(news("Собрание в четверг", "Аудитория 305")),
    ).toBeNull();
    expect(matchStickerTone(news("", ""))).toBeNull();
  });
  it("не ставит наклейки барахолки на новость", () => {
    expect(matchStickerTone(news("Отдам учебники даром"))).toBeNull();
    expect(matchStickerTone(news("SALE на мерч"))).toBeNull();
    expect(matchStickerTone(news("Куплю методичку"))).toBeNull();
  });
  it("срочное важнее афиши, если оба тона в тексте", () => {
    expect(
      matchStickerTone(news("Срочно: концерт перенесён", "Дедлайн билетов")),
    ).toBe("s0");
  });
  it("смотрит и заголовок, и описание", () => {
    expect(matchStickerTone(news("Клуб", "В пятницу концерт"))).toBe("s1");
  });
});

describe("pickSticker", () => {
  it("возвращает id активного ассета", async () => {
    const { db, calls } = mockDb("s0");
    await expect(pickSticker(db, news("Срочно: пересдача"))).resolves.toBe(
      "s0",
    );
    expect(calls).toEqual([
      {
        sql: "select id from assets where id=$1 and sticker and active",
        params: ["s0"],
      },
    ]);
  });
  it("не ходит в базу, если тон не подошёл", async () => {
    const { db, calls } = mockDb("s0");
    await expect(pickSticker(db, news("Собрание кафедры"))).resolves.toBeNull();
    expect(calls).toEqual([]);
  });
  it("null, если наклейки нет или она выключена", async () => {
    const { db, calls } = mockDb(null);
    await expect(pickSticker(db, news("Концерт"))).resolves.toBeNull();
    expect(calls[0]?.params).toEqual(["s1"]);
  });
});
