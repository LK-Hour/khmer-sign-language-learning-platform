"use client";

import { use } from "react";
import UnitFormPage from "@/features/admin/curriculum/UnitFormPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditWordDetectionUnitPageProps {
  params: Promise<{ id: string }>;
}

export default function EditWordDetectionUnitPage({
  params,
}: EditWordDetectionUnitPageProps) {
  const { id } = use(params);
  const entityId = Number(id);

  if (Number.isNaN(entityId)) {
    return <InvalidIdMessage />;
  }

  return <UnitFormPage track="word_detection" entityId={entityId} />;
}
