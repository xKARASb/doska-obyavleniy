import { z } from "zod";
export const templates = {
  print: "Чертёж",
  friend: "Для друга",
  pro: "Плюсы и минусы",
  alert: "Радар",
  time: "Куплю",
  cars: "Автообмен",
  job: "Вакансия",
  paper: "Гарантия",
  delivery: "Доставка",
  lots: "Четыре лота",
  course: "Курсы",
  txt: "Блокнот",
  photo: "Фотография",
  dialog: "Диалог",
};
export type Theme = keyof typeof templates;
export const states = {
  draft: "Черновик",
  pending_review: "На проверке",
  published: "Опубликовано",
  rejected: "Нужны правки",
  archived: "В архиве",
  expired: "Истёк срок",
  removed: "Снято",
};
export type State = keyof typeof states;
export const palettes = {
  auto: "По шаблону",
  navy: "Ультрамарин",
  gold: "Лимон",
  ice: "Голубой",
  ink: "Ночной",
  milk: "Бумага",
};
export const sizes = {
  auto: "По шаблону",
  small: "Малое",
  wide: "Широкое",
  tall: "Вертикальное",
  large: "Большое",
};
export const positions = {
  auto: "По шаблону",
  left: "Слева",
  right: "Справа",
  top: "Сверху",
};
export const design = z.strictObject({
  palette: z.enum(Object.keys(palettes) as (keyof typeof palettes)[]),
  size: z.enum(Object.keys(sizes) as (keyof typeof sizes)[]),
  position: z.enum(Object.keys(positions) as (keyof typeof positions)[]),
  accent: z.string().max(28),
});
export const crop = z.strictObject({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  zoom: z.number().min(1).max(4),
});
export const original = { x: 50, y: 50, zoom: 1 };
export const fileName = (s: string) =>
  (s
    .toUpperCase()
    .replace(/[^А-ЯЁA-Z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 35) || "NEW_OFFER") + ".EXE";
export const media = z.object({
  id: z.string().max(64),
  crop,
  sticker: z.boolean(),
});
export const form = z.object({
  id: z.uuid(),
  version: z.number().int().nonnegative(),
  title: z.string().max(100),
  filename: z.string().regex(/^[А-Яа-яЁёa-zA-Z0-9+.!_ ()—-]{0,56}$/),
  description: z.string().max(4000),
  tags: z.string().max(180),
  price: z.string().regex(/^([0-9]{1,10}(\.\d{1,2})?)?$/),
  currency: z.enum(["₽", "₸", "$", "€"]),
  contact: z.string().max(200),
  anonymous: z.boolean(),
  category: z.string().max(50),
  template: z.enum(Object.keys(templates) as (keyof typeof templates)[]),
  design_config: design,
  images: z
    .array(media)
    .max(7)
    .refine(
      (a) =>
        a.filter((i) => i.sticker).length <= 3 &&
        a.filter((i) => !i.sticker).length <= 4,
    ),
});
export type Asset = {
  id: string;
  path: string;
  title: string;
  category: string;
  tags: string;
  sticker: boolean;
  active: boolean;
  position: number;
  source: string;
  license: string;
};
export type Pic = z.infer<typeof media> & { path: string; title: string };
export type Ad = Omit<z.infer<typeof form>, "images"> & {
  images: Pic[];
  name: string;
  status: State;
  reason?: string;
  sold?: boolean;
  published?: string;
  expires?: string;
  likes?: number;
  views?: number;
  mine?: boolean;
  saved?: boolean;
  source_url?: string | null;
  ingest_kind?: "vk" | "tg" | null;
};
export type Category = {
  slug: string;
  name: string;
  parent: string | null;
  position: number;
  active: boolean;
};
export type User = {
  id: string;
  name: string;
  email: string;
  role: "user" | "moderator" | "admin";
  contact: string;
  avatar: string | null;
  anonymous: boolean;
  blocked_until?: string;
};
export const isStaff = (u?: User) =>
  u?.role === "admin" || u?.role === "moderator";
export const blank = (id: string, user?: User, category = "other"): Ad => ({
  id,
  version: 0,
  title: "",
  filename: "",
  category,
  tags: "",
  description: "",
  price: "",
  currency: "₽",
  contact: user?.anonymous ? "" : user?.contact || "",
  anonymous: user?.anonymous || false,
  template: "print",
  images: [],
  name: user?.name || "",
  status: "draft",
  design_config: {
    palette: "auto",
    position: "auto",
    size: "auto",
    accent: "",
  },
});
export function transition(
  state: State,
  action: string,
  review = true,
  staff = false,
): State | undefined {
  if (action === "delete") return "removed";
  if (action === "draft" && state === "draft") return "draft";
  if (action === "publish") return review ? "pending_review" : "published";
  if (action === "renew" && state === "published") return state;
  if (
    ["archive", "sold"].includes(action) &&
    ["published", "pending_review", "expired"].includes(state)
  )
    return "archived";
  if (staff) {
    if (action === "approve" && state === "pending_review") return "published";
    if (action === "reject" && ["pending_review", "published"].includes(state))
      return "rejected";
    if (action === "remove" && state !== "draft") return "removed";
  }
}
export const effective = (s: State, expires?: string) =>
  s === "published" && expires && Date.parse(expires) <= Date.now()
    ? "expired"
    : s;
const weights = {
  print: 302,
  friend: 256,
  pro: 274,
  alert: 142,
  time: 134,
  cars: 258,
  job: 142,
  paper: 152,
  delivery: 206,
  lots: 352,
  course: 344,
  txt: 210,
  photo: 210,
  dialog: 210,
};
export function width(a: Ad) {
  return {
    auto: weights[a.template],
    small: 140,
    tall: 155,
    wide: 310,
    large: 400,
  }[a.design_config.size];
}
export function rows(items: Ad[]) {
  const out: Ad[][] = [];
  let total = 0;
  for (const a of items) {
    const w = width(a);
    if (
      !total ||
      out.at(-1)?.[0].template === "course" ||
      total + w > 570 ||
      total >= 490
    ) {
      out.push([]);
      total = 0;
    }
    out.at(-1)!.push(a);
    total += w;
  }
  return out;
}
