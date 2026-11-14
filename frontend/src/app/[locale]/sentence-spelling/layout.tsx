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
    title: `${t(locale, "NAV.SENTENCE_SPELLING")} | KSL`,
    description: t(locale, "META.SENTENCE_SPELLING_DESC"),
    robots: { index: false, follow: false },
  };
}

export default function SentenceSpellingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <AuthGuard>{children}</AuthGuard>;
}
