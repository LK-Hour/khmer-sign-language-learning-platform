"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { Box, Divider, Stack, TextField } from "@mui/material";

import EntityFormLayout from "../components/shared/EntityFormLayout";
import PublishStatusSwitch from "../components/shared/PublishStatusSwitch";
import RelatedItemsField from "../components/shared/RelatedItemsField";
import RelationshipSection from "../components/shared/RelationshipSection";
import SearchableDropdown from "../components/shared/SearchableDropdown";
import { useChildAttachments } from "../hooks/useChildAttachments";
import { useEntityForm } from "../hooks/useEntityForm";
import { useTranslation } from "@/i18n/useTranslation";
import { useLocale } from "@/i18n/locale-context";
import { getLocalizedPair } from "@/i18n/localizedText";
import * as adminApi from "../api/adminApi";
import type {
  AdminChapter,
  AdminChapterPayload,
  AdminLesson,
  AdminTrack,
  AdminUnit,
} from "../api/types";
import { publishAfterSave } from "./publishAfterSave";
import { curriculumEditPath, matchesName, toRelatedItem } from "./relatedItems";
import { positiveIntegerMessage, requiredMessage, type Translate } from "../utils/validationMessages";

// ── Types ────────────────────────────────────────────────────────────────────

type ChapterTrack = "finger" | "word_detection";

export interface ChapterFormPageProps {
  track: ChapterTrack;
  entityId?: number; // Provided in edit mode
}

interface ChapterFormValues {
  unit_id: number | null;
  name_en: string;
  name_kh: string;
  description_en: string;
  description_kh: string;
  order_index: number;
  /** Read from the row; not editable here. Soft-deleted rows can't be published. */
  is_active: boolean;
  /** Desired publish state, applied on save. */
  is_published: boolean;
  level: number | null;
  [key: string]: unknown;
}

// ── Helpers ──────────────────────────────────────────────────────────────────


function getListPath(track: ChapterTrack): string {
  return track === "finger"
    ? "/admin/learning/finger-spelling/chapters"
    : "/admin/learning/word-detection/chapters";
}

function validate(values: ChapterFormValues, t: Translate): Record<string, string> {
  const errors: Record<string, string> = {};

  if (!values.name_en.trim()) {
    errors.name_en = requiredMessage(t, "ADMIN.NAME_EN");
  }
  if (!values.name_kh.trim()) {
    errors.name_kh = requiredMessage(t, "ADMIN.NAME_KH");
  }
  if (!values.unit_id) {
    errors.unit_id = requiredMessage(t, "FORM.UNIT");
  }
  if (
    !values.order_index ||
    !Number.isInteger(values.order_index) ||
    values.order_index < 1
  ) {
    errors.order_index = positiveIntegerMessage(t, "FORM.ORDER_INDEX");
  }

  return errors;
}

// ── Component ────────────────────────────────────────────────────────────────

