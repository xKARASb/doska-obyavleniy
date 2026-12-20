/**
 * MTProto-клиент чтения публичных Telegram-каналов через пользовательский аккаунт (GramJS).
 * Bot API не читает чужие каналы без прав администратора; веб-превью t.me/s не используется.
 *
 * Учётные данные передаются аргументами: apiId и apiHash с https://my.telegram.org/apps,
 * session — строка StringSession. Получить сессию: `npm run tg:login`.
 */
import { TelegramClient, sessions } from "telegram";
import type { Api } from "telegram";

export type TgChannelMessage = {
  id: number;
  date: Date;
  /** Текст поста или подпись к медиа. */
  text: string;
  hasPhoto: boolean;
  /** Идентификатор альбома; сообщения одной группы делят одно значение. */
  groupedId: string | null;
};

export type TgHistoryOptions = {
  minId?: number;
  limit?: number;
};

/** Поля GramJS-сообщения, достаточные для маппинга без сети. */
export type TgMessageSource = {
  id?: number;
  date?: number;
  message?: string;
  photo?: unknown;
  groupedId?: { toString(): string } | string | number | bigint | null;
  className?: string;
};

const rawByMapped = new WeakMap<TgChannelMessage, Api.Message>();

let client: TelegramClient | undefined;

export function mapChannelMessage(
  raw: TgMessageSource,
): TgChannelMessage | null {
  if (typeof raw.id !== "number" || raw.id <= 0) return null;
  if (raw.className === "MessageEmpty" || raw.className === "MessageService")
    return null;
  const grouped =
    raw.groupedId === undefined || raw.groupedId === null
      ? null
      : String(raw.groupedId);
  return {
    id: raw.id,
    date: new Date((raw.date ?? 0) * 1000),
    text: typeof raw.message === "string" ? raw.message : "",
    hasPhoto: Boolean(raw.photo),
    groupedId: grouped && grouped !== "0" ? grouped : null,
  };
}

function requireClient(): TelegramClient {
  if (!client) throw Error("Telegram client is not connected");
  return client;
}

function channelUsername(username: string): string {
  const trimmed = username.trim().replace(/^@/, "");
  const fromUrl = trimmed.match(
    /^(?:https?:\/\/)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]+)\/?$/i,
  );
  return fromUrl ? fromUrl[1] : trimmed;
}

export async function connect(
  apiId: number,
  apiHash: string,
  session: string,
): Promise<void> {
  if (!apiId || !apiHash) throw Error("apiId and apiHash are required");
  if (!session) throw Error("StringSession is required; run npm run tg:login");
  await disconnect();
  const next = new TelegramClient(
    new sessions.StringSession(session),
    apiId,
    apiHash,
    { connectionRetries: 5 },
  );
  await next.connect();
  if (!(await next.checkAuthorization())) {
    await next.disconnect();
    throw Error("Telegram session is not authorized; run npm run tg:login");
  }
  client = next;
}

export async function getChannelHistory(
  username: string,
  { minId, limit }: TgHistoryOptions = {},
): Promise<TgChannelMessage[]> {
  const tg = requireClient();
  const peer = channelUsername(username);
  if (!peer) throw Error("Channel username is required");
  // GramJS по умолчанию отдаёт 1 сообщение, если limit не задан.
  const history = await tg.getMessages(peer, {
    limit: limit ?? 100,
    ...(minId !== undefined ? { minId } : {}),
  });
  const mapped: TgChannelMessage[] = [];
  for (const raw of history) {
    if (!raw) continue;
    const item = mapChannelMessage(raw);
    if (!item) continue;
    rawByMapped.set(item, raw);
    mapped.push(item);
  }
  return mapped;
}

export async function downloadPhoto(
  message: TgChannelMessage,
): Promise<Buffer> {
  const tg = requireClient();
  if (!message.hasPhoto) throw Error("Message has no photo");
  const raw = rawByMapped.get(message);
  if (!raw)
    throw Error("Photo download requires a message from getChannelHistory");
  const data = await tg.downloadMedia(raw, {});
  if (!data) throw Error("Telegram returned an empty photo");
  if (typeof data === "string") throw Error("Unexpected photo download path");
  return Buffer.isBuffer(data) ? data : Buffer.from(data);
}

export async function disconnect(): Promise<void> {
  if (!client) return;
  const current = client;
  client = undefined;
  await current.disconnect();
}
