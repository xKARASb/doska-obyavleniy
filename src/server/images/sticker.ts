import type { Queryable } from "../media";

/** Seed labels for `s0`…`s25` (`scripts/seed.ts`). */
export const STICKER_LABELS = {
  s0: "СРОЧНО!",
  s1: "ХИТ!",
  s2: "ДАРОМ",
  s3: "100%",
  s4: "ТОП",
  s5: "ПРОДАНО",
  s6: "NEW!",
  s7: "WOW!",
  s8: "OK!",
  s9: "SALE",
  s10: "★",
  s11: "⚡",
  s12: "→",
  s13: "!",
  s14: "?",
  s15: ":)",
  s16: ":D",
  s17: "!!!",
  s18: "SOS",
  s19: "КУПЛЮ",
  s20: "+1",
  s21: "ФВТ",
  s22: "2006",
  s23: "FREE",
  s24: "VIP",
  s25: "HOT",
} as const;

export type StickerId = keyof typeof STICKER_LABELS;

export type StickerNews = {
  title: string;
  description: string;
  /** Poster theme; used for fallbacks when the tone rules miss. */
  template?: string | null;
};

/** Classifieds labels: never hang these on faculty news. */
export const MARKET_STICKERS = ["s2", "s5", "s9", "s19"] as const;

const MARKET = new Set<string>(MARKET_STICKERS);

/**
 * Templates that always wear a sticker. `pro` follows the PDF yellow smiley
 * (`s15` `:)`); alert/time/job fall back to `s17` !!! or `s21` ФВТ.
 */
const TEMPLATE_FALLBACK: Record<string, readonly StickerId[]> = {
  pro: ["s15", "s16"],
  alert: ["s17", "s21"],
  time: ["s21", "s17"],
  job: ["s21", "s17"],
};

type ToneRule = {
  id: StickerId;
  words?: readonly string[];
  stems?: readonly string[];
  marks?: readonly string[];
};

/**
 * First match wins. Marketplace labels (ДАРОМ, SALE, КУПЛЮ…) stay unused:
 * they are for classifieds, not faculty news (`ds/image-style.md`).
 */
const RULES: readonly ToneRule[] = [
  {
    id: "s18",
    words: ["sos"],
    stems: ["эвакуац", "пожар", "наводнен", "чрезвычайн", "угроза жизн"],
  },
  {
    id: "s0",
    stems: [
      "срочн",
      "дедлайн",
      "deadline",
      "крайний срок",
      "крайнего срока",
      "крайним сроком",
      "последний день",
      "последнего дня",
      "успейте",
      "успей",
      "немедленн",
      "до завтра",
      "сегодня до",
    ],
  },
  {
    id: "s11",
    words: ["breaking"],
    stems: ["молни", "экстренн", "внезапн"],
    marks: ["⚡"],
  },
  {
    id: "s1",
    words: ["хит", "must-see", "must see"],
    stems: [
      "концерт",
      "фестивал",
      "вечеринк",
      "капустник",
      "выступлен",
      "афиш",
      "дискотек",
    ],
  },
  {
    id: "s6",
    words: [
      "new",
      "новый",
      "новая",
      "новое",
      "новые",
      "новую",
      "новым",
      "новой",
      "новых",
      "новинка",
    ],
    stems: ["открыт набор", "открытие", "впервые", "стартует", "запуск"],
  },
  {
    id: "s4",
    words: ["топ", "top"],
    stems: ["лучш", "победител", "чемпион", "рейтинг"],
  },
  {
    id: "s25",
    words: ["hot"],
    stems: ["горяч", "только что"],
  },
  {
    id: "s7",
    words: ["wow", "вау"],
    stems: ["невероятн", "сенсац"],
  },
  {
    id: "s17",
    stems: ["внимание", "важно"],
    marks: ["!!!"],
  },
  {
    id: "s3",
    marks: ["100%"],
    stems: ["стопроцент"],
  },
  { id: "s24", words: ["vip"] },
  { id: "s8", stems: ["подтвержд", "согласован"] },
  { id: "s16", stems: ["смешн", "юмор"], words: ["мем"] },
  { id: "s14", stems: ["опрос", "голосован"] },
  { id: "s20", marks: ["+1"] },
];

const fold = (s: string) => s.toLowerCase().replaceAll("ё", "е");

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function hasWord(text: string, word: string) {
  return new RegExp(`(^|[^a-zа-я0-9])${escape(word)}([^a-zа-я0-9]|$)`).test(
    text,
  );
}

function hasStem(text: string, stem: string) {
  return new RegExp(`(^|[^a-zа-я0-9])${escape(stem)}`).test(text);
}

function hits(text: string, rule: ToneRule) {
  return (
    (rule.words?.some((w) => hasWord(text, w)) ?? false) ||
    (rule.stems?.some((s) => hasStem(text, s)) ?? false) ||
    (rule.marks?.some((m) => text.includes(m)) ?? false)
  );
}

/** Pure tone match: sticker id or null when the news has no fitting label. */
export function matchStickerTone(news: StickerNews): StickerId | null {
  const text = fold(`${news.title}\n${news.description}`).trim();
  if (!text) return null;
  for (const rule of RULES) if (hits(text, rule)) return rule.id;
  return null;
}

function newsSafe(id: string | null | undefined): id is StickerId {
  return Boolean(id && id in STICKER_LABELS && !MARKET.has(id));
}

async function activeSticker(
  db: Queryable,
  id: StickerId,
): Promise<string | null> {
  const row = (
    await db.query("select id from assets where id=$1 and sticker and active", [
      id,
    ])
  ).rows[0];
  return row ? String(row.id) : null;
}

/**
 * Rule match, then confirm the seed sticker is still an active library asset.
 * Optional `template` (argument or `news.template`) fills alert/time/job/pro
 * when the tone rules miss. Market stickers never leave this picker.
 */
export async function pickSticker(
  db: Queryable,
  news: StickerNews,
  template?: string | null,
): Promise<string | null> {
  const theme = template ?? news.template;
  const matched = matchStickerTone(news);
  if (newsSafe(matched)) {
    const id = await activeSticker(db, matched);
    if (id) return id;
  }
  for (const fallback of TEMPLATE_FALLBACK[theme ?? ""] ?? []) {
    const id = await activeSticker(db, fallback);
    if (id) return id;
  }
  return null;
}
