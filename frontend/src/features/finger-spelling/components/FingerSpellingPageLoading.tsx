"use client";

import { createTrackLoaders } from "@/features/shared/TrackPageSkeleton";

const { TrackLoadingSkeleton, TrackLoadingPage } = createTrackLoaders({
  ariaLabel: "A11Y.LOADING_FINGER_SPELLING",
  unitCount: 3,
  lessonRowSecondWidth: 68,
});

export const FingerSpellingTrackSkeleton = TrackLoadingSkeleton;
export default TrackLoadingPage;
