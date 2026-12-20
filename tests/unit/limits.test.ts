import { describe, it, expect } from "vitest";
import { postLimit } from "../../src/server/limits";

describe("Лимит объявлений", () => {
  it("для нового автора берёт меньший из max_posts и new_limit", () => {
    expect(postLimit(false, true, 50, 5)).toBe(5);
    expect(postLimit(false, true, 3, 5)).toBe(3);
  });
  it("после первых суток действует max_posts", () => {
    expect(postLimit(false, false, 50, 5)).toBe(50);
  });
  it("unlimited_posts снимает max_posts и new_limit", () => {
    expect(postLimit(true, true, 50, 5)).toBe(Number.POSITIVE_INFINITY);
    expect(postLimit(true, false, 1, 1)).toBe(Number.POSITIVE_INFINITY);
  });
});
