import {
  CLASSIFY_SYSTEM_PROMPT,
  buildClassifyUserPrompt,
  classifyTemplateKeys,
} from "../prompt";
import {
  ClassifyProviderError,
  parseClassifyResult,
  type ClassifyProvider,
  type ClassifyProviderConfig,
} from "../provider";

export const DEFAULT_CLASSIFY_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_CLASSIFY_MODEL = "gpt-4o-mini";
export type ClassifyFetch = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>;
export type OpenAiClassifyProviderOptions = ClassifyProviderConfig & {
  fetch?: ClassifyFetch;
};

const jsonSchema = {
  name: "classify_ad",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      template: { type: "string", enum: classifyTemplateKeys },
      title: { type: "string" },
      accent: { type: ["string", "null"] },
      price: { type: ["string", "null"] },
      lines: { type: ["array", "null"], items: { type: "string" } },
    },
    required: ["template", "title", "accent", "price", "lines"],
  },
};

export function createOpenAiClassifyProvider(
  options: OpenAiClassifyProviderOptions = {},
): ClassifyProvider {
  const apiKey = options.apiKey?.trim();
  if (!apiKey)
    throw new ClassifyProviderError(
      "OpenAI classify provider requires CLASSIFY_API_KEY",
    );
  const model = options.model?.trim() || DEFAULT_CLASSIFY_MODEL;
  const root = (options.baseUrl?.trim() || DEFAULT_CLASSIFY_BASE_URL).replace(
    /\/$/,
    "",
  );
  const fetchFn = options.fetch ?? globalThis.fetch;
  return {
    name: "openai",
    async classify(input) {
      const res = await fetchFn(`${root}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          temperature: 0,
          response_format: { type: "json_schema", json_schema: jsonSchema },
          messages: [
            { role: "system", content: CLASSIFY_SYSTEM_PROMPT },
            { role: "user", content: buildClassifyUserPrompt(input) },
          ],
        }),
      });
      const raw = await res.text();
      let json: unknown;
      try {
        json = raw.trim() ? JSON.parse(raw) : undefined;
      } catch {
        throw new ClassifyProviderError(
          `Classify API returned invalid JSON (HTTP ${res.status})`,
        );
      }
      if (!res.ok)
        throw new ClassifyProviderError(
          `Classify API request failed (HTTP ${res.status})`,
        );
      const content = (
        json as { choices?: { message?: { content?: unknown } }[] }
      )?.choices?.[0]?.message?.content;
      if (typeof content !== "string") return null;
      let value: unknown;
      try {
        value = JSON.parse(
          content.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""),
        );
      } catch {
        return null;
      }
      if (!value || typeof value !== "object") return null;
      const rec = value as Record<string, unknown>;
      for (const k of ["accent", "price", "lines"] as const)
        if (rec[k] === null) delete rec[k];
      return parseClassifyResult(rec);
    },
  };
}
