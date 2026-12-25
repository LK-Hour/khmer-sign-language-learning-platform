import type { SvgIconComponent } from "@mui/icons-material";
import LocalHospitalOutlinedIcon from "@mui/icons-material/LocalHospitalOutlined";
import SchoolOutlinedIcon from "@mui/icons-material/SchoolOutlined";

import type { TranslationKey } from "@/i18n/translations";
import { KslColors } from "@/theme/theme";

export type TranslationDomain = "education" | "healthcare";

export type TranslationDomainConfig = {
  id: TranslationDomain;
  titleKey: TranslationKey;
  icon: SvgIconComponent;
  /** Accent colours (theme tokens) keep the two models visually distinct. */
  accent: string;
  accentSoft: string;
  accentLighter: string;
};

export const TRANSLATION_DOMAINS: TranslationDomainConfig[] = [
  {
    id: "education",
    titleKey: "WORD_TRANSLATION.DOMAIN.EDUCATION",
    icon: SchoolOutlinedIcon,
    accent: KslColors.secondary,
    accentSoft: KslColors.secondaryLight,
    accentLighter: KslColors.secondaryLighter,
  },
  {
    id: "healthcare",
    titleKey: "WORD_TRANSLATION.DOMAIN.HEALTHCARE",
    icon: LocalHospitalOutlinedIcon,
    accent: KslColors.primary,
    accentSoft: KslColors.primaryLight,
    accentLighter: KslColors.primaryLighter,
  },
];

export const getTranslationDomain = (id: TranslationDomain) =>
  TRANSLATION_DOMAINS.find((domain) => domain.id === id)!;
