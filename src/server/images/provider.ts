import { createOpenAiImageProvider } from "./providers/openai";

export type ImageGenerateInput = {
  prompt: string;
  negativePrompt?: string;
  size?: string;
};

export interface ImageProvider {
  name: string;
  generate(input: ImageGenerateInput): Promise<Buffer>;
}

export type ImageProviderConfig = {
  provider?: string;
  apiKey?: string;
  model?: string;
};

export type ImageProviderFactory = (
  config: ImageProviderConfig,
) => ImageProvider;

export const DEFAULT_IMAGE_PROVIDER = "none";

export class ImageProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageProviderError";
  }
}

/** 8×8 RGB PNG used by the fake provider in tests. */
export const FAKE_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000080000000808020000004b6d29dc0000000970485973000003e8000003e801b57b526b0000001149444154089963b8a3a18115310c2d09007b7b4b01e54f42950000000049454e44ae426082",
  "hex",
);

function reservedFactory(name: string): ImageProviderFactory {
  return () => {
    throw new ImageProviderError(
      `Image provider '${name}' is reserved and not implemented yet`,
    );
  };
}

const noneProvider: ImageProvider = {
  name: "none",
  async generate() {
    throw new ImageProviderError(
      "Image generation is disabled: IMAGE_PROVIDER=none",
    );
  },
};

const fakeProvider: ImageProvider = {
  name: "fake",
  async generate() {
    return Buffer.from(FAKE_PNG);
  },
};

/** Registry of provider factories. Add a real adapter with one map entry. */
export const imageProviders = new Map<string, ImageProviderFactory>([
  ["none", () => noneProvider],
  ["fake", () => fakeProvider],
  ["openai", (config) => createOpenAiImageProvider(config)],
  ["replicate", reservedFactory("replicate")],
]);

export function registerImageProvider(
  name: string,
  factory: ImageProviderFactory,
): void {
  const key = name.trim();
  if (!key) throw new ImageProviderError("Image provider name is empty");
  imageProviders.set(key, factory);
}

export function createImageProvider(
  config: ImageProviderConfig = {},
): ImageProvider {
  const name = config.provider?.trim() || DEFAULT_IMAGE_PROVIDER;
  const factory = imageProviders.get(name);
  if (!factory) throw new ImageProviderError(`Unknown image provider: ${name}`);
  return factory({ ...config, provider: name });
}
