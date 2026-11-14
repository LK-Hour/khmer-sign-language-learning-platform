import { useLocaleStore } from "@/store/locale.store";

import { t, type TranslationKey } from "./translations";

/**
 * Translates using the locale that is active right now, without a React hook.
 * For error messages raised inside callbacks, hooks and event handlers, where adding
 * the translate function to dependency lists would re-run effects (e.g. reconnect sockets).
 */
export function tNow(key: TranslationKey): string {
  return t(useLocaleStore.getState().locale, key);
}
