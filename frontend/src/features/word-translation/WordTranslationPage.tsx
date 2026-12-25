"use client";

import { Stack } from "@mui/material";
import { useState } from "react";

import { PageContainer } from "@/components/layout";

import DomainSwitch from "./components/DomainSwitch";
import WordTranslationHeader from "./components/WordTranslationHeader";
import WordTranslationLiveView from "./components/WordTranslationLiveView";
import type { TranslationDomain } from "./domains";

export default function WordTranslationPage() {
  const [domain, setDomain] = useState<TranslationDomain>("education");

  return (
    <PageContainer>
      <Stack spacing={{ xs: 2.5, md: 3 }}>
        <Stack
          direction={{ xs: "column", md: "row" }}
          spacing={2}
          sx={{
            alignItems: { xs: "flex-start", md: "flex-end" },
            justifyContent: "space-between",
          }}
        >
          <WordTranslationHeader />
          <DomainSwitch value={domain} onChange={setDomain} />
        </Stack>
        <WordTranslationLiveView domain={domain} />
      </Stack>
    </PageContainer>
  );
}
