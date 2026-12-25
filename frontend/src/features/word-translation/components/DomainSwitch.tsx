"use client";

import { ButtonBase, Stack, Typography, alpha } from "@mui/material";

import { useTranslation } from "@/i18n/useTranslation";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";

import { TRANSLATION_DOMAINS, type TranslationDomain } from "../domains";

type DomainSwitchProps = {
  value: TranslationDomain;
  onChange: (domain: TranslationDomain) => void;
};

/** Button pair choosing which domain model translates the signs. */
export default function DomainSwitch({ value, onChange }: DomainSwitchProps) {
  const { t } = useTranslation();

  return (
    <Stack
      direction="row"
      role="radiogroup"
      aria-label={t("WORD_TRANSLATION.LIVE.DOMAIN_LABEL")}
      sx={{ gap: 1, flexWrap: "wrap" }}
    >
      {TRANSLATION_DOMAINS.map((domain) => {
        const Icon = domain.icon;
        const selected = domain.id === value;
        return (
          <ButtonBase
            key={domain.id}
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(domain.id)}
            focusRipple
            sx={{
              display: "inline-flex",
              alignItems: "center",
              gap: 1,
              px: 2.5,
              minHeight: 44,
              borderRadius: `${KslRadii.button}px`,
              // Same border width on both states so switching never shifts the layout.
              border: `1.5px solid ${selected ? domain.accent : "transparent"}`,
              // A richer tint than accentSoft so the active domain stands out.
              bgcolor: selected ? alpha(domain.accent, 0.16) : KslColors.fill,
              color: selected ? domain.accent : KslColors.textSecondary,
              transition: "background-color 0.15s, color 0.15s, border-color 0.15s",
              "&:hover": selected
                ? { bgcolor: alpha(domain.accent, 0.2) }
                : { bgcolor: domain.accentLighter, color: domain.accent },
              "&.Mui-focusVisible": {
                outline: `2px solid ${domain.accent}`,
                outlineOffset: 2,
              },
            }}
          >
            <Icon sx={{ fontSize: KslFontSizes.lg }} />
            <Typography component="span" sx={{ fontSize: KslFontSizes.sm, fontWeight: 700 }}>
              {t(domain.titleKey)}
            </Typography>
          </ButtonBase>
        );
      })}
    </Stack>
  );
}
