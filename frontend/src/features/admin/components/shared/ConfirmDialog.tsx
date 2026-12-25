"use client";

import {
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from "@mui/material";
import { useTranslation } from "@/i18n/useTranslation";
import { KslRadii } from "@/theme/theme";

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Color of the confirm button; defaults to "error" for destructive actions. */
  confirmColor?: "error" | "success" | "primary" | "warning";
  loading?: boolean;
}

export default function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel,
  cancelLabel,
  confirmColor = "error",
  loading = false,
}: ConfirmDialogProps) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onClose={loading ? undefined : onClose}
      maxWidth="xs"
      fullWidth
      slotProps={{
        backdrop: {
          sx: {
            // The light-mode tint equals the dark paper color, so in dark mode the dialog
            // would blend into its own backdrop; use a neutral black scrim there instead.
            backgroundColor: (theme) =>
              theme.palette.mode === "dark" ? "rgba(0, 0, 0, 0.6)" : "rgba(28, 37, 46, 0.5)",
          },
        },
        paper: {
          sx: {
            borderRadius: `${KslRadii["2xl"]}px`,
          },
        },
      }}
    >
      <DialogTitle component="h2" sx={{ typography: "h6" }}>
        {title}
      </DialogTitle>

      <DialogContent>
        <Typography variant="body2" color="text.secondary" component="p">
          {message}
        </Typography>
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 3, pt: 1 }}>
        <Button
          variant="text"
          color="inherit"
          onClick={onClose}
          disabled={loading}
        >
          {cancelLabel ?? t("BUTTON.CANCEL")}
        </Button>
        <Button
          variant="contained"
          color={confirmColor}
          onClick={onConfirm}
          disabled={loading}
          startIcon={
            loading ? <CircularProgress size={18} color="inherit" /> : undefined
          }
        >
          {confirmLabel ?? t("BUTTON.CONFIRM")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
