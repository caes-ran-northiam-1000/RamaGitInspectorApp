import { en, type MessageKey } from "./en";

export type { MessageKey };

const catalogs: Record<string, Record<string, string>> = { en };
let current = "en";

export function setLocale(locale: string): void {
  if (catalogs[locale]) current = locale;
}

export function locale(): string {
  return current;
}

/** Looks up a message. Missing keys fall back to English, then to the key itself, so a gap never shows blank UI. */
export function t(key: MessageKey, vars?: Record<string, string | number>): string {
  const template = catalogs[current]?.[key] ?? (en as Record<string, string>)[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}
