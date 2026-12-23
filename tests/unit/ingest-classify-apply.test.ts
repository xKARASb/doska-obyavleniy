import { describe, expect, it } from "vitest";
import { fileName } from "../../src/model";
import {
  applyClassifyResult,
  classifyNormalizedPost,
} from "../../src/server/ingest/classify/apply";
import {
  createClassifyProvider,
  type ClassifyProvider,
} from "../../src/server/ingest/classify/provider";
import type { NormalizedPost } from "../../src/server/ingest/types";

const post = (over: Partial<NormalizedPost> = {}): NormalizedPost => ({
  externalId: "1",
  sourceUrl: "https://example.invalid/1",
  publishedAt: new Date("2026-12-01T12:00:00Z"),
  title: "Исходный заголовок",
  description: "Сплошной текст поста без нарезки.",
  tags: "ФВТ",
  filename: "ISHODNYY.EXE",
  template: "print",
  category: "news",
  photoUrls: ["https://example.invalid/p.jpg"],
  ...over,
});

describe("applyClassifyResult", () => {
  it("ставит шаблон, поля и склеивает lines для lots", () => {
    const next = applyClassifyResult(post(), {
      template: "lots",
      title: "Четыре лота",
      accent: "Разбор",
      price: "1500.5",
      lines: ["Стол — дуб", "Стул — бук"],
    });
    expect(next).toMatchObject({
      template: "lots",
      title: "Четыре лота",
      filename: fileName("Четыре лота"),
      accent: "Разбор",
      price: 1500.5,
      description: "Стол — дуб\nСтул — бук",
    });
  });
});

describe("classifyNormalizedPost", () => {
  it("fake переводит print в photo при наличии фото", async () => {
    const next = await classifyNormalizedPost(
      post(),
      createClassifyProvider({ provider: "fake" }),
    );
    expect(next.template).toBe("photo");
  });
  it("при null и ошибке оставляет txt|photo|print и пишет в лог", async () => {
    const logs: string[] = [];
    const log = (message: string) => logs.push(message);
    expect(
      (await classifyNormalizedPost(post({ template: "txt", photoUrls: [] }), createClassifyProvider()))
        .template,
    ).toBe("txt");
    const empty: ClassifyProvider = { name: "fake", async classify() { return null; } };
    expect((await classifyNormalizedPost(post(), empty, log)).template).toBe("print");
    const boom: ClassifyProvider = {
      name: "fake",
      async classify() {
        throw new Error("llm down");
      },
    };
    expect((await classifyNormalizedPost(post(), boom, log)).template).toBe("print");
    expect(logs).toEqual(["classify skipped: 1", "classify failed: 1"]);
  });
});