export default function ChapterFormPage({ track, entityId }: ChapterFormPageProps) {
  const router = useRouter();
  const locale = useLocale();
  const isEdit = entityId !== undefined;
  const listPath = `/${locale}${getListPath(track)}`;
  const { t } = useTranslation();

  const [loading, setLoading] = useState(isEdit);
  // Id of the saved row. Set after the first successful save so that a retry (e.g. after a
  // failed publish) updates the row instead of creating a duplicate.
  const savedIdRef = useRef<number | undefined>(entityId);

  // Lessons under this chapter, plus existing lessons chosen to be moved here on save.
  const lessons = useChildAttachments<AdminLesson>({
    parentId: entityId,
    load: async (chapterId) =>
      (await adminApi.listLessons(track as AdminTrack, chapterId)).filter((l) => l.is_active),
    attach: (lesson, chapterId, orderIndex) =>
      adminApi.updateLesson(track as AdminTrack, lesson.id, {
        chapter_id: chapterId,
        order_index: orderIndex,
      }),
  });
  const [selectedUnit, setSelectedUnit] = useState<AdminUnit | null>(null);

  // Form hook
  const form = useEntityForm<ChapterFormValues, AdminChapter>({
    initialValues: {
      unit_id: null,
      name_en: "",
      name_kh: "",
      description_en: "",
      description_kh: "",
      order_index: 1,
      is_active: true,
      is_published: false,
      level: null,
    },
    validate: (values) => validate(values, t),
    onSubmit: async (values) => {
      const payload: AdminChapterPayload = {
        unit_id: values.unit_id!,
        name_en: values.name_en,
        name_kh: values.name_kh,
        description_en: values.description_en || null,
        description_kh: values.description_kh || null,
        order_index: values.order_index,
      };

      // Include level only for word_detection track
      if (track === "word_detection" && values.level !== null) {
        payload.level = values.level;
      }

      // Saving always leaves the row as a draft; publishing is a separate confirm call.
      const existingId = savedIdRef.current;
      const saved = existingId
        ? await adminApi.updateChapter(track as AdminTrack, existingId, payload)
        : await adminApi.createChapter(track as AdminTrack, payload);
      savedIdRef.current = saved.id;

      await lessons.attachPending(saved.id);

      if (!values.is_published) return saved;
      return publishAfterSave(
        () => adminApi.publishChapter(track as AdminTrack, saved.id),
        t("ADMIN.SAVED_NOT_PUBLISHED"),
      );
    },
    onSuccess: (saved) => {
      const outcome =
        saved.publish_status === "published" ? "published" : isEdit ? "updated" : "created";
      router.push(`${listPath}?success=${outcome}`);
    },
  });

  // Fetch units for the SearchableDropdown
  const fetchUnits = useCallback(
    async (query: string): Promise<AdminUnit[]> => {
      const units = await adminApi.listUnits(track as AdminTrack);
      if (!query.trim()) return units;
      const lowerQuery = query.toLowerCase();
      return units.filter(
        (unit) =>
          unit.name_en.toLowerCase().includes(lowerQuery) ||
          unit.name_kh.toLowerCase().includes(lowerQuery),
      );
    },
    [track],
  );

  // Load existing data in edit mode
  useEffect(() => {
    if (!isEdit || !entityId) return;

    const loadChapter = async () => {
      setLoading(true);
      try {
        const data = await adminApi.getChapter(track as AdminTrack, entityId);
        form.reset({
          unit_id: data.unit_id,
          name_en: data.name_en ?? "",
          name_kh: data.name_kh ?? "",
          description_en: data.description_en ?? "",
          description_kh: data.description_kh ?? "",
          order_index: data.order_index,
          is_active: data.is_active,
          is_published: data.publish_status === "published" && data.is_active,
          level: data.level ?? null,
        });

        // Load the unit for the SearchableDropdown display
        try {
          const unit = await adminApi.getUnit(track as AdminTrack, data.unit_id);
          setSelectedUnit(unit);
        } catch {
          // If we can't load the unit, we still have the ID
        }
      } finally {
        setLoading(false);
      }
    };

    loadChapter();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, track, isEdit]);

  // Candidates for "Add existing lesson": active lessons of other chapters, with where they are now.
  const fetchLessonCandidates = useCallback(
    async (query: string) => {
      const [allLessons, chapters] = await Promise.all([
        adminApi.listLessons(track as AdminTrack),
        adminApi.listChapters(track as AdminTrack),
      ]);
      const chapterNames = new Map(
        chapters.map((c) => [c.id, getLocalizedPair(locale, c.name_en, c.name_kh).primary]),
      );
      return allLessons
        .filter((l) => l.is_active && l.chapter_id !== entityId && matchesName(l, query))
        .map((l) =>
          toRelatedItem(l, locale, {
            note: `${t("FORM.RELATED_CURRENTLY_IN")} ${chapterNames.get(l.chapter_id) ?? `#${l.chapter_id}`}`,
          }),
        );
    },
    [track, locale, entityId, t],
  );

  // Handle unit selection
  const handleUnitChange = (unit: AdminUnit | null) => {
    setSelectedUnit(unit);
    form.setField("unit_id", unit?.id ?? null);
  };

  // Breadcrumbs
  const trackLabel = track === "finger" ? t("ADMIN.TRACK_FINGER") : t("ADMIN.TRACK_WORD_DETECTION");
  const breadcrumbs = [
    { label: trackLabel, href: listPath },
    { label: t("FORM.CHAPTERS"), href: listPath },
    { label: isEdit ? t("PAGE.EDIT_CHAPTER") : t("PAGE.CREATE_CHAPTER") },
  ];

  const pageTitle = isEdit ? t("PAGE.EDIT_CHAPTER") : t("PAGE.CREATE_CHAPTER");

  return (
    <EntityFormLayout
      title={pageTitle}
      breadcrumbs={breadcrumbs}
      loading={loading}
      saving={form.isSubmitting}
      serverError={form.serverError}
      onSave={form.handleSubmit}
      onCancel={() => router.push(listPath)}
      junctionSection={
        <RelationshipSection
          parent={
            selectedUnit
              ? {
                  typeLabel: t("FORM.UNIT"),
                  name: getLocalizedPair(locale, selectedUnit.name_en, selectedUnit.name_kh).primary,
                  href: curriculumEditPath(locale, track, "units", selectedUnit.id),
                }
              : null
          }
        >
          <RelatedItemsField<AdminLesson>
            label={t("FORM.LESSONS")}
            addLabel={t("FORM.RELATED_ADD_LESSON")}
            items={lessons.items.map((l) =>
              toRelatedItem(l, locale, {
                href: curriculumEditPath(locale, track, "lessons", l.id),
              }),
            )}
            pending={lessons.pending.map((l) => toRelatedItem(l, locale))}
            loading={lessons.loading}
            onAttach={(item) => lessons.stage(item.source)}
            onUndoAttach={(item) => lessons.unstage(item.source)}
            fetchCandidates={fetchLessonCandidates}
          />
        </RelationshipSection>
      }
      sidebar={
        <Stack spacing={3}>
          {/* Order Index */}
          <TextField
            required
            fullWidth
            type="number"
            label={t("FORM.ORDER_INDEX")}
            value={form.values.order_index}
            onChange={(e) =>
              form.setField(
                "order_index",
                Number.parseInt(e.target.value, 10) || 0,
              )
            }
            error={!!form.errors.order_index}
            helperText={form.errors.order_index}
            slotProps={{ htmlInput: { min: 1 } }}
          />

          <Divider />

          {/* Publish Status: applied on Save (save as draft, then publish if on) */}
          <PublishStatusSwitch
            checked={form.values.is_published}
            onChange={(published) => form.setField("is_published", published)}
            inactive={!form.values.is_active}
          />
        </Stack>
      }
    >
      {/* Main form fields */}
      <Stack spacing={3}>
        {/* Unit selection (SearchableDropdown) */}
        <SearchableDropdown<AdminUnit>
          label={t("FORM.UNIT")}
          value={selectedUnit}
          onChange={handleUnitChange}
          fetchOptions={fetchUnits}
          getOptionLabel={(unit) => `${unit.name_en} · ${unit.name_kh}`}
          getOptionKey={(unit) => unit.id}
          required
          error={!!form.errors.unit_id}
          helperText={form.errors.unit_id}
          placeholder={t("FORM.SEARCH_PLACEHOLDER")}
        />

        {/* Bilingual name fields in a two-column grid */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" },
            gap: 2,
          }}
        >
          <TextField
            required
            fullWidth
            label={t("ADMIN.NAME_EN")}
            value={form.values.name_en}
            onChange={(e) => form.setField("name_en", e.target.value)}
            error={!!form.errors.name_en}
            helperText={form.errors.name_en}
          />
          <TextField
            required
            fullWidth
            label={t("ADMIN.NAME_KH")}
            value={form.values.name_kh}
            onChange={(e) => form.setField("name_kh", e.target.value)}
            error={!!form.errors.name_kh}
            helperText={form.errors.name_kh}
          />
        </Box>

        {/* Description fields */}
        <TextField
          fullWidth
          multiline
          minRows={3}
          label={t("ADMIN.DESCRIPTION_EN")}
          value={form.values.description_en}
          onChange={(e) => form.setField("description_en", e.target.value)}
          error={!!form.errors.description_en}
          helperText={form.errors.description_en}
        />
        <TextField
          fullWidth
          multiline
          minRows={3}
          label={t("ADMIN.DESCRIPTION_KH")}
          value={form.values.description_kh}
          onChange={(e) => form.setField("description_kh", e.target.value)}
          error={!!form.errors.description_kh}
          helperText={form.errors.description_kh}
        />

        {/* Level field - only for Word Detection track */}
        {track === "word_detection" && (
          <TextField
            fullWidth
            type="number"
            label={t("FORM.LEVEL")}
            value={form.values.level ?? ""}
            onChange={(e) => {
              const val = e.target.value;
              form.setField("level", val ? Number.parseInt(val, 10) : null);
            }}
            helperText={t("FORM.LEVEL_HELPER")}
            slotProps={{ htmlInput: { min: 1 } }}
          />
        )}
      </Stack>
    </EntityFormLayout>
  );
}
