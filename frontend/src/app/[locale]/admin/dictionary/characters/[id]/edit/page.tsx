"use client";

import { use } from "react";
import LetterWordFormPage from "@/features/admin/dictionary/LetterWordFormPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditCharacterPageProps {
  params: Promise<{ id: string }>;
}

export default function EditCharacterPage({ params }: EditCharacterPageProps) {
  const { id } = use(params);
  const entityId = Number(id);

  if (Number.isNaN(entityId)) {
    return <InvalidIdMessage />;
  }

  return <LetterWordFormPage entityType="letter" entityId={entityId} />;
}
