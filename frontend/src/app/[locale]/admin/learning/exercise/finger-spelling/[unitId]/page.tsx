import { notFound } from "next/navigation";

import UnitExercisePage from "@/features/admin/unit-exercise/UnitExercisePage";

type PageProps = {
  params: Promise<{ unitId: string }>;
};

export default async function ExerciseFingerSpellingUnitPage({ params }: PageProps) {
  const { unitId } = await params;
  const id = Number(unitId);
  if (Number.isNaN(id)) notFound();

  return <UnitExercisePage unitId={id} track="finger" />;
}
