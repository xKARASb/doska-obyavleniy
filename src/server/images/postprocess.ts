import sharp from "sharp";
import {
  saveImage,
  type Queryable,
  type SavedAsset,
} from "../media";

/** Square canvas of catalog files public/art/g*.webp. */
export const STYLE_CANVAS_SIZE = 350;
/** White margin as a fraction of the canvas side (~8–12% in the style spec). */
export const STYLE_PADDING_RATIO = 0.1;
/** Default slight tilt, matching stickers and typical g* assets. */
export const STYLE_DEFAULT_TILT_DEG = -8;
/** How far from #FFFFFF a pixel may be and still count as a near-white border. */
export const STYLE_TRIM_THRESHOLD = 20;
/** Library category for generated catalog-style art. */
export const GENERATED_ART_CATEGORY = "Сгенерировано";

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };

export type StyleImageOptions = {
  tiltDeg?: number;
};

export type SaveStyledImageOptions = {
  source: string;
  license: string;
  title: string;
};

export async function styleImage(
  buffer: Buffer,
  { tiltDeg = STYLE_DEFAULT_TILT_DEG }: StyleImageOptions = {},
): Promise<Buffer> {
  const size = STYLE_CANVAS_SIZE;
  const pad = Math.max(1, Math.round(size * STYLE_PADDING_RATIO));
  const inner = size - pad * 2;

  const flattened = await sharp(buffer, {
    limitInputPixels: 24000000,
    failOn: "error",
  })
    .rotate()
    .flatten({ background: WHITE })
    .png()
    .toBuffer();

  let trimmed: Buffer;
  try {
    trimmed = await sharp(flattened)
      .trim({ background: WHITE, threshold: STYLE_TRIM_THRESHOLD })
      .png()
      .toBuffer();
  } catch {
    trimmed = flattened;
  }

  const oriented =
    tiltDeg === 0
      ? trimmed
      : await sharp(trimmed)
          .rotate(tiltDeg, { background: WHITE })
          .flatten({ background: WHITE })
          .png()
          .toBuffer();

  const fitted = await sharp(oriented)
    .resize(inner, inner, { fit: "inside", withoutEnlargement: false })
    .png()
    .toBuffer();
  const { width = inner, height = inner } = await sharp(fitted).metadata();
  const left = Math.round((size - width) / 2);
  const top = Math.round((size - height) / 2);

  return sharp({
    create: {
      width: size,
      height: size,
      channels: 3,
      background: WHITE,
    },
  })
    .composite([{ input: fitted, left, top }])
    .flatten({ background: WHITE })
    .removeAlpha()
    .png()
    .toBuffer();
}

export async function saveStyledImage(
  db: Queryable,
  buffer: Buffer,
  { source, license, title }: SaveStyledImageOptions,
): Promise<SavedAsset> {
  const styled = await styleImage(buffer);
  return saveImage(db, styled, {
    owner: null,
    source,
    license,
    title,
    category: GENERATED_ART_CATEGORY,
  });
}
