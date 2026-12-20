import { describe, expect, it } from "vitest";
import {
  FALLBACK_SUBJECT,
  IMAGE_NEGATIVE_PROMPT,
  IMAGE_PROMPT_TEMPLATE,
  buildImagePrompt,
} from "../../src/server/images/prompt";

const filled = (subject: string, mood: string) =>
  IMAGE_PROMPT_TEMPLATE.replace("{subject}", subject).replace("{mood}", mood);

const FORBIDDEN_IN_PROMPT =
  /[а-яё]|иванов|петров|фвт|срочно!|vk\.com|t\.me|https?:/i;

describe("buildImagePrompt", () => {
  it("экзамен: закрытая тетрадь и спокойное объявление", () => {
    const result = buildImagePrompt({
      title: "Расписание зимней сессии",
      description:
        "Экзамен по математике у группы ИВТ-21 состоится в ауд. 304. Возьмите зачётку.",
      tags: "учёба, сессия",
    });
    expect(result.subject).toBe("a closed notebook");
    expect(result.prompt).toBe(
      filled("a closed notebook", "calm campus notice"),
    );
    expect(result.negativePrompt).toBe(IMAGE_NEGATIVE_PROMPT);
  });

  it("концерт: гитара и праздничное настроение", () => {
    const result = buildImagePrompt({
      title: "Весенний концерт факультета",
      description:
        "Студенческий хор и группа выступят в актовом зале в пятницу.",
      tags: "культура, концерт",
    });
    expect(result.subject).toBe("an acoustic guitar");
    expect(result.prompt).toBe(
      filled("an acoustic guitar", "festive student event"),
    );
  });

  it("спорт: мяч по теме матча", () => {
    const result = buildImagePrompt({
      title: "Сборная ФВТ вышла в финал",
      description: "Завтра матч по футболу против команды общежития №3.",
      tags: "спорт",
    });
    expect(result.subject).toBe("a soccer ball");
    expect(result.prompt).toBe(filled("a soccer ball", "calm campus notice"));
  });

  it("конференция: микрофон без бейджей и текста", () => {
    const result = buildImagePrompt({
      title: "Открыта регистрация на конференцию",
      description: "Секция докладов по вычислительной технике, пленар в 10:00.",
      tags: "наука",
    });
    expect(result.subject).toBe("a handheld microphone");
  });

  it("общежитие: чайник", () => {
    const result = buildImagePrompt({
      title: "Заселение в общежитие",
      description: "Комендант принимает документы до среды, корпус на Ленина.",
      tags: "быт",
    });
    expect(result.subject).toBe("an electric kettle");
  });

  it("еда: конкретный предмет из столовой", () => {
    const result = buildImagePrompt({
      title: "Новое меню в столовой",
      description: "С понедельника на обед комплекс и кофе навынос.",
      tags: "еда",
    });
    expect(result.subject).toBe("a cup of coffee");
  });

  it("IT: ноутбук по хакатону", () => {
    const result = buildImagePrompt({
      title: "Хакатон по программированию",
      description:
        "Команды пишут код на Python, ноутбуки можно взять в лаборатории.",
      tags: "IT, айти",
    });
    expect(result.subject).toBe("a laptop computer");
    expect(result.prompt).toContain("workshop");
  });

  it("дедлайн: будильник и срочное настроение", () => {
    const result = buildImagePrompt({
      title: "Срочно: дедлайн курсовых",
      description:
        "Последний день сдачи — пятница, 18:00. После срока работы не принимаем.",
      tags: "учёба",
    });
    expect(result.subject).toBe("an alarm clock");
    expect(result.prompt).toBe(filled("an alarm clock", "urgent"));
  });

  it("заголовок важнее описания", () => {
    const result = buildImagePrompt({
      title: "Товарищеский матч по баскетболу",
      description: "После игры будет чай в общежитии и разбор экзамена.",
      tags: "",
    });
    expect(result.subject).toBe("a basketball");
  });

  it("неизвестная тема даёт запасной предмет", () => {
    const result = buildImagePrompt({
      title: "Объявление деканата",
      description:
        "Просьба ознакомиться с графиком консультаций на этой неделе.",
      tags: "новости",
    });
    expect(result.subject).toBe(FALLBACK_SUBJECT);
    expect(result.prompt).toBe(filled(FALLBACK_SUBJECT, "calm campus notice"));
  });

  it("потерянная вещь: зонт и mood lost item", () => {
    const result = buildImagePrompt({
      title: "Найден зонт в аудитории 210",
      description: "Синий зонт, забрать на вахте.",
      tags: "находка",
    });
    expect(result.subject).toBe("a closed umbrella");
    expect(result.prompt).toContain("lost item");
  });

  it("мастер-класс: паяльник и workshop", () => {
    const result = buildImagePrompt({
      title: "Мастер-класс по пайке",
      description: "Практикум в лаборатории электроники, инструменты на месте.",
      tags: " workshop",
    });
    expect(result.subject).toBe("a soldering iron");
    expect(result.prompt).toContain("workshop");
  });

  it("не копирует имена, кириллицу, ссылки и кричащие слова в промпт", () => {
    const news = {
      title: "СРОЧНО! Иванов Пётр потерял пропуск ФВТ",
      description:
        "Петров видел студента у vk.com/fvt и t.me/news. На фото лицо крупным планом.",
      tags: "ФВТ, люди",
    };
    const result = buildImagePrompt(news);
    expect(result.prompt).not.toMatch(FORBIDDEN_IN_PROMPT);
    expect(result.subject).not.toMatch(FORBIDDEN_IN_PROMPT);
    expect(result.prompt).toBe(filled(result.subject, "lost item"));
    expect(result.prompt).toContain(
      "no text, no letters, no watermark, no logo",
    );
    expect(result.negativePrompt).toContain("people crowd");
    expect(result.negativePrompt).toContain("logo");
  });

  it("пустые поля не падают и остаются чистой функцией", () => {
    const input = { title: "", description: "", tags: "" };
    const a = buildImagePrompt(input);
    const b = buildImagePrompt(input);
    expect(a).toEqual(b);
    expect(input).toEqual({ title: "", description: "", tags: "" });
    expect(a.subject).toBe(FALLBACK_SUBJECT);
    expect(a.negativePrompt).toBe(IMAGE_NEGATIVE_PROMPT);
  });

  it("шаблон и negative prompt совпадают со спекой дословно", () => {
    expect(IMAGE_PROMPT_TEMPLATE).toBe(
      "Photorealistic catalog product photo of {subject}, isolated cutout object, pure white background #FFFFFF, slight tilt about 8 degrees, three-quarter view, even studio lighting, soft volume, no harsh cast shadow, object fully in frame with white margin, square composition, early-2000s classifieds clipart feel, {mood}, no text, no letters, no watermark, no logo",
    );
    expect(IMAGE_NEGATIVE_PROMPT).toBe(
      "text, letters, words, caption, watermark, logo, signature, UI, screenshot, collage, frame, polaroid, busy background, room, street, landscape, people crowd, extra objects, drop shadow, gradient background, transparency checkerboard, cartoon, anime, pixel art, 3d toy render, lowres, blur, cropped object, dirty cutout halo",
    );
  });
});
