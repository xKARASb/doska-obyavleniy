/** Поля объявления после нормализации поста любого источника (VK, Telegram). */
export type NormalizedPost = {
  /** Стабильный id поста у источника, для дедупа. */
  externalId: string;
  sourceUrl: string;
  publishedAt: Date;
  /** Не длиннее 100 символов. */
  title: string;
  /** Не длиннее 4000 символов, без разметки источника. */
  description: string;
  /** Не длиннее 180 символов. */
  tags: string;
  filename: string;
  template: "txt" | "photo" | "print";
  category: "news";
  photoUrls: string[];
  /**
   * Идентификаторы сообщений Telegram с фото.
   * Скачивание идёт через downloadPhoto(message), не по URL.
   * Для VK поле не задаётся.
   */
  photoRefs?: number[];
};

export type NormalizeSkipReason = "ads" | "empty";

export type NormalizeSkip = {
  skip: true;
  reason: NormalizeSkipReason;
  externalId: string;
};

export type NormalizeResult = NormalizedPost | NormalizeSkip;

export function isNormalizeSkip(
  result: NormalizeResult,
): result is NormalizeSkip {
  return "skip" in result && result.skip === true;
}
