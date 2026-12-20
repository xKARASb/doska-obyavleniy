export type ImagePromptInput = {
  title: string;
  description: string;
  tags: string;
};

export type ImagePromptResult = {
  prompt: string;
  negativePrompt: string;
  subject: string;
};

/** Exact generation template from ds/image-style.md. */
export const IMAGE_PROMPT_TEMPLATE =
  "Photorealistic catalog product photo of {subject}, isolated cutout object, pure white background #FFFFFF, slight tilt about 8 degrees, three-quarter view, even studio lighting, soft volume, no harsh cast shadow, object fully in frame with white margin, square composition, early-2000s classifieds clipart feel, {mood}, no text, no letters, no watermark, no logo";

/** Exact negative prompt from ds/image-style.md. */
export const IMAGE_NEGATIVE_PROMPT =
  "text, letters, words, caption, watermark, logo, signature, UI, screenshot, collage, frame, polaroid, busy background, room, street, landscape, people crowd, extra objects, drop shadow, gradient background, transparency checkerboard, cartoon, anime, pixel art, 3d toy render, lowres, blur, cropped object, dirty cutout halo";

export const FALLBACK_SUBJECT = "a student backpack";

type Mood =
  | "calm campus notice"
  | "urgent"
  | "festive student event"
  | "lost item"
  | "workshop";

type SubjectRule = {
  keys: readonly string[];
  subject: string;
};

type MoodRule = {
  keys: readonly string[];
  mood: Mood;
};

/**
 * Keyword stems → concrete English object nouns.
 * Longer keys win, so «чайник» beats «чай», «ноутбук» beats a generic IT stem.
 * Subjects stay unlabeled objects: no readable text, logos, or people.
 */
const SUBJECT_RULES: readonly SubjectRule[] = [
  { keys: ["гаечн", "гаечный ключ"], subject: "a combination wrench" },
  { keys: ["паяльник", "пайк"], subject: "a soldering iron" },
  { keys: ["отвертк"], subject: "a screwdriver" },
  { keys: ["молоток"], subject: "a hammer" },
  { keys: ["дрель"], subject: "a power drill" },
  { keys: ["плоскогубц"], subject: "a pair of pliers" },
  { keys: ["рулетк"], subject: "a tape measure" },
  { keys: ["материнск"], subject: "a computer motherboard" },
  { keys: ["клавиатур"], subject: "a computer keyboard" },
  { keys: ["ноутбук"], subject: "a laptop computer" },
  { keys: ["компьютер", "элт"], subject: "a CRT computer" },
  { keys: ["наушник"], subject: "a pair of headphones" },
  { keys: ["фотоаппарат"], subject: "a compact camera" },
  { keys: ["принтер"], subject: "a desktop printer" },
  { keys: ["дискета", "флоппи"], subject: "a floppy disk" },
  { keys: ["компакт-диск", "компакт диск"], subject: "a compact disc" },
  { keys: ["флешк", "флеш накопител"], subject: "a USB flash drive" },
  { keys: ["видеокассет", "кассет"], subject: "a VHS cassette" },
  { keys: ["магнитол"], subject: "a boombox" },
  { keys: ["телевизор"], subject: "a CRT television" },
  { keys: ["джойстик", "геймпад"], subject: "a game controller" },
  { keys: ["калькулятор"], subject: "a calculator" },
  { keys: ["циркуль"], subject: "a drawing compass" },
  { keys: ["линейк"], subject: "a wooden ruler" },
  { keys: ["тетрад"], subject: "a closed notebook" },
  { keys: ["учебник"], subject: "a stack of textbooks" },
  { keys: ["рюкзак"], subject: "a student backpack" },
  { keys: ["будильник"], subject: "an alarm clock" },
  { keys: ["чайник"], subject: "an electric kettle" },
  { keys: ["настольн лампа", "лампа"], subject: "a red desk lamp" },
  { keys: ["гитар"], subject: "an acoustic guitar" },
  { keys: ["гантел"], subject: "a dumbbell" },
  { keys: ["шахмат"], subject: "a chess set" },
  { keys: ["баскетбольн мяч", "баскетбол"], subject: "a basketball" },
  { keys: ["волейбол"], subject: "a volleyball" },
  { keys: ["футбол"], subject: "a soccer ball" },
  { keys: ["хоккей", "шайб"], subject: "a hockey puck" },
  { keys: ["мяч"], subject: "a soccer ball" },
  { keys: ["пицц"], subject: "a pizza" },
  { keys: ["бургер"], subject: "a burger" },
  { keys: ["лапш"], subject: "a bowl of noodles" },
  { keys: ["сырник"], subject: "a plate of syrniki" },
  { keys: ["кофе"], subject: "a cup of coffee" },
  { keys: ["газировк"], subject: "a glass of soda" },
  { keys: ["велосипед"], subject: "a bicycle" },
  { keys: ["автомобил", "машин"], subject: "a toy-scale sedan" },
  { keys: ["шин"], subject: "a car tire" },
  { keys: ["зонт"], subject: "a closed umbrella" },
  { keys: ["вентилятор"], subject: "a desk fan" },
  { keys: ["кресл"], subject: "an office chair" },
  { keys: ["микрофон"], subject: "a handheld microphone" },
  { keys: ["телефон"], subject: "a mobile phone" },
  { keys: ["мыш"], subject: "a computer mouse" },
  { keys: ["ручк"], subject: "a ballpoint pen" },
  { keys: ["чашк чая", "чай"], subject: "a cup of tea" },
  { keys: ["сок"], subject: "a glass of juice" },
  { keys: ["ключ"], subject: "a metal key" },
  {
    keys: [
      "экзамен",
      "зачет",
      "сесси",
      "контрольн",
      "пересдач",
      "коллоквиум",
      "егэ",
      "огэ",
    ],
    subject: "a closed notebook",
  },
  {
    keys: ["концерт", "фестивал", "музык", "выступлен", "оркестр", "репетиц"],
    subject: "an acoustic guitar",
  },
  {
    keys: [
      "спорт",
      "матч",
      "соревнован",
      "чемпионат",
      "турнир",
      "тренировк",
      "спартакиад",
    ],
    subject: "a soccer ball",
  },
  {
    keys: ["конференц", "семинар", "доклад", "симпозиум", "форум", "пленар"],
    subject: "a handheld microphone",
  },
  {
    keys: ["общежит", "общаг", "заселен", "комендант", "койко-мест"],
    subject: "an electric kettle",
  },
  {
    keys: [
      "столов",
      "буфет",
      "обед",
      "завтрак",
      "ужин",
      "питани",
      "меню столов",
    ],
    subject: "a cup of coffee",
  },
  {
    keys: [
      "программир",
      "хакатон",
      "информатик",
      "алгоритм",
      "айти",
      "python",
      "javascript",
      "олимпиадн програм",
    ],
    subject: "a laptop computer",
  },
  {
    keys: [
      "дедлайн",
      "deadline",
      "крайн срок",
      "срок сдач",
      "последн день",
      "сдать до",
    ],
    subject: "an alarm clock",
  },
  {
    keys: [
      "мастер-класс",
      "мастер класс",
      "воркшоп",
      "практикум",
      "лабораторн",
    ],
    subject: "a soldering iron",
  },
  { keys: ["олимпиад"], subject: "a stack of textbooks" },
];

