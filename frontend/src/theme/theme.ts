import { createTheme } from "@mui/material/styles";

/** KSL design tokens-aligned with Figma KSL-Project Dev */
export const KslPalette = {
  primary: {
    main: "#1f9f6f",
    dark: "#147b55",
    light: "#dff7ed",
    lighter: "#f2fbf7",
  },
  secondary: {
    main: "#137FEC",
    dark: "#0f66bd",
    light: "#e7f2ff",
    lighter: "#f3f9ff",
  },
  status: {
    success: "#1f9f6f",
    fail: "#FF4438",
    error: "#FF4438",
    alert: "#FF4438",
    warning: "#FF4438",
    inProgress: "#f3b83f",
    /** Tinted backgrounds behind error and warning content. */
    errorLight: "#fdeceb",
    errorLighter: "#fff5f4",
    warningLight: "#fffbf0",
  },
  neutral: {
    text: "#14284C",
    muted: "#65746e",
    disabled: "#65746e",
    card: "#ffffff",
    background: "#ffffff",
    border: "#d8e3df",
    borderStrong: "#c9d3cf",
    /** Grey fills for inactive controls, chips and empty states, darkest first. */
    fill: "#eef3f1",
    fillMuted: "#f2f5f4",
    fillSubtle: "#f7f9f8",
    /** Unfilled part of progress bars and rings. */
    track: "#e6ecea",
    white: "#ffffff",
    black: "#000000",
  },
  /** Dark backdrops behind camera, video and hero media. */
  media: {
    cover: "#17202a",
    video: "#0d1b2f",
    hero: "#0a1628",
  },
  /** Colours of the hand/pose landmarks drawn over the camera feed. */
  landmark: {
    hand: "#21d07a",
    pose: "#4dabf7",
    point: "#ffffff",
  },
} as const;

export const KslColors = {
  primary: KslPalette.primary.main,
  primaryLight: KslPalette.primary.light,
  primaryLighter: KslPalette.primary.lighter,
  primaryDark: KslPalette.primary.dark,
  primaryTrack: KslPalette.primary.light,
  secondary: KslPalette.secondary.main,
  secondaryLight: KslPalette.secondary.light,
  secondaryLighter: KslPalette.secondary.lighter,
  secondaryDark: KslPalette.secondary.dark,
  surface: KslPalette.neutral.card,
  background: KslPalette.neutral.background,
  textPrimary: KslPalette.neutral.text,
  textSecondary: KslPalette.neutral.muted,
  disabled: KslPalette.neutral.disabled,
  border: KslPalette.neutral.border,
  success: KslPalette.status.success,
  fail: KslPalette.status.fail,
  error: KslPalette.status.error,
  alert: KslPalette.status.alert,
  warning: KslPalette.status.warning,
  inProgress: KslPalette.status.inProgress,
  errorLight: KslPalette.status.errorLight,
  errorLighter: KslPalette.status.errorLighter,
  warningLight: KslPalette.status.warningLight,
  borderStrong: KslPalette.neutral.borderStrong,
  fill: KslPalette.neutral.fill,
  fillMuted: KslPalette.neutral.fillMuted,
  fillSubtle: KslPalette.neutral.fillSubtle,
  track: KslPalette.neutral.track,
  white: KslPalette.neutral.white,
  black: KslPalette.neutral.black,
  mediaCover: KslPalette.media.cover,
  mediaVideo: KslPalette.media.video,
  mediaHero: KslPalette.media.hero,
  locked: KslPalette.neutral.disabled,
  // Backward-compatible aliases. Prefer surface/textPrimary/textSecondary in new code.
  card: KslPalette.neutral.card,
  text: KslPalette.neutral.text,
  typography: KslPalette.neutral.text,
  muted: KslPalette.neutral.muted,
} as const;

export const KslShadows = {
  button: "4px 4px 20px rgba(0, 0, 0, 0.24)",
  drop: "0 8px 48px rgba(145, 158, 171, 0.5)",
  header: "0 8px 24px rgba(145, 158, 171, 0.5)",
  text: "2px 2px 4px rgba(0, 0, 0, 0.25)",
  card: "0px 10px 25px rgba(0, 0, 0, 0.2)",
} as const;

