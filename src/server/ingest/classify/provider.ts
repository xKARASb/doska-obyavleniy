import { z } from "zod";
import { templates, type Theme } from "../../../model";
import { createOpenAiClassifyProvider } from "./providers/openai";

export type ClassifyInput = {
  title: string;
  description: string;
  photoCount: number;
};
export type ClassifyResult = {
  template: Theme;
  title: string;
  accent?: string;
  price?: string;
  lines?: string[];
};
export interface ClassifyProvider {
  name: string;
  classify(input: ClassifyInput): Promise<ClassifyResult | null>;
}
export type ClassifyProviderConfig = {
  provider?: string;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
};
export type ClassifyProviderFactory = (
  config: ClassifyProviderConfig,
) => ClassifyProvider;
export const DEFAULT_CLASSIFY_PROVIDER = "none";
export class ClassifyProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClassifyProviderError";
  }
}

const keys = Object.keys(templates) as [Theme, ...Theme[]];
const phoneLike = /(?:\+?\d[\s\-()]*){10,}/;
const lotLine = /^.+ — .+$/;

export const classifyResultSchema = z
  .object({
    template: z.enum(keys),
    title: z.string().trim().min(1).max(100),
    accent: z.string().trim().max(28).optional(),
    price: z
      .string()
      .regex(/^([0-9]{1,10}(\.\d{1,2})?)?$/)
      .optional(),
    lines: z.array(z.string().trim().min(1).max(200)).max(4).optional(),
  })
  .superRefine((v, ctx) => {
    const texts = [v.title, v.accent, ...(v.lines ?? [])];
    if (texts.some((t) => t && phoneLike.test(t)))
      ctx.addIssue({ code: "custom", message: "phone" });
    if (v.template === "pro" && v.lines?.length !== 3)
      ctx.addIssue({ code: "custom", message: "pro" });
    const lots = v.lines ?? [];
    if (
      v.template === "lots" &&
      (lots.length < 2 || lots.some((l) => !lotLine.test(l)))
    )
      ctx.addIssue({ code: "custom", message: "lots" });
  });

export function parseClassifyResult(value: unknown): ClassifyResult | null {
  const parsed = classifyResultSchema.safeParse(value);
  if (!parsed.success) return null;
  const { template, title, accent, price, lines } = parsed.data;
  return {
    template,
    title,
    ...(accent ? { accent } : {}),
    ...(price ? { price } : {}),
    ...(lines?.length ? { lines } : {}),
  };
}

const noneProvider: ClassifyProvider = {
  name: "none",
  async classify() {
    return null;
  },
};
const fakeProvider: ClassifyProvider = {
  name: "fake",
  async classify(input) {
    return parseClassifyResult({
      template: input.photoCount > 0 ? "photo" : "txt",
      title: input.title.trim().slice(0, 100) || "Объявление",
    });
  },
};

export const classifyProviders = new Map<string, ClassifyProviderFactory>([
  ["none", () => noneProvider],
  ["fake", () => fakeProvider],
  ["openai", (config) => createOpenAiClassifyProvider(config)],
]);

export function registerClassifyProvider(
  name: string,
  factory: ClassifyProviderFactory,
): void {
  const key = name.trim();
  if (!key) throw new ClassifyProviderError("Classify provider name is empty");
  classifyProviders.set(key, factory);
}

export function createClassifyProvider(
  config: ClassifyProviderConfig = {},
): ClassifyProvider {
  const name = config.provider?.trim() || DEFAULT_CLASSIFY_PROVIDER;
  if (name !== "none" && name !== "fake" && !config.apiKey?.trim())
    return noneProvider;
  const factory = classifyProviders.get(name);
  if (!factory)
    throw new ClassifyProviderError(`Unknown classify provider: ${name}`);
  return factory({ ...config, provider: name });
}
