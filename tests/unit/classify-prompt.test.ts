import { expect, it } from "vitest";
import { templates } from "../../src/model";
import {
  CLASSIFY_SYSTEM_PROMPT,
  classifyTemplateKeys,
} from "../../src/server/ingest/classify/prompt";

it("промпт берёт ключи шаблонов из model", () => {
  expect(classifyTemplateKeys).toEqual(Object.keys(templates));
  for (const key of classifyTemplateKeys)
    expect(CLASSIFY_SYSTEM_PROMPT).toContain(key);
  expect(CLASSIFY_SYSTEM_PROMPT).toContain("pro");
  expect(CLASSIFY_SYSTEM_PROMPT).toMatch(/телефон/i);
});
