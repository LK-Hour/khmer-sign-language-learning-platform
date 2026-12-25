"use client";

import ArrowForwardRoundedIcon from "@mui/icons-material/ArrowForwardRounded";
import RefreshRoundedIcon from "@mui/icons-material/RefreshRounded";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Divider,
  Grid,
  Skeleton,
  Stack,
  Typography,
} from "@mui/material";
import type { Theme } from "@mui/material/styles";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import BilingualPageHeader from "../components/shared/BilingualPageHeader";
import AreaChart from "@/features/admin/components/charts/AreaChart";
import EmptyState from "@/components/ui/EmptyState";
import { useTranslation } from "@/i18n/useTranslation";
import { useLocale } from "@/i18n/locale-context";
import { useAutoRefresh } from "@/features/admin/hooks/useAutoRefresh";

import {
  getDashboardAnalytics,
  type DashboardAnalyticsResponse,
  type KpiValue,
} from "@/features/admin/api/analyticsAdminApi";

import LostDatabaseConnectionView from "@/components/LostDatabaseConnectionView";
import { isServiceUnavailable } from "@/utils/api/client";
import { SERVICE_UNAVAILABLE_ERROR } from "../components/shared/LoadError";
import StatCards, { KPI_CARDS } from "./StatCards";
import type { KpiData, KpiKey } from "./StatCards";
import BarListChart from "./BarListChart";
import ProgressDonut from "./ProgressDonut";
import type { BarListItem } from "./BarListChart";
import { KslFontSizes, KslRadii } from "@/theme/theme";

// ── Section-level loading/error state ────────────────────────────────────────

interface SectionState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
}

function initialSection<T>(): SectionState<T> {
  return { data: null, loading: true, error: null };
}

// ── Section error display ────────────────────────────────────────────────────

function SectionError({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Alert
      severity="error"
      action={
        <Button color="inherit" size="small" onClick={onRetry}>
          {t("PAGE.RETRY")}
        </Button>
      }
    >
      {error}
    </Alert>
  );
}

// ── Skeleton placeholders (card body only; the header is always rendered) ─────

function ChartBodySkeleton({ height }: { height: number }) {
  return (
    <Box sx={{ height, display: "flex", alignItems: "flex-end", gap: 1.5, pb: 1 }}>
      {[45, 70, 55, 85, 60, 95, 75].map((h, i) => (
        <Skeleton
          key={i}
          variant="rounded"
          animation="wave"
          sx={{ flex: 1, height: `${h}%`, borderRadius: `${KslRadii.sm}px` }}
        />
      ))}
    </Box>
  );
}

function DonutBodySkeleton({ height }: { height: number }) {
  return (
    <Stack spacing={2} sx={{ height, alignItems: "center", justifyContent: "center" }}>
      <Skeleton variant="circular" animation="wave" width={240} height={240} />
      <Stack direction="row" spacing={2}>
        <Skeleton variant="rounded" animation="wave" width={60} height={16} />
        <Skeleton variant="rounded" animation="wave" width={60} height={16} />
      </Stack>
    </Stack>
  );
}

function BarListBodySkeleton() {
  return (
    <Stack spacing={2}>
      {[80, 65, 72, 50].map((w, i) => (
        <Box key={i}>
          <Skeleton variant="text" animation="wave" width={`${w}%`} height={20} sx={{ mb: 0.5 }} />
          <Skeleton variant="rounded" animation="wave" height={6} sx={{ borderRadius: 3 }} />
        </Box>
      ))}
    </Stack>
  );
}

// ── Chart card: static header, body cross-fades from skeleton to content ─────