const MOOD_RULES: readonly MoodRule[] = [
  {
    keys: [
      "потерян",
      "потерял",
      "пропал",
      "пропаж",
      "найден",
      "утерян",
      "розыск",
      "забыт",
      "находк",
    ],
    mood: "lost item",
  },
  {
    keys: [
      "срочно",
      "срочн",
      "внимани",
      "дедлайн",
      "deadline",
      "последн день",
      "сегодня до",
    ],
    mood: "urgent",
  },
  {
    keys: [
      "концерт",
      "праздник",
      "фестивал",
      "вечерин",
      "выпускн",
      "новый год",
      "день факультет",
      "день первокурс",
    ],
    mood: "festive student event",
  },
  {
    keys: [
      "мастер-класс",
      "мастер класс",
      "воркшоп",
      "практикум",
      "лабораторн",
      "хакатон",
    ],
    mood: "workshop",
  },
];

const EXACT_TOKENS: Readonly<Record<string, string>> = {
  it: "a laptop computer",
  ит: "a laptop computer",
  pc: "a CRT computer",
  пк: "a CRT computer",
  код: "a laptop computer",
};

const FORBIDDEN_SUBJECT =
  /\b(text|letter|logo|watermark|caption|people|person|crowd|portrait|face|student girl|student boy)\b/i;

export function buildImagePrompt(input: ImagePromptInput): ImagePromptResult {
  const title = input.title ?? "";
  const description = input.description ?? "";
  const tags = input.tags ?? "";
  const subject = pickSubject(title, tags, description);
  const mood = pickMood(title, tags, description);
  const prompt = IMAGE_PROMPT_TEMPLATE.replace("{subject}", subject).replace(
    "{mood}",
    mood,
  );
  return {
    prompt,
    negativePrompt: IMAGE_NEGATIVE_PROMPT,
    subject,
  };
}

function pickSubject(title: string, tags: string, description: string): string {
  for (const field of [title, tags, description]) {
    const hit = matchSubject(normalize(field));
    if (hit) return sanitizeSubject(hit);
  }
  return FALLBACK_SUBJECT;
}

function pickMood(title: string, tags: string, description: string): Mood {
  for (const field of [title, tags, description]) {
    const hit = matchMood(normalize(field));
    if (hit) return hit;
  }
  return "calm campus notice";
}

function matchSubject(text: string): string | undefined {
  if (!text) return undefined;
  let bestLen = 0;
  let best: string | undefined;
  for (const token of tokens(text)) {
    const exact = EXACT_TOKENS[token];
    if (exact && token.length > bestLen) {
      bestLen = token.length;
      best = exact;
    }
  }
  for (const rule of SUBJECT_RULES) {
    for (const key of rule.keys) {
      if (key.length > bestLen && matchesKey(text, key)) {
        bestLen = key.length;
        best = rule.subject;
      }
    }
  }
  return best;
}

function matchMood(text: string): Mood | undefined {
  if (!text) return undefined;
  for (const rule of MOOD_RULES) {
    for (const key of rule.keys) {
      if (matchesKey(text, key)) return rule.mood;
    }
  }
  return undefined;
}

function matchesKey(text: string, key: string): boolean {
  if (key.includes(" ") || key.includes("-")) {
    return text.includes(key);
  }
  for (const token of tokens(text)) {
    if (token === key || (key.length >= 3 && token.startsWith(key)))
      return true;
  }
  return false;
}

function tokens(text: string): string[] {
  return text.split(/[^a-zа-я0-9]+/).filter(Boolean);
}

function normalize(value: string): string {
  return value.toLowerCase().replaceAll("ё", "е").replace(/\s+/g, " ").trim();
}

function sanitizeSubject(subject: string): string {
  if (FORBIDDEN_SUBJECT.test(subject) || /[а-я]/i.test(subject))
    return FALLBACK_SUBJECT;
  return subject;
}
