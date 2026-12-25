"use client";

import { useState } from "react";
import Avatar from "@mui/material/Avatar";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import IconButton from "@mui/material/IconButton";
import { performLogout } from "@/features/auth/performLogout";
import { useAuthStore } from "@/store/auth.store";
import { useTranslation } from "@/i18n/useTranslation";

export default function UserAvatarMenu() {
  const { t } = useTranslation();
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const open = Boolean(anchorEl);
  const user = useAuthStore((state) => state.user);

  const handleOpen = (event: React.MouseEvent<HTMLElement>) => {
    setAnchorEl(event.currentTarget);
  };

  const handleClose = () => {
    setAnchorEl(null);
  };

  const handleLogout = () => {
    handleClose();
    void performLogout();
  };

  return (
    <>
      <IconButton onClick={handleOpen} size="small" aria-label={t("ADMIN.USER_MENU")}>
        <Avatar
          src={user?.picture ?? undefined}
          alt={user?.first_name ?? t("ADMIN.USER")}
          // Google answers hotlinked avatars with 429 when a referrer is sent.
          slotProps={{ img: { referrerPolicy: "no-referrer" } }}
          sx={{ width: 32, height: 32 }}
        />
      </IconButton>

      <Menu
        anchorEl={anchorEl}
        open={open}
        onClose={handleClose}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          paper: {
            sx: { mt: 1, minWidth: 160 },
          },
        }}
      >
        <MenuItem onClick={handleClose}>{t("ADMIN.PROFILE")}</MenuItem>
        <MenuItem onClick={handleLogout}>{t("NAV.LOGOUT")}</MenuItem>
      </Menu>
    </>
  );
}
