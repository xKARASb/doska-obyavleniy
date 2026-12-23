import { templates, type Theme } from "../../../model";

export const classifyTemplateKeys = Object.keys(templates) as Theme[];

const hints: Record<Theme, string> = {
  print: "услуга, ремонт, печать, запись, длинный текст с фото",
  friend: "для друга, помогите найти, не для себя; без фото — короткий accent",
  pro: "плюсы и минусы; lines ровно 3 строки: плюс / минус / хвост",
  alert: "пропал, внимание, отмена, перенос, ЧС, эвакуация",
  time: "куплю, ищу, нужен",
  cars: "обмен, меняю, авто, машина",
  job: "вакансия, требуется, ищем, набор, стажировка",
  paper: "гарантия, справка, объявление-лист; фото не обязательно",
  delivery: "доставка, привезу, курьер",
  lots: "несколько лотов; lines 2–4 строки «имя — текст»",
  course: "курс, лекция, мастер-класс, набор на обучение; accent — призыв",
  txt: "запасной текст, если богатый шаблон не подходит",
  photo: "запасной шаблон: главное фото, текста мало",
  dialog: "не выбирать",
};

export const CLASSIFY_SYSTEM_PROMPT = `Ты редактор доски объявлений начала 2000-х. По заголовку, тексту и числу фото выбери шаблон и вытащи поля.

Шаблоны:
${classifyTemplateKeys.map((k) => `- ${k} (${templates[k]}): ${hints[k]}`).join("\n")}

Правила: title — короткий ударный заголовок до 100 символов; accent ≤28; price — только цифры; lines для pro ровно 3, для lots 2–4 «имя — текст». В полях нет телефонов и ФИО. Не выдумывай факты. Иначе txt или photo.
Ответ — JSON: template, title и при необходимости accent, price, lines.`;

export function buildClassifyUserPrompt(input: {
  title: string;
  description: string;
  photoCount: number;
}): string {
  return `Заголовок: ${input.title}\nФото: ${input.photoCount}\nТекст:\n${input.description}`;
}