function ChartSection({
  title,
  subheader,
  loading,
  error,
  onRetry,
  skeleton,
  children,
}: {
  title: string;
  subheader: string;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  skeleton: ReactNode;
  /** Render prop so content is only built once data exists. */
  children: () => ReactNode;
}) {
  const reduceMotion = useReducedMotion();

  if (error) return <SectionError error={error} onRetry={onRetry} />;

  return (
    <Card elevation={0} sx={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <CardHeader
        title={title}
        subheader={subheader}
        slotProps={{ title: { variant: "h6" }, subheader: { variant: "body2" } }}
      />
      <CardContent sx={{ pt: 0, flex: 1, display: "flex", flexDirection: "column" }} aria-busy={loading}>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={loading ? "skeleton" : "content"}
            style={{ flex: 1 }}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: loading ? 0.15 : 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {loading ? skeleton : children()}
          </motion.div>
        </AnimatePresence>
      </CardContent>
    </Card>
  );
}

// ── Chart card footer: a short note on the left, one action on the right ─────

/** Dark green on light surfaces, light green on dark ones, so it stays readable in both modes. */
const accentGreen = (theme: Theme) =>
  theme.palette.mode === "dark" ? theme.palette.success.light : theme.palette.success.dark;

const FOOTER_ACTION_SX = {
  p: 0,
  minWidth: 0,
  fontSize: KslFontSizes.xsPlus,
  fontWeight: 700,
  color: accentGreen,
  "&:hover": { bgcolor: "transparent", textDecoration: "underline" },
} as const;

function ChartFooter({ note, dot = false, action }: { note: string; dot?: boolean; action: ReactNode }) {
  return (
    <Box sx={{ mt: 3 }}>
      <Divider sx={{ mb: 2 }} />
      <Stack direction="row" spacing={2} sx={{ alignItems: "center", justifyContent: "space-between" }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", minWidth: 0 }}>
          {dot && (
            <Box sx={{ width: 6, height: 6, borderRadius: "50%", bgcolor: accentGreen, flexShrink: 0 }} />
          )}
          <Typography variant="caption" noWrap sx={{ color: "text.secondary" }}>
            {note}
          </Typography>
        </Stack>
        {action}
      </Stack>
    </Box>
  );
}

// ── Helper: map API response to KpiData[] ────────────────────────────────────

type Translate = ReturnType<typeof useTranslation>["t"];

const PERCENT_KPIS: KpiKey[] = ["avg_quiz_score", "ai_recognition_accuracy"];

/** Short context line under each figure. */
function kpiSubtitle(key: KpiKey, response: DashboardAnalyticsResponse, t: Translate): string | undefined {
  const kpi = response[key];
  if (kpi.total !== null) {
    return `${kpi.total.toLocaleString()} ${t("ANALYTICS.ALL_TIME")}`;
  }
  switch (key) {
    case "total_users":
      return t("ANALYTICS.REGISTERED_ACCOUNTS");
    case "active_users_today": {
      const total = response.total_users.value;
      if (total <= 0) return undefined;
      const share = Math.round((kpi.value / total) * 1000) / 10;
      return `${share}% ${t("ANALYTICS.ENGAGEMENT")}`;
    }
    case "quiz_attempts":
      return kpi.value === 0 ? t("ANALYTICS.PENDING_INITIAL_TESTS") : undefined;
    case "avg_quiz_score":
      return response.quiz_attempts.value === 0
        ? t("ANALYTICS.AWAITING_SUBMISSIONS")
        : t("ANALYTICS.ACROSS_QUIZ_ATTEMPTS");
    case "ai_recognition_accuracy":
      return t("ANALYTICS.SIGN_RECOGNITION");
    default:
      return undefined;
  }
}

function mapKpis(response: DashboardAnalyticsResponse, t: Translate): KpiData[] {
  return KPI_CARDS.map(({ key }) => {
    const kpi: KpiValue = response[key];
    return {
      key,
      value: kpi.value,
      format: PERCENT_KPIS.includes(key) ? "percent" : "number",
      change: kpi.change,
      changeUnit: kpi.change_unit,
      // Only worth a "New" chip when something actually happened this period.
      newLabel: kpi.delta > 0 ? t("ANALYTICS.NEW") : undefined,
      subtitle: kpiSubtitle(key, response, t),
    };
  });
}

// ── Chart data types from API ────────────────────────────────────────────────

interface ChartsData {
  activeUsersSeries: { name: string; data: number[] }[];
  activeUsersCategories: string[];
  donutSeries: number[];
  donutLabels: string[];
  trackProgress: BarListItem[];
  mostPracticed: BarListItem[];
  mostDifficult: BarListItem[];
  feedbackDistribution: BarListItem[];
}

function mapCharts(
  response: DashboardAnalyticsResponse,
  t: ReturnType<typeof useTranslation>["t"],
): ChartsData {
  return {
    activeUsersSeries: [
      { name: t("ANALYTICS.ACTIVE_USERS"), data: response.monthly_active_users.series },
    ],
    activeUsersCategories: response.monthly_active_users.categories,
    donutSeries: [
      response.learning_progress_donut.completed,
      response.learning_progress_donut.remaining,
    ],
    donutLabels: [t("ANALYTICS.COMPLETED"), t("ANALYTICS.REMAINING")],
    trackProgress: response.track_progress.map((tp) => ({
      label: tp.label,
      value: tp.value,
    })),
    mostPracticed: response.most_practiced.map((mp) => ({
      label: mp.label,
      value: mp.value,
    })),
    mostDifficult: response.most_difficult.map((md) => ({
      label: md.label,
      value: md.value,
    })),
    feedbackDistribution: response.feedback_distribution.map((fd) => ({
      label: fd.label,
      value: fd.value,
    })),
  };
}

// ── Main Component ───────────────────────────────────────────────────────────

export default function AdminAnalyticsDashboard() {
  const { t } = useTranslation();
  const locale = useLocale();
  const [kpis, setKpis] = useState<SectionState<KpiData[]>>(initialSection());
  const [charts, setCharts] = useState<SectionState<ChartsData>>(initialSection());
  const [refreshing, setRefreshing] = useState(false);

  // `silent` skips the loading/error state changes so background auto-refresh
  // (see useAutoRefresh below) doesn't flash skeletons over rendered charts.
  const fetchData = useCallback(async (opts?: { silent?: boolean }) => {
    const silent = opts?.silent ?? false;
    if (!silent) {
      setKpis({ data: null, loading: true, error: null });
      setCharts({ data: null, loading: true, error: null });
    }

    try {
      const response = await getDashboardAnalytics();
      setKpis({ data: mapKpis(response, t), loading: false, error: null });
      setCharts({ data: mapCharts(response, t), loading: false, error: null });
    } catch (err) {
      if (!silent) {
        const message = isServiceUnavailable(err)
          ? SERVICE_UNAVAILABLE_ERROR
          : err instanceof Error
            ? err.message
            : t("ANALYTICS.FAILED_TO_LOAD");
        setKpis({ data: null, loading: false, error: message });
        setCharts({ data: null, loading: false, error: message });
      }
    }
  }, [t]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useAutoRefresh(() => fetchData({ silent: true }));

  // Manual refresh from a card footer: silent, so the page doesn't drop back to skeletons.
  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await fetchData({ silent: true });
    } finally {
      setRefreshing(false);
    }
  };

  const header = (
    <BilingualPageHeader
      title="ANALYTICS.TITLE"
      subtitle={t("ANALYTICS.SUBTITLE")}
      breadcrumbs={[
        { label: "PAGE.ANALYTICS", href: `/${locale}/admin` },
        { label: "ANALYTICS.TITLE" },
      ]}
    />
  );

  // An outage fails every section at once; show one clear view instead of seven alerts.
  if (kpis.error === SERVICE_UNAVAILABLE_ERROR) {
    return (
      <Stack spacing={3}>
        {header}
        <LostDatabaseConnectionView onRetry={fetchData} />
      </Stack>
    );
  }

  return (
    <Stack spacing={3}>
      {/* Page Header */}
      {header}

      {/* KPI stat cards: fixed 3 × 2 grid */}
      <Box>
        {kpis.error ? (
          <SectionError error={kpis.error} onRetry={fetchData} />
        ) : (
          <StatCards kpis={kpis.data} loading={kpis.loading} />
        )}
      </Box>

      {/* Charts: header renders immediately, body cross-fades in when data lands */}
      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.ACTIVE_USERS")}
            subheader={t("ANALYTICS.MONTHLY_ACTIVE_USERS")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<ChartBodySkeleton height={340} />}
          >
            {() =>
              charts.data!.activeUsersSeries.every((serie) =>
                serie.data.every((value) => !value),
              ) ? (
                <EmptyState
                  bare
                  title={t("ANALYTICS.NO_ACTIVE_USERS_TITLE")}
                  description={t("ANALYTICS.NO_ACTIVE_USERS_DESCRIPTION")}
                  sx={{ minHeight: 340 }}
                />
              ) : (
                <AreaChart
                  series={charts.data!.activeUsersSeries}
                  categories={charts.data!.activeUsersCategories}
                  height={340}
                />
              )
            }
          </ChartSection>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.LEARNING_PROGRESS")}
            subheader={t("ANALYTICS.OVERALL_COMPLETION")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<DonutBodySkeleton height={340} />}
          >
            {() =>
              charts.data!.donutSeries.every((value) => !value) ? (
                <EmptyState
                  bare
                  title={t("ANALYTICS.NO_PROGRESS_TITLE")}
                  description={t("ANALYTICS.NO_PROGRESS_DESCRIPTION")}
                  sx={{ minHeight: 340 }}
                />
              ) : (
              <ProgressDonut
                completed={charts.data!.donutSeries[0]}
                remaining={charts.data!.donutSeries[1]}
                label={t("ANALYTICS.PROGRESS")}
                completedLabel={charts.data!.donutLabels[0]}
                remainingLabel={charts.data!.donutLabels[1]}
                height={340}
              />
              )
            }
          </ChartSection>
        </Grid>
      </Grid>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.LEARNING_PROGRESS")}
            subheader={t("ANALYTICS.PROGRESS_BY_CATEGORY")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<BarListBodySkeleton />}
          >
            {() => (
              <>
                <BarListChart
                  items={charts.data!.trackProgress}
                  emptyTitle={t("ANALYTICS.NO_PROGRESS_TITLE")}
                  emptyDescription={t("ANALYTICS.NO_PROGRESS_DESCRIPTION")}
                />
                <ChartFooter
                  dot
                  note={`${charts.data!.trackProgress.length} ${t("ANALYTICS.CURRICULUM_MODULES")}`}
                  action={
                    <Button
                      component={Link}
                      href={`/${locale}/admin/learning/finger-spelling/units`}
                      endIcon={<ArrowForwardRoundedIcon />}
                      sx={FOOTER_ACTION_SX}
                    >
                      {t("ANALYTICS.MANAGE_SYLLABUS")}
                    </Button>
                  }
                />
              </>
            )}
          </ChartSection>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.MOST_PRACTICED")}
            subheader={t("ANALYTICS.MOST_FREQUENTLY_PRACTICED")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<BarListBodySkeleton />}
          >
            {() => (
              <BarListChart
                items={charts.data!.mostPracticed}
                variant="ranked"
                emptyTitle={t("ANALYTICS.NO_PRACTICE_TITLE")}
                emptyDescription={t("ANALYTICS.NO_PRACTICE_DESCRIPTION")}
              />
            )}
          </ChartSection>
        </Grid>
      </Grid>

      <Grid container spacing={3}>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.MOST_DIFFICULT")}
            subheader={t("ANALYTICS.LOWEST_SCORING")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<BarListBodySkeleton />}
          >
            {() => (
              <BarListChart
                items={charts.data!.mostDifficult}
                variant="ranked"
                danger
                emptyTitle={t("ANALYTICS.NO_DIFFICULT_TITLE")}
                emptyDescription={t("ANALYTICS.NO_DIFFICULT_DESCRIPTION")}
              />
            )}
          </ChartSection>
        </Grid>
        <Grid size={{ xs: 12, md: 6 }}>
          <ChartSection
            title={t("ANALYTICS.FEEDBACK")}
            subheader={t("ANALYTICS.FEEDBACK_BREAKDOWN")}
            loading={charts.loading}
            error={charts.error}
            onRetry={fetchData}
            skeleton={<BarListBodySkeleton />}
          >
            {() => (
              <>
                <BarListChart
                  items={charts.data!.feedbackDistribution}
                  emptyTitle={t("ANALYTICS.NO_FEEDBACK_TITLE")}
                  emptyDescription={t("ANALYTICS.NO_FEEDBACK_DESCRIPTION")}
                />
                <ChartFooter
                  note={
                    charts.data!.feedbackDistribution.length === 0
                      ? `0 ${t("ANALYTICS.RESPONSES_RECEIVED")}`
                      : `${charts.data!.feedbackDistribution.length} ${t("ANALYTICS.FEEDBACK_CATEGORIES")}`
                  }
                  action={
                    <Button
                      onClick={handleRefresh}
                      disabled={refreshing}
                      startIcon={
                        <RefreshRoundedIcon
                          sx={{
                            animation: refreshing ? "analytics-spin 0.8s linear infinite" : "none",
                            "@keyframes analytics-spin": { to: { transform: "rotate(360deg)" } },
                          }}
                        />
                      }
                      sx={FOOTER_ACTION_SX}
                    >
                      {t("ANALYTICS.CHECK_NEW_RESPONSES")}
                    </Button>
                  }
                />
              </>
            )}
          </ChartSection>
        </Grid>
      </Grid>
    </Stack>
  );
}