export const KslRadii = {
  // Generic scale: prefer these for new code.
  xs: 6,
  sm: 8,
  md: 10,
  lg: 12,
  xl: 14,
  "2xl": 16,
  pill: 999,
  // Named by use.
  card: 16,
  signImage: 36,
  wordCard: 8,
  headerBottom: 40,
  progress: 50,
  button: 12,
} as const;

/** Core text scale. Prefer these tokens over raw pixel values in sx props. */
export const KslFontSizes = {
  "2xs": 11,
  xs: 12,
  /** In-between sizes already used across the app (13, 15, 18, 22px). */
  xsPlus: 13,
  sm: 14,
  smPlus: 15,
  md: 16,
  mdPlus: 18,
  lg: 20,
  lgPlus: 22,
  xl: 24,
  "2xl": 30,
  "3xl": 36,
  "4xl": 42,
} as const;

export const KslLineHeights = {
  sm: 20 / 14,
  md: 24 / 16,
  lg: 30 / 20,
} as const;

const KslTheme = createTheme({
  palette: {
    mode: "light",
    primary: {
      main: KslPalette.primary.main,
      light: KslPalette.primary.light,
      dark: KslPalette.primary.dark,
    },
    secondary: {
      main: KslPalette.secondary.main,
      light: KslPalette.secondary.light,
      dark: KslPalette.secondary.dark,
    },
    background: {
      default: KslPalette.neutral.background,
      paper: KslPalette.neutral.card,
    },
    text: {
      primary: KslPalette.neutral.text,
      secondary: KslPalette.neutral.muted,
    },
    success: { main: KslPalette.status.success },
    warning: { main: KslPalette.status.warning },
    error: { main: KslPalette.status.error },
  },
  shape: {
    borderRadius: KslRadii.card,
  },
  typography: {
    fontFamily:
      'var(--font-english), var(--font-khmer), "Roboto", "Helvetica", "Arial", sans-serif',
    fontSize: KslFontSizes.md,
    h3: {
      fontFamily: "var(--font-english), var(--font-khmer), sans-serif",
      fontWeight: 700,
      fontSize: KslFontSizes.lg,
      lineHeight: KslLineHeights.lg,
      color: KslColors.textPrimary,
    },
    h5: {
      fontFamily: "var(--font-english), var(--font-khmer), sans-serif",
      fontWeight: 700,
      fontSize: KslFontSizes.lg,
      lineHeight: KslLineHeights.lg,
      color: KslColors.textPrimary,
    },
    h4: {
      fontWeight: 700,
      fontSize: KslFontSizes.lg,
      lineHeight: KslLineHeights.lg,
      color: KslColors.textPrimary,
    },
    h6: {
      fontWeight: 600,
      fontSize: KslFontSizes.lg,
      lineHeight: KslLineHeights.lg,
      color: KslColors.textPrimary,
    },
    subtitle1: {
      fontSize: KslFontSizes.md,
      lineHeight: KslLineHeights.md,
      color: KslColors.textPrimary,
    },
    subtitle2: {
      fontSize: KslFontSizes.sm,
      lineHeight: KslLineHeights.sm,
      color: KslColors.textSecondary,
    },
    button: {
      textTransform: "none",
      fontWeight: 700,
      fontSize: KslFontSizes.md,
      lineHeight: KslLineHeights.md,
      fontFamily: "var(--font-english), var(--font-khmer), sans-serif",
    },
    body1: {
      fontSize: KslFontSizes.md,
      lineHeight: KslLineHeights.md,
      color: KslColors.textPrimary,
    },
    body2: {
      fontSize: KslFontSizes.sm,
      lineHeight: KslLineHeights.sm,
      color: KslColors.textSecondary,
    },
    caption: {
      fontSize: KslFontSizes.sm,
      lineHeight: KslLineHeights.sm,
      color: KslColors.textSecondary,
    },
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          borderRadius: KslRadii.button,
          boxShadow: "none",
          "&:hover": { boxShadow: "none" },
        },
      },
    },
    MuiCard: {
      styleOverrides: {
        root: {
          borderRadius: KslRadii.card,
          boxShadow: KslShadows.card,
        },
      },
    },
    MuiLinearProgress: {
      styleOverrides: {
        root: {
          height: 12,
          borderRadius: KslRadii.progress,
          backgroundColor: KslColors.primaryTrack,
        },
        bar: {
          borderRadius: KslRadii.progress,
          backgroundColor: KslColors.primary,
        },
      },
    },
  },
});

export default KslTheme;
