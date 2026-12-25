"use client";

import Close from "@mui/icons-material/Close";
import {
  Avatar,
  Box,
  Divider,
  Drawer,
  IconButton,
  Stack,
  Typography,
} from "@mui/material";

import type { UserResponse } from "../api/userAdminApi";
import StatusChip from "../components/shared/StatusChip";
import { useTranslation } from "@/i18n/useTranslation";
import { KslFontSizes } from "@/theme/theme";

// ── Types ────────────────────────────────────────────────────────────────────

interface UserDetailPanelProps {
  user: UserResponse | null;
  open: boolean;
  onClose: () => void;
  currentAdminId: string | null;
}

// ── Component ────────────────────────────────────────────────────────────────

/** Slide-out drawer showing full user details with theme tokens. */
export default function UserDetailPanel({
  user,
  open,
  onClose,
}: UserDetailPanelProps) {
  const { t } = useTranslation();
  if (!user) return null;

  return (
    <Drawer anchor="right" open={open} onClose={onClose}>
      <Stack
        sx={{
          width: { xs: "100%", sm: 400 },
          p: 3,
          bgcolor: "background.paper",
        }}
        spacing={2}
      >
        {/* Header */}
        <Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
          <Typography variant="h6" sx={{ fontWeight: 700, color: "text.primary" }}>
            {t("USERS_ADMIN.DETAILS")}
          </Typography>
          <IconButton onClick={onClose} size="small">
            <Close fontSize="small" />
          </IconButton>
        </Stack>

        <Divider sx={{ borderStyle: "dashed" }} />

        {/* Avatar + Name */}
        <Stack direction="row" spacing={2} sx={{ alignItems: "center" }}>
          <Avatar
            src={user.avatar_url ?? undefined}
            alt={user.display_name}
            sx={{ width: 56, height: 56 }}
          >
            {user.display_name[0]?.toUpperCase()}
          </Avatar>
          <Stack>
            <Typography sx={{ fontWeight: 700, color: "text.primary" }}>
              {user.display_name}
            </Typography>
            <Typography sx={{ fontSize: KslFontSizes.xs, color: "text.secondary" }}>
              {user.email ?? t("USERS_ADMIN.NO_EMAIL")}
            </Typography>
          </Stack>
        </Stack>

        <Divider sx={{ borderStyle: "dashed" }} />

        {/* Details */}
        <Box>
          <DetailRow label={t("LOGIN.USERNAME_LABEL")} value={user.username} />
          <DetailRow label={t("USERS_ADMIN.ACCOUNT_TYPE")} value={user.account_type} />
          <DetailRow label={t("USERS_ADMIN.AUTH_PROVIDER")} value={user.auth_provider} />
          <DetailRow label={t("NAV.GUEST")} value={user.is_guest ? t("USERS_ADMIN.YES") : t("USERS_ADMIN.NO")} />
          <DetailRow
            label={t("ADMIN.STATUS")}
            value={<StatusChip variant={user.is_active ? "active" : "inactive"} />}
          />
          <DetailRow
            label={t("USERS_ADMIN.LAST_LOGIN")}
            value={
              user.last_login_at
                ? new Date(user.last_login_at).toLocaleString()
                : t("USERS_ADMIN.NEVER")
            }
          />
          <DetailRow
            label={t("USERS_ADMIN.CREATED")}
            value={new Date(user.created_at).toLocaleString()}
          />
        </Box>
      </Stack>
    </Drawer>
  );
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <Stack
      direction="row"
      sx={{
        justifyContent: "space-between",
        alignItems: "center",
        py: 1,
        borderBottom: (t) => `1px dashed ${t.palette.divider}`,
      }}
    >
      <Typography sx={{ fontSize: KslFontSizes.xs, color: "text.secondary" }}>
        {label}
      </Typography>
      <Typography sx={{ fontSize: KslFontSizes.xs, textTransform: "capitalize", color: "text.primary" }}>
        {value}
      </Typography>
    </Stack>
  );
}
