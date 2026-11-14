// Admin palette tokens following the Minimals UI Kit design language.
// Exports light and dark palette variants used by AdminThemeProvider.

// Register the custom "blackButton" color so `<Button color="blackButton">` type-checks.
// Only the admin theme defines it, so use it inside the admin panel only.
declare module "@mui/material/styles" {
  interface Palette {
    blackButton: Palette["primary"];
  }
  interface PaletteOptions {
    blackButton?: PaletteOptions["primary"];
  }
}

declare module "@mui/material/Button" {
  interface ButtonPropsColorOverrides {
    blackButton: true;
  }
}

export interface AdminPalette {
  primary: { main: string; light: string; dark: string; contrastText: string };
  /** Near-black emphasis color for the loudest action buttons (Save, Approve). */
  blackButton: { main: string; light: string; dark: string; contrastText: string };
  warning: { main: string; light: string; dark: string };
  error: { main: string; light: string; dark: string };
  info: { main: string; light: string; dark: string };
  success: { main: string; light: string; dark: string };
  grey: Record<100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>;
  background: { default: string; paper: string; neutral: string };
  text: { primary: string; secondary: string; disabled: string };
}

export const lightPalette: AdminPalette = {
  primary: {
    main: "#0C44AE",
    light: "#3B6FD4",
    dark: "#082F7A",
    contrastText: "#FFFFFF",
  },
  blackButton: {
    main: "#1C252E",
    light: "#454F5B",
    dark: "#141A21", // hover
    contrastText: "#FFFFFF",
  },
  warning: {
    main: "#FFAB00",
    light: "#FFD666",
    dark: "#B76E00",
  },
  error: {
    main: "#B71D18",
    light: "#FFAC82",
    dark: "#7A0916",
  },
  info: {
    main: "#00B8D9",
    light: "#61F3F3",
    dark: "#006C9C",
  },
  success: {
    main: "#22C55E",
    light: "#77ED8B",
    dark: "#118D57",
  },
  grey: {
    100: "#F9FAFB",
    200: "#F4F6F8",
    300: "#DFE3E8",
    400: "#C4CDD5",
    500: "#919EAB",
    600: "#637381",
    700: "#454F5B",
    800: "#1C252E",
    900: "#141A21",
  },
  background: {
    default: "#F8F9FA",
    paper: "#FFFFFF",
    neutral: "#F4F6F8",
  },
  text: {
    primary: "#1C252E",
    secondary: "#637381",
    disabled: "#919EAB",
  },
};

// The light-mode brand blue (#0C44AE) is only 1.8:1 against the dark surfaces, so
// anything that uses primary as text/icon/outline (nav, links, focus rings) vanishes.
// Dark mode therefore uses a lighter blue paired with a dark contrastText, which keeps
// both text-on-surface (5.7:1) and label-on-button (6.3:1) above WCAG AA.
export const darkPalette: AdminPalette = {
  primary: {
    main: "#6B9BFA",
    light: "#9BBBFF",
    dark: "#5B8DEF",
    contrastText: "#0A1A3D",
  },
  // #1C252E would vanish on the #1C252E dark paper, so blackButton inverts to near-white here.
  blackButton: {
    main: "#FFFFFF",
    light: "#F9FAFB",
    dark: "#DFE3E8", // hover
    contrastText: "#1C252E",
  },
  warning: {
    main: "#FFAB00",
    light: "#FFD666",
    dark: "#B76E00",
  },
  // #B71D18 is 2.4:1 on dark surfaces; error is used as text (delete actions, field errors).
  error: {
    main: "#FF6B4A",
    light: "#FFAC82",
    dark: "#B71D18",
  },
  info: {
    main: "#00B8D9",
    light: "#61F3F3",
    dark: "#006C9C",
  },
  success: {
    main: "#22C55E",
    light: "#77ED8B",
    dark: "#118D57",
  },
  grey: {
    100: "#F9FAFB",
    200: "#F4F6F8",
    300: "#DFE3E8",
    400: "#C4CDD5",
    500: "#919EAB",
    600: "#637381",
    700: "#454F5B",
    800: "#1C252E",
    900: "#141A21",
  },
  background: {
    default: "#141A21",
    paper: "#1C252E",
    neutral: "#28323D",
  },
  text: {
    primary: "#FFFFFF",
    secondary: "rgba(255,255,255,0.7)",
    disabled: "rgba(255,255,255,0.48)",
  },
};
