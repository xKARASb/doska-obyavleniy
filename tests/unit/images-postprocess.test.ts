import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import sharp from "sharp";
import type { Queryable, SavedAsset } from "../../src/server/media";

async function subjectOnNearWhite({
  canvas = 80,
  subjectW = 28,
  subjectH = 18,
  left = 9,
  top = 11,
  bg = { r: 248, g: 249, b: 250 },
  color = { r: 30, g: 90, b: 180 },
}: {
  canvas?: number;
  subjectW?: number;
  subjectH?: number;
  left?: number;
  top?: number;
  bg?: { r: number; g: number; b: number };
  color?: { r: number; g: number; b: number };
} = {}) {
  const subject = await sharp({
    create: {
      width: subjectW,
      height: subjectH,
      channels: 3,
      background: color,
    },
  })
    .png()
    .toBuffer();
  return sharp({
    create: {
      width: canvas,
      height: canvas,
      channels: 3,
      background: bg,
    },
  })
    .composite([{ input: subject, left, top }])
    .png()
    .toBuffer();
}

async function pixels(buffer: Buffer) {
  const { data, info } = await sharp(buffer)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    return [data[i], data[i + 1], data[i + 2]] as const;
  };
  return { data, info, at };
}

function isWhite(rgb: readonly number[], min = 250) {
  return rgb[0] >= min && rgb[1] >= min && rgb[2] >= min;
}

function mockDb() {
  const calls: { sql: string; params?: unknown[] }[] = [];
  const db: Queryable = {
    async query(sql: string, params?: unknown[]) {
      calls.push({ sql, params });
      if (sql.includes("insert into assets")) {
        const row: SavedAsset = {
          id: String(params?.[0]),
          path: String(params?.[1]),
          title: String(params?.[2]),
          category: String(params?.[3]),
          owner: (params?.[4] as string | null) ?? null,
          source: (params?.[5] as string | null) ?? null,
          license: (params?.[6] as string | null) ?? null,
          sticker: false,
        };
        return { rows: [row], rowCount: 1 };
      }
      throw new Error("unexpected query: " + sql);
    },
  };
  return { db, calls };
}

let mediaDir: string;
let styleImage: typeof import("../../src/server/images/postprocess").styleImage;
let saveStyledImage: typeof import("../../src/server/images/postprocess").saveStyledImage;
let STYLE_CANVAS_SIZE: number;
let GENERATED_ART_CATEGORY: string;

beforeAll(async () => {
  mediaDir = await mkdtemp(join(tmpdir(), "fvt-style-"));
  process.env.MEDIA_DIR = mediaDir;
  ({
    styleImage,
    saveStyledImage,
    STYLE_CANVAS_SIZE,
    GENERATED_ART_CATEGORY,
  } = await import("../../src/server/images/postprocess"));
});

afterAll(async () => {
  await rm(mediaDir, { recursive: true, force: true });
});

describe("styleImage", () => {
  it("вписывает предмет в квадрат как у g* и оставляет белые углы", async () => {
    const catalog = await sharp("public/art/g0.webp").metadata();
    expect(catalog.width).toBe(catalog.height);
    const input = await subjectOnNearWhite();
    const out = await styleImage(input, { tiltDeg: 0 });
    const meta = await sharp(out).metadata();
    expect(meta.format).toBe("png");
    expect(meta.width).toBe(STYLE_CANVAS_SIZE);
    expect(meta.height).toBe(STYLE_CANVAS_SIZE);
    expect(meta.width).toBe(meta.height);
    expect(meta.hasAlpha).toBe(false);
    const { at, info } = await pixels(out);
    const last = info.width - 1;
    expect(isWhite(at(0, 0))).toBe(true);
    expect(isWhite(at(last, 0))).toBe(true);
    expect(isWhite(at(0, last))).toBe(true);
    expect(isWhite(at(last, last))).toBe(true);
    const cx = Math.floor(info.width / 2);
    const cy = Math.floor(info.height / 2);
    expect(isWhite(at(cx, cy), 200)).toBe(false);
  });

  it("обрезает почти белые поля и даёт лёгкий наклон", async () => {
    const input = await subjectOnNearWhite({ canvas: 120, left: 40, top: 46 });
    const straight = await styleImage(input, { tiltDeg: 0 });
    const tilted = await styleImage(input);
    const a = await pixels(straight);
    const b = await pixels(tilted);
    expect(b.info.width).toBe(STYLE_CANVAS_SIZE);
    expect(b.info.height).toBe(STYLE_CANVAS_SIZE);
    const last = b.info.width - 1;
    expect(isWhite(b.at(0, 0))).toBe(true);
    expect(isWhite(b.at(last, last))).toBe(true);
    let diff = 0;
    for (let i = 0; i < a.data.length; i++)
      if (a.data[i] !== b.data[i]) diff++;
    expect(diff).toBeGreaterThan(0);
  });

  it("кладёт прозрачный фон на белый", async () => {
    const input = await sharp({
      create: {
        width: 40,
        height: 40,
        channels: 4,
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      },
    })
      .composite([
        {
          input: await sharp({
            create: {
              width: 12,
              height: 12,
              channels: 4,
              background: { r: 10, g: 160, b: 40, alpha: 1 },
            },
          })
            .png()
            .toBuffer(),
          left: 14,
          top: 14,
        },
      ])
      .png()
      .toBuffer();
    const out = await styleImage(input, { tiltDeg: 0 });
    const { at, info } = await pixels(out);
    expect(info.width).toBe(STYLE_CANVAS_SIZE);
    expect(isWhite(at(0, 0))).toBe(true);
    expect(isWhite(at(info.width - 1, info.height - 1))).toBe(true);
  });
});

describe("saveStyledImage", () => {
  it("стилизует буфер и пишет ассет без владельца", async () => {
    const { db, calls } = mockDb();
    const input = await subjectOnNearWhite();
    const asset = await saveStyledImage(db, input, {
      source: "generated",
      license: "Сгенерировано для ФВТ",
      title: "Лампа",
    });
    expect(asset.owner).toBeNull();
    expect(asset.source).toBe("generated");
    expect(asset.license).toBe("Сгенерировано для ФВТ");
    expect(asset.title).toBe("Лампа");
    expect(asset.category).toBe(GENERATED_ART_CATEGORY);
    expect(asset.path).toBe("/media/" + asset.id);
    expect(calls.some((c) => c.sql.includes("actor()"))).toBe(false);
    expect(calls.find((c) => c.sql.includes("insert into assets"))?.params).toEqual(
      [
        asset.id,
        asset.path,
        "Лампа",
        GENERATED_ART_CATEGORY,
        null,
        "generated",
        "Сгенерировано для ФВТ",
      ],
    );
    for (const size of [600, 1920]) {
      const file = await readFile(join(mediaDir, asset.id + "-" + size + ".webp"));
      const meta = await sharp(file).metadata();
      expect(meta.format).toBe("webp");
      expect(meta.width).toBe(STYLE_CANVAS_SIZE);
      expect(meta.height).toBe(STYLE_CANVAS_SIZE);
    }
  });
});
