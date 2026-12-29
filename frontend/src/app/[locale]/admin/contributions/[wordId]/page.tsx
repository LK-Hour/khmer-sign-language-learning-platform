import { notFound } from "next/navigation";

import ContributionCardGrid from "@/features/admin/contributions/ContributionCardGrid";

type PageProps = {
  params: Promise<{ wordId: string }>;
};

export default async function ContributionWordPage({ params }: PageProps) {
  const { wordId } = await params;
  const id = Number(wordId);
  if (Number.isNaN(id)) notFound();

  // The sidebar links each word by the id of the lesson that teaches it.
  return <ContributionCardGrid key={id} lessonId={id} />;
}
