"use client";

import { createTrackLoaders } from "@/features/shared/TrackPageSkeleton";

const { TrackLoadingSkeleton, TrackLoadingPage } = createTrackLoaders({
  ariaLabel: "A11Y.LOADING_WORD_DETECTION",
  unitCount: 4,
  lessonRowSecondWidth: 140,
});

export const WordDetectionTrackSkeleton = TrackLoadingSkeleton;
export default TrackLoadingPage;
