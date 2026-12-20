import { describe, it, expect } from "vitest";
import { mapChannelMessage } from "../../src/server/ingest/tg/client";

describe("Маппинг сообщений Telegram", () => {
  it("текстовый пост", () => {
    expect(
      mapChannelMessage({
        id: 42,
        date: 1_700_000_000,
        message: "Открыта запись на практику",
      }),
    ).toEqual({
      id: 42,
      date: new Date(1_700_000_000 * 1000),
      text: "Открыта запись на практику",
      hasPhoto: false,
      groupedId: null,
    });
  });
  it("подпись и фото", () => {
    expect(
      mapChannelMessage({
        id: 7,
        date: 1_710_000_000,
        message: "Схема проезда",
        photo: { id: "photo-1" },
      }),
    ).toMatchObject({
      id: 7,
      text: "Схема проезда",
      hasPhoto: true,
      groupedId: null,
    });
  });
  it("альбом grouped_id", () => {
    const groupedId = { toString: () => "9876543210987654321" };
    expect(
      mapChannelMessage({
        id: 8,
        date: 1_710_000_100,
        message: "",
        photo: { id: "photo-2" },
        groupedId,
      }),
    ).toMatchObject({
      hasPhoto: true,
      groupedId: "9876543210987654321",
    });
    expect(
      mapChannelMessage({
        id: 9,
        date: 1_710_000_100,
        message: "Подпись альбома",
        photo: { id: "photo-3" },
        groupedId: "9876543210987654321",
      })?.groupedId,
    ).toBe("9876543210987654321");
  });
  it("пустое и служебное сообщение", () => {
    expect(mapChannelMessage({ id: 0, date: 1, message: "нет" })).toBeNull();
    expect(
      mapChannelMessage({
        id: 3,
        date: 1,
        className: "MessageService",
        message: "joined",
      }),
    ).toBeNull();
    expect(mapChannelMessage({ className: "MessageEmpty" })).toBeNull();
  });
  it("grouped_id 0 не считается альбомом", () => {
    expect(
      mapChannelMessage({
        id: 11,
        date: 1,
        message: "один кадр",
        photo: {},
        groupedId: 0,
      })?.groupedId,
    ).toBeNull();
  });
});
