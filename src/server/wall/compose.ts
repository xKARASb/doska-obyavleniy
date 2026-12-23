import type { Ad, Theme } from "../../model";

/** Порядок слотов полосы PDF на первой странице главной. */
export const HOME_SLOTS = [
  "print",
  "friend",
  "pro",
  "alert",
  "time",
  "cars",
  "job",
  "paper",
  "delivery",
  "lots",
  "course",
] as const satisfies readonly Theme[];

export const HOME_PAGE_SIZE = 11;

export type HomeWall = {
  page1: Ad[];
  later: Ad[];
};

function take(pool: Ad[], pred: (ad: Ad) => boolean): Ad | undefined {
  const i = pool.findIndex(pred);
  if (i < 0) return;
  return pool.splice(i, 1)[0];
}

/**
 * Собирает главную из опубликованных карточек в порядке «сначала новые».
 * Стр. 1 — до 11 слотов PDF; пустой слот берёт оставшуюся карточку
 * с её собственным шаблоном. `course` остаётся последним, если он есть.
 * Хвост — неиспользованные карточки в исходном порядке.
 */
export function composeHomeWall(posts: readonly Ad[]): HomeWall {
  const pool = posts.slice();
  const target = Math.min(HOME_PAGE_SIZE, pool.length);
  const course = take(pool, (ad) => ad.template === "course");
  const bodyTarget = course ? target - 1 : target;
  const slots: (Ad | undefined)[] = [];
  const bodySlots = course ? HOME_SLOTS.slice(0, -1) : HOME_SLOTS;

  for (const slot of bodySlots) {
    slots.push(take(pool, (ad) => ad.template === slot));
  }

  let filled = slots.filter(Boolean).length;
  for (let i = 0; i < slots.length && filled < bodyTarget; i++) {
    if (slots[i]) continue;
    const leftover = pool.shift();
    if (!leftover) break;
    slots[i] = leftover;
    filled++;
  }

  const page1 = slots.filter((ad): ad is Ad => !!ad);
  if (course) page1.push(course);
  if (!course) {
    while (page1.length < target && pool.length) page1.push(pool.shift()!);
  }

  const used = new Set(page1.map((ad) => ad.id));
  return { page1, later: posts.filter((ad) => !used.has(ad.id)) };
}

/** Стр. 1 — собранная полоса; дальше — хронологический остаток по 11. */
export function homeWallPage(
  posts: readonly Ad[],
  page: number,
): { items: Ad[]; hasMore: boolean } {
  const { page1, later } = composeHomeWall(posts);
  const n = Math.max(1, Math.floor(page) || 1);
  if (n === 1) return { items: page1, hasMore: later.length > 0 };
  const start = (n - 2) * HOME_PAGE_SIZE;
  const items = later.slice(start, start + HOME_PAGE_SIZE);
  return { items, hasMore: later.length > start + HOME_PAGE_SIZE };
}
