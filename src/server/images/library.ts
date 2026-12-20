import type { Queryable } from "../media";

export type LibraryNews = {
  title: string;
  description: string;
  tags: string;
};

export type LibraryAsset = {
  id: string;
  title: string;
  tags: string;
  category: string;
};

/** Extra search words for seed g* art: seed tags are only title + category. */
export const G_KEYWORDS: Record<string, string> = {
  g0: "монитор пк компьютер экран дисплей элт",
  g1: "клавиатура клавиши набор печать",
  g2: "дискета floppy носитель",
  g3: "память ram ddr оперативка озу планка",
  g4: "телефон смартфон звонок мобильный",
  g5: "материнская плата материнка",
  g6: "диск cd компакт dvd",
  g7: "мышь мышка курсор",
  g8: "автомобиль машина авто приора водитель",
  g9: "велосипед велик велопрогулка",
  g10: "шина колесо покрышка",
  g11: "свеча зажигание двигатель",
  g12: "ноутбук лэптоп компьютер",
  g13: "фотоаппарат камера фото фотограф съёмка",
  g14: "наушники гарнитура звук",
  g15: "принтер печать распечатка",
  g16: "кот кошка котик животное",
  g17: "котёнок кошка кот животное",
  g18: "кот кошка животное",
  g19: "корги собака пёс щенок",
  g20: "мопс собака пёс",
  g21: "хомяк грызун",
  g22: "утка птица",
  g23: "голубь птица",
  g24: "пицца пиццерия обед",
  g25: "бургер гамбургер фастфуд",
  g26: "лапша доширак обед столовая",
  g27: "сырники завтрак столовая",
  g28: "кофе кофейня",
  g29: "газировка лимонад кола напиток",
  g30: "чай чаепитие",
  g31: "сок напиток",
  g32: "учебник учебники книги сессия экзамен учёба зачёт",
  g33: "диплом защита выпуск бакалавр",
  g34: "калькулятор математика",
  g35: "тетрадь конспект лекция пара",
  g36: "циркуль чертёж геометрия",
  g37: "линейка чертёж",
  g38: "ручка письмо",
  g39: "рюкзак портфель сумка",
  g40: "будильник утро подъём",
  g41: "лампа свет освещение",
  g42: "чайник кипяток",
  g43: "флешка usb накопитель",
  g44: "гитара музыка концерт репетиция",
  g45: "гантель спорт тренировка зал",
  g46: "мяч футбол спорт стадион",
  g47: "шахматы турнир игра",
  g48: "молоток ремонт",
  g49: "отвёртка ремонт",
  g50: "гаечный ключ ремонт",
  g51: "дрель ремонт",
  g52: "паяльник пайка паять",
  g53: "припой пайка",
  g54: "плоскогубцы пассатижи",
  g55: "рулетка измерение",
  g56: "телевизор тв кино",
  g57: "джойстик геймпад игра приставка",
  g58: "магнитола музыка радио",
  g59: "кассета видео кино фильм",
  g60: "кресло мебель",
  g61: "вентилятор жара",
  g62: "ключ потерял находка брелок",
  g63: "зонт дождь",
};

export const GENERIC_LIBRARY_IDS = ["g32", "g35", "g39", "g12", "g0"] as const;

const STOP = new Set(
  "и в во на с со по для не что это как из к ко о об от за же бы а но или то все уже ещё еще при до после также будет есть был была были быть этот эта эти the a of".split(
    " ",
  ),
);

const ENDINGS = [
  "иями",
  "ями",
  "ами",
  "иях",
  "ах",
  "ях",
  "ого",
  "ему",
  "ому",
  "ыми",
  "ими",
  "ией",
  "иям",
  "ием",
  "ов",
  "ев",
  "ей",
  "ой",
  "ий",
  "ый",
  "ая",
  "яя",
  "ое",
  "ее",
  "ые",
  "ие",
  "ам",
  "ям",
  "ом",
  "ем",
  "ую",
  "юю",
  "ых",
  "их",
  "а",
  "я",
  "о",
  "е",
  "ы",
  "и",
  "у",
  "ю",
  "ь",
];

const TITLE_W = 10;
const KEYWORD_W = 7;
const TAG_W = 5;
const CATEGORY_W = 2;

export function newsText(news: LibraryNews) {
  return [news.title, news.description, news.tags].filter(Boolean).join(" ");
}

export function stemRu(word: string) {
  let w = word.toLowerCase().replaceAll("ё", "е");
  for (const end of ENDINGS) {
    if (w.length - end.length >= 3 && w.endsWith(end)) {
      w = w.slice(0, -end.length);
      break;
    }
  }
  return w;
}

export function tokenizeRu(text: string) {
  return text
    .toLowerCase()
    .replaceAll("ё", "е")
    .split(/[^a-zа-я0-9]+/i)
    .filter((t) => t.length >= 2 && !STOP.has(t));
}

export function tokensMatch(a: string, b: string) {
  const sa = stemRu(a);
  const sb = stemRu(b);
  if (sa === sb) return true;
  const [short, long] = sa.length <= sb.length ? [sa, sb] : [sb, sa];
  return (
    short.length >= 4 &&
    long.startsWith(short) &&
    long.length - short.length <= 4
  );
}

function overlap(newsTokens: string[], fieldTokens: string[]) {
  let n = 0;
  for (const nt of newsTokens)
    if (fieldTokens.some((ft) => tokensMatch(nt, ft))) n++;
  return n;
}

export function scoreLibraryAsset(news: LibraryNews, asset: LibraryAsset) {
  const newsTokens = tokenizeRu(newsText(news));
  if (!newsTokens.length) return 0;
  return (
    overlap(newsTokens, tokenizeRu(asset.title)) * TITLE_W +
    overlap(newsTokens, tokenizeRu(G_KEYWORDS[asset.id] || "")) * KEYWORD_W +
    overlap(newsTokens, tokenizeRu(asset.tags)) * TAG_W +
    overlap(newsTokens, tokenizeRu(asset.category)) * CATEGORY_W
  );
}

export function hashText(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function byId(a: LibraryAsset, b: LibraryAsset) {
  return a.id.localeCompare(b.id, undefined, { numeric: true });
}

export function chooseLibraryAsset(
  assets: LibraryAsset[],
  news: LibraryNews,
): string | null {
  if (!assets.length) return null;
  const ranked = assets
    .map((asset) => ({ asset, score: scoreLibraryAsset(news, asset) }))
    .sort((a, b) => b.score - a.score || byId(a.asset, b.asset));
  const best = ranked[0].score;
  const pool =
    best > 0
      ? ranked.filter((r) => r.score === best).map((r) => r.asset)
      : (() => {
          const generic = assets
            .filter((a) =>
              (GENERIC_LIBRARY_IDS as readonly string[]).includes(a.id),
            )
            .sort(byId);
          return generic.length ? generic : [...assets].sort(byId);
        })();
  return pool[hashText(newsText(news)) % pool.length].id;
}

export async function pickLibraryAsset(
  db: Queryable,
  news: LibraryNews,
): Promise<string | null> {
  const rows = (
    await db.query(
      `select id, title, coalesce(tags,'') as tags, category
       from assets
       where owner is null and sticker = false and active = true
         and id ~ '^g[0-9]+$'
       order by id`,
    )
  ).rows as LibraryAsset[];
  return chooseLibraryAsset(rows, news);
}
