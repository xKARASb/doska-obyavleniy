import type { Client } from "pg";
import { templates, original, fileName, type Theme } from "../src/model";
import { writeFileSync } from "node:fs";
const labels =
  "Компьютер ЭЛТ|Клавиатура|Дискета|Память DDR|Телефон|Материнская плата|Компакт-диск|Мышь|Автомобиль|Велосипед|Шина|Свеча зажигания|Ноутбук|Фотоаппарат|Наушники|Принтер|Кот в очках|Котёнок|Кот недоволен|Корги|Мопс|Хомяк|Утка|Голубь|Пицца|Бургер|Лапша|Сырники|Кофе|Газировка|Чай|Сок|Учебники|Диплом|Калькулятор|Тетрадь|Циркуль|Линейка|Ручка|Рюкзак|Будильник|Лампа|Чайник|Флешка|Гитара|Гантель|Мяч|Шахматы|Молоток|Отвёртка|Ключ гаечный|Дрель|Паяльник|Припой|Плоскогубцы|Рулетка|Телевизор|Джойстик|Магнитола|Видеокассета|Кресло|Вентилятор|Ключ|Зонт".split(
    "|",
  );
const categories = [
  "market Барахолка",
  "buy Куплю",
  "sell Продам",
  "swap Обмен",
  "lost Розыск",
  "found Потеряно / найдено",
  "job Вакансии",
  "work Подработка",
  "service Услуги",
  "master Мастер на дом",
  "warranty Гарантия",
  "study Учёба",
  "other Разное",
  "meme Мемы",
  "news Новости",
];
const demos: [
  Theme,
  string,
  string,
  string,
  string,
  string?,
  string?,
  number?,
][] = [
  [
    "print",
    "service",
    "3D-печать на заказ!",
    "Модельки, игрушки, обвесы, чехлы для телефона, любая гарнитура на ваш вкус и цвет, запчасти для машин, сложные элементы. Печатаю по вашим чертежам, помогу с моделью.",
    "683",
    "i  Помощь — 3D_ZAVOD.EXE",
  ],
  [
    "friend",
    "lost",
    "Для друга!",
    "«Помогите найти вторую половину конспекта по физике. Не для себя спрашиваю, а для друга.»",
    "",
    "i  Поиск для друга",
    "2/10",
  ],
  [
    "pro",
    "meme",
    "Продаю помощника, который не успевает записывать клипы в ССС ФВТ.",
    "+ ПЛЮСЫ: работает, мой друг, смешной.\n− МИНУСЫ: иногда просит выходной.",
    "f2",
    "EGOR_SSS v9.99 ULTRA PRO MAX",
    "Да, мне надо!",
  ],
  [
    "alert",
    "lost",
    "Пропал с радаров!",
    "Студент ФВТ (позывной «Радар»), замечен между корпусом и столовой. Обещал вернуться с пирожком.",
    "870",
    "! RADAR_ALERT.GIF",
    "Пародия · обезличено",
  ],
  [
    "time",
    "buy",
    "+1 день недели!",
    "«Куплю свободное время в количестве +1 день в неделю»",
    "f4",
    "+1_DAY.ZIP",
  ],
  [
    "cars",
    "swap",
    "Сделка века!!! Меняемся!",
    "«Обменяю вишнёвую Mitsubishi Colt 2006 г. на Audi A7»",
    "f5",
    "AUTO_OBMEN_2006.HTM",
  ],
  [
    "job",
    "job",
    "Пост главы даром!!!",
    "«Возьму даром пост главы какого-нибудь сектора! Хочу попробовать себя в чём-то новом.»",
    "963",
    "TRON_VACANCY.EXE",
  ],
  [
    "paper",
    "warranty",
    "Гарантия! Обменяю:",
    "«Диплом бакалавра на уверенность, что после универа будет легче. Мне сказали, что это правда. Мне много чего говорили. Диплом, кстати, тоже говорили, что пригодится…»",
    "",
    "GARANTIYA_DIPLOM.TXT",
  ],
  [
    "delivery",
    "sell",
    "Приора + пицца!",
    "«Продам приору, привезу пиццу, не звоните»",
    "f6",
    "! DELIVERY_ERR.EXE",
    "Не звоните!",
  ],
  [
    "lots",
    "market",
    "IT-Барахолка · четыре лота",
    "Квартира до 25К — Сниму квартиру рядом с ФВТ.\nСтарый ПК — Отдам за шоколадку.\nОператива DDR5 32 ГБ — Куплю две планки.\nМонитор Samsung — Продам за 3000 ₽.",
    "1107",
    "IT_BARAHOLKA_4_LOTS.HTM",
    "4 лота просто жесть!",
  ],
  [
    "course",
    "study",
    "Курсы Пабло!",
    "От Git до аквагрима за один курс!\n— Как сверстать расписание\n— Как сдать сложный проект\n— Почему в пятницу нельзя деплоить\nУспейте записаться! Места ограничены, знания бесценны.",
    "1210 f7",
    ":D Авторские курсы Пабло — PABLO_2006.EXE",
    "И это далеко не всё!",
  ],
  [
    "photo",
    "sell",
    "Рабочая легенда",
    "Тянет сапёра и две вкладки. Самовывоз из общаги.",
    "g0 g1 g7",
    undefined,
    undefined,
    950,
  ],
  [
    "txt",
    "study",
    "Матаныч • вопросы",
    "Собираю группу перед пересдачей. В четверг в читальном зале с двух. Берите тетради и чай.",
    "g35",
  ],
  [
    "dialog",
    "found",
    "Флешка ваша?",
    "Нашли синюю флешку под третьей партой. Назовите объём.",
    "g43",
  ],
  [
    "cars",
    "swap",
    "Велик на гитару",
    "У колеса восьмёрка, зато звонок как новый.",
    "g9 g44",
  ],
  [
    "job",
    "work",
    "Нужен фотограф",
    "Снять капустник в пятницу, с 18 до 20.",
    "g13",
    undefined,
    undefined,
    3500,
  ],
  ["time", "buy", "Куплю RAM", "Две одинаковые планки для лаборатории.", "g3"],
  [
    "print",
    "master",
    "Паяю всё!",
    "Контакты, гнёзда, провода. Сломанные отношения пока не беру.",
    "g52",
  ],
  [
    "friend",
    "meme",
    "Делюсь завтраком",
    "Стратегический запас до стипендии.",
    "g26",
    undefined,
    "1+1",
  ],
  [
    "delivery",
    "other",
    "Турнир в общаге",
    "Воскресенье, холл второго этажа. Шахматы с собой.",
    "g47",
  ],
  [
    "paper",
    "study",
    "Справочник",
    "Отдам первому курсу таблицы интегралов.",
    "g32",
  ],
  [
    "photo",
    "sell",
    "Чайник почти новый",
    "Не свистит, отключается сам.",
    "g42",
    undefined,
    undefined,
    400,
  ],
  [
    "alert",
    "lost",
    "Потерял ключ",
    "Где-то на лестнице у столовой. На кольце ещё брелок.",
    "g62",
  ],
  [
    "dialog",
    "service",
    "Настрою принтер",
    "Да, даже тот, что жуёт отчёты перед защитой.",
    "g15",
  ],
  [
    "txt",
    "job",
    "Клуб робототехники",
    "Приходите во вторник после пар. Есть свободное место в команде прошивки.",
    "",
  ],
  [
    "pro",
    "sell",
    "Наушники для пар",
    "+ Отличная шумоизоляция\n− Можно не услышать свою фамилию",
    "g14",
    undefined,
    undefined,
    1500,
  ],
  [
    "print",
    "other",
    "Вечер кино",
    "Смотрим старые кассеты в субботу. Предлагайте фильмы.",
    "g59",
  ],
  ["time", "buy", "Ищу калькулятор", "Нужен инженерный на одну пару.", "g34"],
  [
    "job",
    "work",
    "Помощь с переездом",
    "Перенести пять коробок на соседний этаж.",
    "g60",
  ],
  [
    "photo",
    "found",
    "Чей рюкзак?",
    "Жёлтый, с нашивкой. Ждёт на вахте.",
    "g39",
  ],
  [
    "course",
    "study",
    "Уроки гитары",
    "С нуля до выступления на весне за семестр.",
    "g44",
  ],
  [
    "paper",
    "other",
    "Игра в футбол",
    "Встречаемся у стадиона в восемь.",
    "g46",
  ],
  [
    "dialog",
    "meme",
    "Сессия близко",
    "А вы тоже начали готовиться с уборки?",
    "g17",
  ],
  ["txt", "other", "Черновик афиши", "Согласовать время репетиции.", ""],
  ["job", "job", "Ведущий квиза", "Ищем в команду любителя истории.", "g32"],
  ["print", "master", "Ремонт ламп", "Требуется уточнить стоимость.", "g41"],
];
export async function seed(db: Client, withDemo = true) {
  const q = (sql: string, p: unknown[]) => db.query(sql, p);
  for (const [i, row] of categories.entries()) {
    const [slug, ...name] = row.split(" ");
    await q(
      "insert into categories values($1,$2,$3,$4) on conflict do nothing",
      [
        slug,
        name.join(" "),
        i >= 1 && i <= 3
          ? "market"
          : i === 5
            ? "lost"
            : i === 7
              ? "job"
              : i === 9
                ? "service"
                : null,
        i,
      ],
    );
  }
  for (const [id, name] of Object.entries(templates))
    await q(
      "insert into templates(slug,name) values($1,$2) on conflict do nothing",
      [id, name],
    );
  async function asset(
    id: string,
    title: string,
    category: string,
    file: string,
    source: string,
    sticker = false,
  ) {
    await q(
      "insert into assets(id,title,category,path,tags,source,license,sticker) values($1,$2,$3,$4,$5,$6,$7,$8) on conflict do nothing",
      [
        id,
        title,
        category,
        "/art/" + file,
        title + " " + category,
        source,
        source === "Figma"
          ? "Макет ФВТ, права уточнить"
          : source === "ImageGen"
            ? "Сгенерировано для ФВТ"
            : "Авторская графика ФВТ",
        sticker,
      ],
    );
  }
  for (const [i, label] of labels.entries())
    await asset(
      "g" + i,
      label,
      [
        "Компьютеры",
        "Техника и авто",
        "Животные",
        "Еда",
        "Учёба",
        "Общежитие",
        "Инструменты",
        "Быт",
      ][i >> 3],
      "g" + i + ".webp",
      "ImageGen",
    );
  for (const [i, name] of [
    "Космос",
    "Пришелец",
    "Оператор",
    "Смайлик",
    "Время",
    "Автообмен",
    "Приора",
    "Звонок",
    "Кот",
  ].entries())
    await asset("f" + i, name, "ФВТ", "f" + i + ".webp", "Figma");
  for (const [id, title] of Object.entries({
    683: "3D-принтер",
    870: "Радар",
    963: "Трон",
    1107: "Комплектующие",
    1210: "Терминал",
  }))
    await asset(id, title, "ФВТ", id + ".svg", "Figma");
  for (const [
    i,
    label,
  ] of "СРОЧНО!|ХИТ!|ДАРОМ|100%|ТОП|ПРОДАНО|NEW!|WOW!|OK!|SALE|★|⚡|→|!|?|:)|:D|!!!|SOS|КУПЛЮ|+1|ФВТ|2006|FREE|VIP|HOT"
    .split("|")
    .entries()) {
    const p = Array.from({ length: 24 }, (_, j) =>
      [
        80 + (j % 2 ? 56 : 79) * Math.cos((j * Math.PI) / 12),
        50 + (j % 2 ? 35 : 49) * Math.sin((j * Math.PI) / 12),
      ].join(","),
    ).join(" ");
    const [bg, fg] = [
      ["#a00", "yellow"],
      ["yellow", "black"],
      ["navy", "white"],
      ["black", "cyan"],
    ][i % 4];
    writeFileSync(
      "public/art/s" + i + ".svg",
      `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><polygon points="${p}" fill="${bg}" stroke="${fg}" stroke-width="2"/><text x="80" y="52" fill="${fg}" font-family="Arial,sans-serif" font-weight="900" font-size="${Math.min(42, 155 / label.length)}" dominant-baseline="middle" text-anchor="middle" transform="rotate(-8 80 50)">${label}</text></svg>`,
    );
    await asset("s" + i, label, "Наклейки", "s" + i + ".svg", "ФВТ", true);
  }
  if (!withDemo) return;
  for (const [
    i,
    [theme, category, title, body, images, name, accent = "", price],
  ] of demos.entries()) {
    const email = "student" + i + "@example.invalid",
      id = "20060000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
    await q(
      "insert into profiles(name,email,password) values($1,$2,'!') on conflict do nothing",
      [
        [
          "Рома Пиксель",
          "Ваш фанат",
          "Костя Байт",
          "Лиза Сигнал",
          "Ася Среда",
          "Кира Люк",
          "Влад Курсор",
          "Лика Скобка",
          "Бублик",
          "Сэм Блок",
          "Пабло",
        ][i % 11],
        email,
      ],
    );
    const r = await q(
      `insert into announcements(id,author,title,filename,category,description,contact,template,design_config,status,price,currency,anonymous,tags,published,expires)
select $1,id,$3,$4,$5,$6,email,$7,$8,$9,$10,'₽',false,$11,now()-$12::int*interval '1 hour',now()+interval '60 days' from profiles where email=$2 on conflict do nothing`,
      [
        id,
        email,
        title,
        name || fileName(title),
        category,
        body,
        theme,
        {
          palette: i > 11 && i % 3 === 0 ? "milk" : "auto",
          size: "auto",
          position: "auto",
          accent,
        },
        ["draft", "pending_review", "rejected"][i - 33] || "published",
        price,
        category + " ФВТ",
        i,
      ],
    );
    if (r.rowCount && images)
      for (const [pos, img] of images.split(" ").entries())
        await q("insert into images values($1,$2,$3,$4)", [
          id,
          img,
          pos,
          original,
        ]);
  }
  const source = (
    await q(
      `insert into sources(kind,external_id,title) values('vk','seed-demo','Демо seed')
       on conflict (kind,external_id) do update set title=excluded.title returning id`,
      [],
    )
  ).rows[0];
  for (const i of demos.keys()) {
    if (
      (["draft", "pending_review", "rejected"][i - 33] || "published") !==
      "published"
    )
      continue;
    const id = "20060000-0000-4000-8000-" + String(i + 1).padStart(12, "0");
    await q(
      `insert into ingested(source_id,external_post_id,announcement_id)
       select $1,$2,id from announcements where id=$3 on conflict do nothing`,
      [source.id, "seed-" + (i + 1), id],
    );
  }
}
