import type { TranslationKey } from "@/i18n/translations";

/** Codes the backend may put in `?error=` after a Telegram login. */
const LOGIN_ERROR_KEYS = new Map<string, TranslationKey>([
  ["telegram_failed", "LOGIN.TELEGRAM_FAILED"],
  ["telegram_expired", "LOGIN.TELEGRAM_EXPIRED"],
  ["service_unavailable", "LOGIN.SERVICE_UNAVAILABLE"],
]);

/** Never shows text from the URL itself: anyone can write that. */
export function loginErrorKey(code: string): TranslationKey {
  return LOGIN_ERROR_KEYS.get(code) ?? "LOGIN.LOGIN_FAILED";
}
