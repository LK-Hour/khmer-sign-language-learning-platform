// Localized form-validation messages shared by the admin forms.

import type { TranslationKey } from "@/i18n/translations";

export type Translate = (key: TranslationKey) => string;

/** "<Field> is required", with the field's own translated label. */
export function requiredMessage(t: Translate, fieldKey: TranslationKey): string {
  return t("VALIDATION.REQUIRED").replace("{field}", t(fieldKey));
}

/** "<Field> must be a positive integer". */
export function positiveIntegerMessage(t: Translate, fieldKey: TranslationKey): string {
  return t("VALIDATION.POSITIVE_INTEGER").replace("{field}", t(fieldKey));
}
