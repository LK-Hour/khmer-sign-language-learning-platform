"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams, usePathname } from "next/navigation";

import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";

// ── Types ────────────────────────────────────────────────────────────────────

type SuccessAction = "created" | "updated" | "published" | "upload" | "approved" | "rejected";

interface UseSuccessNotificationReturn {
  /** Whether the snackbar should be shown */
  open: boolean;
  /** The notification message to display */
  message: string;
  /** Close the snackbar and clear the URL param */
  handleClose: () => void;
}

// ── Message map ──────────────────────────────────────────────────────────────

const SUCCESS_MESSAGE_KEYS: Record<SuccessAction, TranslationKey> = {
  created: "NOTIFY.CREATED",
  updated: "NOTIFY.UPDATED",
  published: "NOTIFY.PUBLISHED",
  upload: "NOTIFY.UPLOAD",
  approved: "NOTIFY.APPROVED",
  rejected: "NOTIFY.REJECTED",
};

// ── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Detects a `?success=<action>` URL search param on mount and provides
 * state to drive a MUI Snackbar. Automatically clears the param from
 * the URL (using replaceState to avoid a navigation) after reading it.
 */
export function useSuccessNotification(): UseSuccessNotificationReturn {
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const successParam = searchParams.get("success") as SuccessAction | null;
    if (successParam && SUCCESS_MESSAGE_KEYS[successParam]) {
      setMessage(t(SUCCESS_MESSAGE_KEYS[successParam]));
      setOpen(true);

      // Remove the ?success param from URL without triggering a navigation
      const params = new URLSearchParams(searchParams.toString());
      params.delete("success");
      const newUrl = params.toString() ? `${pathname}?${params.toString()}` : pathname;
      window.history.replaceState(null, "", newUrl);
    }
  }, [searchParams, pathname, t]);

  const handleClose = useCallback(() => {
    setOpen(false);
  }, []);

  return { open, message, handleClose };
}
