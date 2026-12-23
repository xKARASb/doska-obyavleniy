import { describe, expect, it } from "vitest";
import { blank, rows, type Ad, type Theme } from "../../src/model";
import {
  HOME_PAGE_SIZE,
  HOME_SLOTS,
  composeHomeWall,
  homeWallPage,
} from "../../src/server/wall/compose";

const ad = (n: number, template: Theme): Ad => ({
  ...blank(`20060000-0000-4000-8000-${String(n).padStart(12, "0")}`),
  template,
  status: "published",
  title: `${template}-${n}`,
});

const ids = (items: Ad[]) => items.map((a) => a.title);
const layout = (items: Ad[]) => rows(items).map((g) => g.length);

describe("composeHomeWall", () => {
  it("ставит 11 шаблонов в порядке слотов и даёт ряды 2/3/3/2/1", () => {
    const posts = [...HOME_SLOTS]
      .reverse()
      .map((template, i) => ad(i + 1, template));
    const { page1, later } = composeHomeWall(posts);
    expect(page1.map((a) => a.template)).toEqual([...HOME_SLOTS]);
    expect(layout(page1)).toEqual([2, 3, 3, 2, 1]);
    expect(later).toEqual([]);
    expect(posts.map((a) => a.template)).toEqual([...HOME_SLOTS].reverse());
  });

  it("для слота берёт самую новую карточку этого шаблона", () => {
    const posts = [
      ad(1, "print"),
      ad(2, "print"),
      ad(3, "friend"),
      ad(4, "course"),
    ];
    const { page1, later } = composeHomeWall(posts);
    expect(ids(page1)).toEqual(["print-1", "friend-3", "print-2", "course-4"]);
    expect(later).toEqual([]);
  });

  it("пустой слот заполняет оставшейся карточкой без смены шаблона", () => {
    const posts = [ad(1, "txt"), ad(2, "print"), ad(3, "course")];
    const { page1 } = composeHomeWall(posts);
    expect(page1.map((a) => a.template)).toEqual(["print", "txt", "course"]);
    expect(page1[1].template).toBe("txt");
  });

  it("держит course последним, даже если он самый новый", () => {
    const posts = [ad(1, "course"), ad(2, "print"), ad(3, "txt")];
    const { page1 } = composeHomeWall(posts);
    expect(page1.at(-1)?.template).toBe("course");
    expect(ids(page1)).toEqual(["print-2", "txt-3", "course-1"]);
  });

  it("короткая стена: показывает что есть, без пустых окон", () => {
    expect(composeHomeWall([])).toEqual({ page1: [], later: [] });
    const one = composeHomeWall([ad(1, "job")]);
    expect(ids(one.page1)).toEqual(["job-1"]);
    expect(layout(one.page1)).toEqual([1]);
    const few = [ad(1, "alert"), ad(2, "paper"), ad(3, "photo")];
    const { page1, later } = composeHomeWall(few);
    expect(page1).toHaveLength(3);
    expect(later).toEqual([]);
    expect(rows(page1).flat()).toEqual(page1);
  });

  it("одиннадцать txt дают плотную ленту без выдуманных карточек", () => {
    const posts = Array.from({ length: 11 }, (_, i) => ad(i + 1, "txt"));
    const { page1 } = composeHomeWall(posts);
    expect(ids(page1)).toEqual(posts.map((a) => a.title));
    expect(page1).toHaveLength(11);
    expect(rows(page1).flat()).toEqual(page1);
  });

  it("хвост после полосы идёт в исходном порядке «сначала новые»", () => {
    const strip = HOME_SLOTS.map((template, i) => ad(i + 1, template));
    const extra = [ad(20, "txt"), ad(21, "photo"), ad(22, "print")];
    const posts = [extra[0], ...strip, extra[1], extra[2]];
    const { page1, later } = composeHomeWall(posts);
    expect(page1.map((a) => a.template)).toEqual([...HOME_SLOTS]);
    expect(layout(page1)).toEqual([2, 3, 3, 2, 1]);
    expect(ids(later)).toEqual(["txt-20", "photo-21", "print-22"]);
  });
});

describe("homeWallPage", () => {
  it("стр. 1 — полоса, дальше хронологический остаток", () => {
    const strip = HOME_SLOTS.map((template, i) => ad(i + 1, template));
    const rest = Array.from({ length: 13 }, (_, i) => ad(30 + i, "txt"));
    const posts = [...strip, ...rest];
    const first = homeWallPage(posts, 1);
    expect(first.items.map((a) => a.template)).toEqual([...HOME_SLOTS]);
    expect(first.hasMore).toBe(true);
    const second = homeWallPage(posts, 2);
    expect(ids(second.items)).toEqual(
      rest.slice(0, HOME_PAGE_SIZE).map((a) => a.title),
    );
    expect(second.hasMore).toBe(true);
    const third = homeWallPage(posts, 3);
    expect(ids(third.items)).toEqual(
      rest.slice(HOME_PAGE_SIZE).map((a) => a.title),
    );
    expect(third.hasMore).toBe(false);
  });

  it("при ≤11 карточках второй страницы нет", () => {
    const posts = [ad(1, "print"), ad(2, "course")];
    expect(homeWallPage(posts, 1).hasMore).toBe(false);
    expect(homeWallPage(posts, 2).items).toEqual([]);
  });
});
