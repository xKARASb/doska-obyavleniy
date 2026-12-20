export type SourceKind = "vk" | "tg";

export type SafeSource = {
  href: string;
  kind: SourceKind;
  label: "VK" | "Telegram";
};

const labels = { vk: "VK", tg: "Telegram" } as const;

function hostKind(hostname: string): SourceKind | null {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "vk.com" || host.endsWith(".vk.com")) return "vk";
  if (host === "t.me" || host.endsWith(".t.me")) return "tg";
  return null;
}

/** Allow only http(s) URLs whose host is vk.com or t.me (including subdomains). */
export function safeSourceUrl(value: unknown): SafeSource | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!parsed.hostname) return null;
  const kind = hostKind(parsed.hostname);
  if (!kind) return null;
  return { href: parsed.href, kind, label: labels[kind] };
}
