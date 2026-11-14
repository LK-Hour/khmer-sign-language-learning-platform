"use client";

import { Switch, type SwitchProps } from "@mui/material";
import { styled } from "@mui/material/styles";

const IOS_GREEN = "#34C759";

/** iOS-style toggle: pill track, white thumb, green when on. Drop-in for MUI `Switch`. */
const IosSwitch = styled((props: SwitchProps) => <Switch disableRipple {...props} />)(
  ({ theme }) => {
    const dark = theme.palette.mode === "dark";
    return {
      width: 46,
      height: 28,
      padding: 0,
      overflow: "visible",
      "& .MuiSwitch-switchBase": {
        padding: 0,
        margin: 2,
        transitionDuration: "250ms",
        "&.Mui-checked": {
          transform: "translateX(18px)",
          color: "#fff",
          "& + .MuiSwitch-track": { backgroundColor: IOS_GREEN, opacity: 1 },
          "&.Mui-disabled + .MuiSwitch-track": { opacity: 0.5 },
        },
        "&.Mui-focusVisible .MuiSwitch-thumb": {
          outline: `2px solid ${theme.palette.primary.main}`,
          outlineOffset: 2,
        },
        "&.Mui-disabled .MuiSwitch-thumb": {
          color: dark ? theme.palette.grey[600] : theme.palette.grey[100],
        },
        "&.Mui-disabled + .MuiSwitch-track": { opacity: dark ? 0.3 : 0.6 },
      },
      "& .MuiSwitch-thumb": {
        boxSizing: "border-box",
        width: 24,
        height: 24,
        color: "#fff",
        boxShadow: "0 2px 4px rgba(0, 0, 0, 0.2), 0 0 1px rgba(0, 0, 0, 0.15)",
      },
      "& .MuiSwitch-track": {
        borderRadius: 14,
        backgroundColor: dark ? "#39393D" : "#E9E9EA",
        opacity: 1,
        transition: theme.transitions.create(["background-color"], { duration: 250 }),
      },
    };
  },
);

export default IosSwitch;
