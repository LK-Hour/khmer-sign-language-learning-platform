"use client";

import { use } from "react";
import UnitFormPage from "@/features/admin/curriculum/UnitFormPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditFingerSpellingUnitPageProps {
  params: Promise<{ id: string }>;
}

export default function EditFingerSpellingUnitPage({
  params,
}: EditFingerSpellingUnitPageProps) {
  const { id } = use(params);
  const entityId = Number(id);

  if (Number.isNaN(entityId)) {
    return <InvalidIdMessage />;
  }

  return <UnitFormPage track="finger" entityId={entityId} />;
}
