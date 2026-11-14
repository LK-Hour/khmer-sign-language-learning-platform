"use client";

import { use } from "react";
import LessonFormPage from "@/features/admin/curriculum/LessonFormPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditWordDetectionLessonPageProps {
  params: Promise<{ id: string }>;
}

export default function EditWordDetectionLessonPage({
  params,
}: EditWordDetectionLessonPageProps) {
  const { id } = use(params);
  const entityId = Number(id);

  if (Number.isNaN(entityId)) {
    return <InvalidIdMessage />;
  }

  return <LessonFormPage track="word_detection" entityId={entityId} />;
}
