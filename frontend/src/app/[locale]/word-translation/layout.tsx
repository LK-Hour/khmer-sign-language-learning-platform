import type { Metadata } from "next";
import { AuthGuard } from "@/features/auth/components";
import { isValidLocale } from "@/i18n/config";
import { t } from "@/i18n/translations";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale: rawLocale } = await params;
  const locale = isValidLocale(rawLocale) ? rawLocale : "kh";
  return {
    title: `${t(locale, "NAV.WORD_TRANSLATION")} | KSL`,
    description: t(locale, "META.WORD_TRANSLATION_DESC"),
    robots: { index: false, follow: false },
  };
}

export default function WordTranslationLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthGuard>{children}</AuthGuard>;
}
