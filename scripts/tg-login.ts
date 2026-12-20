/**
 * Интерактивный вход в Telegram (MTProto, пользовательский аккаунт).
 * Печатает StringSession в stdout — сохраните строку как секрет, не коммитьте её.
 *
 *   npm run tg:login
 *
 * api_id и api_hash берутся с https://my.telegram.org/apps.
 * Можно задать TG_API_ID и TG_API_HASH в окружении или ввести их по запросу.
 * Клиент чтения каналов: src/server/ingest/tg/client.ts (connect / getChannelHistory / downloadPhoto / disconnect).
 */
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { TelegramClient, sessions } from "telegram";

const rl = createInterface({ input, output });

async function ask(prompt: string, fallback = ""): Promise<string> {
  const value = (await rl.question(prompt)).trim();
  return value || fallback;
}

try {
  const apiId = Number(await ask("TG_API_ID: ", process.env.TG_API_ID || ""));
  const apiHash = await ask("TG_API_HASH: ", process.env.TG_API_HASH || "");
  if (!apiId || !apiHash) throw Error("Нужны api_id и api_hash");
  const client = new TelegramClient(
    new sessions.StringSession(""),
    apiId,
    apiHash,
    {
      connectionRetries: 5,
    },
  );
  await client.start({
    phoneNumber: async () => ask("Телефон в международном формате: "),
    phoneCode: async () => ask("Код из Telegram: "),
    password: async (hint) =>
      ask(hint ? `Пароль 2FA (${hint}): ` : "Пароль 2FA: "),
    onError: (err) => {
      console.error(err);
    },
  });
  const saved = (client.session as sessions.StringSession).save();
  if (!saved) throw Error("Не удалось сохранить StringSession");
  console.log("\nStringSession (сохраните как секрет):\n");
  console.log(saved);
  await client.disconnect();
} finally {
  rl.close();
}
