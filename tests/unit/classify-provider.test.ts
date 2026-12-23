import { expect, it } from "vitest";
import { loadIngestConfig } from "../../src/server/ingest/config";
import {
  createClassifyProvider,
  parseClassifyResult,
} from "../../src/server/ingest/classify/provider";
import { createOpenAiClassifyProvider } from "../../src/server/ingest/classify/providers/openai";

it("classify none, fake, schema, config, openai", async () => {
  const input = { title: "Новость", description: "Текст", photoCount: 0 };
  expect(await createClassifyProvider().classify(input)).toBeNull();
  expect(createClassifyProvider({ provider: "openai" }).name).toBe("none");
  const fake = createClassifyProvider({ provider: "fake" });
  expect((await fake.classify(input))?.template).toBe("txt");
  const pro = { template: "pro", title: "Плюсы!", lines: ["+a", "-b", "c"] };
  expect(parseClassifyResult(pro)?.template).toBe("pro");
  const lots = { template: "lots", title: "Лоты", lines: ["A — a", "B — b"] };
  expect(parseClassifyResult(lots)?.template).toBe("lots");
  expect(
    parseClassifyResult({ template: "job", title: "+79001112233" }),
  ).toBeNull();
  expect(
    loadIngestConfig({ CLASSIFY_PROVIDER: "fake" }).classify?.provider,
  ).toBe("fake");
  let url = "";
  const openai = createOpenAiClassifyProvider({
    apiKey: "k",
    baseUrl: "https://llm.example/v1/",
    fetch: async (href, init) => {
      url = String(href);
      expect(String(init?.body)).toContain("json_schema");
      const content =
        '{"template":"alert","title":"Пропал!","accent":null,"price":null,"lines":null}';
      return new Response(
        JSON.stringify({ choices: [{ message: { content } }] }),
      );
    },
  });
  expect((await openai.classify(input))?.template).toBe("alert");
  expect(url).toBe("https://llm.example/v1/chat/completions");
});
