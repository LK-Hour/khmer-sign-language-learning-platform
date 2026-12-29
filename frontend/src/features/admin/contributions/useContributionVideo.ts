"use client";

import { useCallback, useRef, useState } from "react";

import { resolveApiAssetUrl } from "@/features/finger-spelling/api/config";

import * as contributionsApi from "../api/contributionsAdminApi";

/** A new link that fails this soon is not an expired one: the file is missing. */
const MIN_LINK_AGE_MS = 30_000;

/**
 * The playable address of a contribution's video.
 *
 * The link in `video_url` expires after 10 minutes, so a page that stays open
 * needs a new one. The first link is kept while it works, because a changed
 * address would restart the video. Use one hook per contribution (`key` by id).
 */
export function useContributionVideo(id: string, initialUrl: string | null) {
  const [url, setUrl] = useState(initialUrl);
  const [failed, setFailed] = useState(false);
  const linkFrom = useRef<number | null>(null);

  const onError = useCallback(async () => {
    const now = Date.now();
    if (linkFrom.current !== null && now - linkFrom.current < MIN_LINK_AGE_MS) {
      setFailed(true);
      return;
    }
    linkFrom.current = now;
    try {
      const fresh = (await contributionsApi.getContribution(id)).video_url;
      if (fresh) setUrl(fresh);
      else setFailed(true);
    } catch {
      setFailed(true);
    }
  }, [id]);

  return { url: url ? (resolveApiAssetUrl(url) ?? url) : null, failed, onError };
}
