"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Alert, Button, Snackbar } from "@mui/material";
import { useTranslation } from "@/i18n/useTranslation";
import {
  flushPendingLogout,
  hasLogoutFailed,
  subscribeToLogout,
} from "@/utils/api/pendingLogout";

/** Warns while a logout has not reached the server, and keeps trying to send it. */
export default function PendingLogoutNotice() {
  const { t } = useTranslation();
  const failed = useSyncExternalStore(subscribeToLogout, hasLogoutFailed, () => false);
  const [isRetrying, setIsRetrying] = useState(false);

  useEffect(() => {
    const flush = () => {
      // Back from Telegram with a brand-new session cookie: do not end that one.
      if (new URLSearchParams(window.location.search).has("exchange_code")) return;
      void flushPendingLogout();
    };
    flush();
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, []);

  const retry = async () => {
    setIsRetrying(true);
    await flushPendingLogout();
    setIsRetrying(false);
  };

  return (
    <Snackbar open={failed} anchorOrigin={{ vertical: "bottom", horizontal: "center" }}>
      <Alert
        severity="warning"
        variant="filled"
        action={
          <Button color="inherit" size="small" onClick={retry} disabled={isRetrying}>
            {t("NAV.LOGOUT_RETRY")}
          </Button>
        }
      >
        {t("NAV.LOGOUT_PENDING")}
      </Alert>
    </Snackbar>
  );
}
