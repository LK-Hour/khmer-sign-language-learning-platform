"use client";

import { use } from "react";
import LessonFormPage from "@/features/admin/curriculum/LessonFormPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditFingerSpellingLessonPageProps {
  params: Promise<{ id: string }>;
}

export default function EditFingerSpellingLessonPage({
  params,
}: EditFingerSpellingLessonPageProps) {
  const { id } = use(params);
  const entityId = Number(id);

  if (Number.isNaN(entityId)) {
    return <InvalidIdMessage />;
  }

  return <LessonFormPage track="finger" entityId={entityId} />;
}
