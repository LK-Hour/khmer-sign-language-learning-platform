"use client";

import { use } from "react";
import MediaEditPage from "@/features/admin/media/MediaEditPage";
import InvalidIdMessage from "@/features/admin/components/shared/InvalidIdMessage";

interface EditMediaPageProps {
  params: Promise<{ id: string }>;
}

export default function EditMediaPage({ params }: EditMediaPageProps) {
  const { id } = use(params);
  const mediaId = Number(id);

  if (!Number.isInteger(mediaId) || mediaId < 1) {
    return <InvalidIdMessage />;
  }

  return <MediaEditPage mediaId={mediaId} />;
}
