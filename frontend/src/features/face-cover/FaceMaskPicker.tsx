"use client";

import AccessibilityNewRounded from "@mui/icons-material/AccessibilityNewRounded";
import BlurOnRounded from "@mui/icons-material/BlurOnRounded";
import CheckRounded from "@mui/icons-material/CheckRounded";
import FaceRetouchingOffRounded from "@mui/icons-material/FaceRetouchingOffRounded";
import FaceRounded from "@mui/icons-material/FaceRounded";
import MoreVertRounded from "@mui/icons-material/MoreVertRounded";
import { Divider, IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from "@mui/material";
import { useId, useState, type ReactElement } from "react";
import IosSwitch from "@/features/admin/components/shared/IosSwitch";
import type { TranslationKey } from "@/i18n/translations";
import { useTranslation } from "@/i18n/useTranslation";
import { KslColors, KslFontSizes } from "@/theme/theme";
import { FACE_MASK_OPTIONS, useFaceMaskPreference, type FaceMaskStyle } from "./useFaceMaskPreference";

const OPTIONS: Record<FaceMaskStyle, { label: TranslationKey; icon: ReactElement }> = {
  blur: { label: "FACE_MASK.BLUR", icon: <BlurOnRounded fontSize="small" /> },
  avatar: { label: "FACE_MASK.AVATAR", icon: <FaceRounded fontSize="small" /> },
  solid: { label: "FACE_MASK.SOLID", icon: <FaceRetouchingOffRounded fontSize="small" /> },
  skeleton: { label: "FACE_MASK.SKELETON", icon: <AccessibilityNewRounded fontSize="small" /> },
};

const MASK_OPTIONS = FACE_MASK_OPTIONS.filter((option): option is FaceMaskStyle => option !== "off");

/**
 * Privacy menu drawn over the camera's top-right corner: a vertical-dots button
 * opens the mask choices. Mount it inside the camera's positioned container.
 * Shares its value with every camera panel through useFaceMaskPreference.
 * The switch on top turns the cover off, or back on with the last used style;
 * choosing a style also turns it on.
 */
export default function FaceMaskPicker() {
  const { t } = useTranslation();
  const [value, setValue, setEnabled] = useFaceMaskPreference();
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const buttonId = useId();
  const menuId = useId();
  const label = t("FACE_MASK.LABEL");
  const enabled = value !== "off";
  const open = anchor !== null;
  // "Skeleton only" covers the camera with a dark layer: black dots would vanish on it.
  const onDarkCover = value === "skeleton";

  return (
    <>
      <Tooltip title={label} placement="left">
        <IconButton
          id={buttonId}
          aria-label={label}
          aria-haspopup="menu"
          aria-controls={open ? menuId : undefined}
          aria-expanded={open}
          onClick={(event) => setAnchor(event.currentTarget)}
          sx={{
            position: "absolute",
            top: 12,
            right: 12,
            zIndex: 3,
            width: 36,
            height: 36,
            color: onDarkCover ? "common.white" : "common.black",
            // No background circle: a soft light halo keeps the black dots visible on dark video.
            filter: onDarkCover ? "none" : "drop-shadow(0 0 2px rgba(255, 255, 255, 0.8))",
            "&:hover": { bgcolor: onDarkCover ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.08)" },
          }}
        >
          <MoreVertRounded fontSize="small" />
        </IconButton>
      </Tooltip>
      <Menu
        id={menuId}
        anchorEl={anchor}
        open={open}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: "bottom", horizontal: "right" }}
        transformOrigin={{ vertical: "top", horizontal: "right" }}
        slotProps={{
          list: { "aria-labelledby": buttonId, dense: true },
          // Translucent white, no blur, so the camera stays visible behind it; nearly
          // solid on the dark skeleton cover, where the dark text would be unreadable.
          paper: {
            sx: {
              mt: 0.5,
              bgcolor: onDarkCover ? "rgba(255, 255, 255, 0.92)" : "rgba(255, 255, 255, 0.25)",
              // The default elevation shadow makes it read as a solid card.
              boxShadow: "none",
              border: `1px solid ${KslColors.border}`,
            },
          },
        }}
      >
        {/* The whole row is the control (the menu stays open); the switch only shows the state. */}
        <MenuItem role="menuitemcheckbox" aria-checked={enabled} onClick={() => setEnabled(!enabled)}>
          <ListItemText
            primary={t("FACE_MASK.TOGGLE")}
            slotProps={{ primary: { sx: { fontSize: KslFontSizes.sm, fontWeight: 600 } } }}
          />
          <IosSwitch
            checked={enabled}
            readOnly
            aria-hidden="true"
            slotProps={{ input: { tabIndex: -1 } }}
            sx={{ ml: 2, pointerEvents: "none" }}
          />
        </MenuItem>
        <Divider component="li" />
        {MASK_OPTIONS.map((option) => {
          const selected = option === value;
          return (
            <MenuItem
              key={option}
              role="menuitemradio"
              aria-checked={selected}
              selected={selected}
              onClick={() => {
                setValue(option);
                setAnchor(null);
              }}
            >
              <ListItemIcon>{OPTIONS[option].icon}</ListItemIcon>
              <ListItemText
                primary={t(OPTIONS[option].label)}
                slotProps={{ primary: { sx: { fontSize: KslFontSizes.sm } } }}
              />
              {selected ? <CheckRounded fontSize="small" sx={{ ml: 2 }} /> : null}
            </MenuItem>
          );
        })}
      </Menu>
    </>
  );
}
