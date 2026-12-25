"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Box, Typography } from "@mui/material";
import { Icon } from "@iconify/react";
import { KslColors, KslFontSizes, KslRadii } from "@/theme/theme";
import { fontFamilies } from "@/theme/fonts";
import { useTranslation } from "@/i18n/useTranslation";
import type { ExerciseQuestionData, ExerciseAnswerResultData } from "../../types/exercise";
import {
  exerciseOptionStyleMap,
  type ExerciseOptionVisualState,
} from "./ExerciseOptionCard";
import ExerciseSignMedia from "./ExerciseSignMedia";
import ExerciseActionButton from "./ExerciseActionButton";

type Props = {
  question: ExerciseQuestionData;
  pairs: Record<string, number>;
  onSetPairs: (pairs: Record<string, number>) => void;
  reviewResult?: ExerciseAnswerResultData | null;
};

type DragMeta = {
  labelId: number;
  text: string;
  width: number;
  height: number;
};

type Press = DragMeta & { x: number; y: number };

/** Pointer travel (px) before a press on a letter becomes a drag. */
const DRAG_THRESHOLD = 6;

const MATCH_ACCENT = { bg: KslColors.primaryLighter, fg: KslColors.primaryDark };

/**
 * Matching board: a tray of letters and a 2-column grid of signs.
 * Pair by dragging a letter onto a sign, or by tapping a letter and then a
 * sign (works on touch and keyboard). Drag position updates via DOM/rAF,
 * so moving the pointer does not re-render React.
 */
function ExerciseMatching({
  question,
  pairs,
  onSetPairs,
  reviewResult,
}: Props) {
  const { t } = useTranslation();
  const isReview = reviewResult != null;
  const [draggingLabelId, setDraggingLabelId] = useState<number | null>(null);
  const [activeLabelId, setActiveLabelId] = useState<number | null>(null);

  const dragMetaRef = useRef<DragMeta | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const hoverDropIdRef = useRef<number | null>(null);
  const pendingPointerRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number | null>(null);
  const pressCleanupRef = useRef<(() => void) | null>(null);
  const pairsRef = useRef(pairs);
  useLayoutEffect(() => {
    pairsRef.current = pairs;
  }, [pairs]);

  const labelOptions = [...question.options].sort(
    (a, b) => a.order_index - b.order_index
  );
  const mediaOptions = [...question.options].sort((a, b) => {
    const len = Math.max(question.options.length, 1);
    const aKey = (a.id * 7 + 3) % len;
    const bKey = (b.id * 7 + 3) % len;
    return aKey - bKey;
  });

  const pairedLabelIds = new Set(Object.keys(pairs).map((id) => Number(id)));
  const matchedCount = pairedLabelIds.size;

  function letterText(opt: { option_text_kh: string | null; option_text_en: string | null }) {
    return opt.option_text_kh ?? opt.option_text_en ?? "";
  }

  function getLabelForMedia(mediaOptId: number): number | null {
    const entry = Object.entries(pairs).find(([, v]) => v === mediaOptId);
    return entry ? Number(entry[0]) : null;
  }

  const pairLabelToMedia = useCallback(
    (labelId: number, mediaId: number) => {
      const next = { ...pairsRef.current };
      delete next[String(labelId)];
      for (const [key, value] of Object.entries(next)) {
        if (value === mediaId) delete next[key];
      }
      next[String(labelId)] = mediaId;
      onSetPairs(next);
    },
    [onSetPairs]
  );

  function clearMediaPair(mediaOptId: number) {
    if (isReview) return;
    const next = { ...pairs };
    for (const [key, value] of Object.entries(next)) {
      if (value === mediaOptId) delete next[key];
    }
    onSetPairs(next);
  }

  function resetPairs() {
    setActiveLabelId(null);
    onSetPairs({});
  }

  function getPairedLabelText(labelOptId: number): string {
    const opt = labelOptions.find((o) => o.id === labelOptId);
    return opt ? letterText(opt) : "";
  }

  const findDropTarget = useCallback((clientX: number, clientY: number): number | null => {
    const stack = document.elementsFromPoint(clientX, clientY);
    for (const el of stack) {
      const drop = el.closest("[data-matching-drop-id]");
      if (drop instanceof HTMLElement) {
        const id = Number(drop.dataset.matchingDropId);
        return Number.isFinite(id) ? id : null;
      }
    }
    return null;
  }, []);

  const clearHoverHighlight = useCallback(() => {
    document
      .querySelectorAll<HTMLElement>("[data-matching-drop-id][data-matching-hover='true']")
      .forEach((el) => {
        el.dataset.matchingHover = "false";
      });
    hoverDropIdRef.current = null;
  }, []);

  const setHoverHighlight = useCallback(
    (id: number | null) => {
      if (hoverDropIdRef.current === id) return;
      clearHoverHighlight();
      hoverDropIdRef.current = id;
      if (id == null) return;
      const el = document.querySelector<HTMLElement>(`[data-matching-drop-id="${id}"]`);
      if (el) el.dataset.matchingHover = "true";
    },
    [clearHoverHighlight]
  );

  /** Put the ghost under the pointer as soon as it mounts (before paint). */
  useLayoutEffect(() => {
    if (draggingLabelId == null) return;
    const ghost = ghostRef.current;
    const meta = dragMetaRef.current;
    const pointer = pendingPointerRef.current;
    if (!ghost || !meta || !pointer) return;
    ghost.style.width = `${meta.width}px`;
    ghost.style.minHeight = `${meta.height}px`;
    ghost.style.transform = `translate3d(${pointer.x - meta.width / 2}px, ${
      pointer.y - meta.height / 2
    }px, 0)`;
  }, [draggingLabelId]);

  // Drop any half-finished gesture listeners on unmount.
  useEffect(() => () => pressCleanupRef.current?.(), []);

  function toggleActive(labelId: number) {
    setActiveLabelId((prev) => (prev === labelId ? null : labelId));
  }

  /**
   * One gesture, one set of window listeners: a press on a letter becomes a
   * drag once the pointer travels past DRAG_THRESHOLD, otherwise it is a tap.
   * The listeners are attached here (not in an effect), so a fast drag whose
   * pointerup lands before React re-renders still drops correctly.
   */
  function onLetterPointerDown(
    e: React.PointerEvent<HTMLElement>,
    opt: { id: number; option_text_kh: string | null; option_text_en: string | null }
  ) {
    if (isReview) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.preventDefault();
    pressCleanupRef.current?.();

    const rect = e.currentTarget.getBoundingClientRect();
    const press: Press = {
      labelId: opt.id,
      text: letterText(opt),
      width: rect.width,
      height: rect.height,
      x: e.clientX,
      y: e.clientY,
    };
    let dragging = false;

    function flushMove() {
      rafRef.current = null;
      const pointer = pendingPointerRef.current;
      const meta = dragMetaRef.current;
      if (!pointer || !meta) return;
      const ghost = ghostRef.current;
      if (ghost) {
        ghost.style.transform = `translate3d(${pointer.x - meta.width / 2}px, ${
          pointer.y - meta.height / 2
        }px, 0)`;
      }
      setHoverHighlight(findDropTarget(pointer.x, pointer.y));
    }

    function cleanup() {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      pressCleanupRef.current = null;
    }

    function finishDrag(dropAt: { x: number; y: number } | null) {
      const meta = dragMetaRef.current;
      if (meta && dropAt) {
        const target = findDropTarget(dropAt.x, dropAt.y);
        if (target != null) pairLabelToMedia(meta.labelId, target);
      }
      dragMetaRef.current = null;
      pendingPointerRef.current = null;
      clearHoverHighlight();
      setDraggingLabelId(null);
    }

    function onMove(ev: PointerEvent) {
      if (!dragging) {
        if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) < DRAG_THRESHOLD) return;
        dragging = true;
        dragMetaRef.current = {
          labelId: press.labelId,
          text: press.text,
          width: press.width,
          height: press.height,
        };
        setActiveLabelId(null);
        setDraggingLabelId(press.labelId);
      }
      pendingPointerRef.current = { x: ev.clientX, y: ev.clientY };
      if (rafRef.current == null) rafRef.current = requestAnimationFrame(flushMove);
    }

    function onUp(ev: PointerEvent) {
      cleanup();
      if (dragging) finishDrag({ x: ev.clientX, y: ev.clientY });
      else toggleActive(press.labelId);
    }

    function onCancel() {
      cleanup();
      if (dragging) finishDrag(null);
    }

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);
    pressCleanupRef.current = () => {
      cleanup();
      if (dragging) finishDrag(null);
    };
  }

  function getMediaState(mediaOptId: number): ExerciseOptionVisualState {
    if (!isReview) {
      return getLabelForMedia(mediaOptId) != null ? "selected" : "neutral";
    }
    const submittedLabel = Object.entries(reviewResult!.matching_pairs ?? {}).find(
      ([, v]) => v === mediaOptId
    )?.[0];
    if (!submittedLabel) return "neutral";
    return Number(submittedLabel) === mediaOptId ? "correct" : "incorrect";
  }

  const activeLetter =
    activeLabelId != null ? getPairedLabelText(activeLabelId) : null;

  return (
    <Box sx={{ width: "100%", position: "relative", display: "flex", flexDirection: "column", gap: 1.5 }}>
      {!isReview && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 1,
          }}
        >
          <Typography sx={{ fontSize: KslFontSizes.sm, color: KslColors.textSecondary, flex: "1 1 220px" }}>
            {t("FINGER_SPELLING.EXERCISE.MATCHING_HINT")}
          </Typography>
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            <Box
              component="span"
              aria-live="polite"
              sx={{
                px: 1.25,
                py: 0.5,
                borderRadius: `${KslRadii.button}px`,
                bgcolor:
                  matchedCount === labelOptions.length ? KslColors.primaryLight : MATCH_ACCENT.bg,
                color:
                  matchedCount === labelOptions.length ? KslColors.primaryDark : MATCH_ACCENT.fg,
                fontFamily: fontFamilies.english,
                fontWeight: 700,
                fontSize: KslFontSizes.xsPlus,
                whiteSpace: "nowrap",
              }}
            >
              {t("FINGER_SPELLING.EXERCISE.MATCHED_OF")
                .replace("{{count}}", String(matchedCount))
                .replace("{{total}}", String(labelOptions.length))}
            </Box>
            <ExerciseActionButton
              size="sm"
              startIcon="solar:restart-bold"
              onClick={resetPairs}
              disabled={matchedCount === 0 && activeLabelId == null}
            >
              {t("FINGER_SPELLING.EXERCISE.RESET")}
            </ExerciseActionButton>
          </Box>
        </Box>
      )}

      <Box
        sx={{
          display: "grid",
          gridTemplateColumns: { xs: "1fr", md: "minmax(140px, 180px) minmax(0, 1fr)" },
          gap: { xs: 1.5, md: 2 },
          alignItems: "start",
          width: "100%",
          maxWidth: 900,
          mx: "auto",
        }}
      >
        {/* Letter tray */}
        <Box
          sx={{
            display: "flex",
            flexDirection: { xs: "row", md: "column" },
            flexWrap: { xs: "wrap", md: "nowrap" },
            gap: 1,
            position: { md: "sticky" },
            top: { md: 16 },
          }}
        >
          {labelOptions.map((opt) => {
            const isPaired = pairedLabelIds.has(opt.id);
            const isDragging = draggingLabelId === opt.id;
            const isActive = activeLabelId === opt.id;

            let state: ExerciseOptionVisualState = isActive ? "active" : "neutral";
            if (isReview) {
              const paired = reviewResult!.matching_pairs?.[String(opt.id)];
              state =
                paired === undefined ? "neutral" : paired === opt.id ? "correct" : "incorrect";
            }
            const style = exerciseOptionStyleMap[state];
            const dimmed = !isReview && (isDragging || (isPaired && !isActive));

            return (
              <Box
                key={`letter-${opt.id}`}
                component="button"
                type="button"
                aria-pressed={isReview ? undefined : isActive}
                disabled={isReview}
                onPointerDown={isReview ? undefined : (e) => onLetterPointerDown(e, opt)}
                onClick={(e) => {
                  // Pointer taps are handled on pointerup; this covers Enter/Space.
                  if (!isReview && e.detail === 0) toggleActive(opt.id);
                }}
                sx={{
                  flex: { xs: "0 0 auto", md: "none" },
                  minWidth: { xs: 72, md: 0 },
                  height: 56,
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                  px: 1.25,
                  borderRadius: `${KslRadii.card - 4}px`,
                  border: `2px solid ${isPaired && !isReview && !isActive ? KslColors.primaryLight : style.border}`,
                  bgcolor: isPaired && !isReview && !isActive ? KslColors.primaryLighter : style.bg,
                  color: KslColors.textPrimary,
                  opacity: dimmed ? 0.55 : 1,
                  cursor: isReview ? "default" : "grab",
                  userSelect: "none",
                  touchAction: "none",
                  outline: "none",
                  WebkitTapHighlightColor: "transparent",
                  boxShadow: isActive ? "0 0 0 4px rgba(19, 127, 236, 0.15)" : "none",
                  transition:
                    "border-color 0.12s ease, background-color 0.12s ease, opacity 0.12s ease, box-shadow 0.12s ease",
                  "&:focus-visible": {
                    outline: `2px solid ${KslColors.secondary}`,
                    outlineOffset: 2,
                  },
                  "@media (hover: hover) and (pointer: fine)": !isReview
                    ? { "&:hover": { borderColor: KslColors.secondary } }
                    : undefined,
                }}
              >
                {!isReview && (
                  <Icon
                    icon="mdi:drag-vertical"
                    width={18}
                    aria-hidden
                    style={{ color: KslColors.textSecondary, flexShrink: 0 }}
                  />
                )}
                <Typography
                  component="span"
                  sx={{
                    fontFamily: fontFamilies.khmer,
                    fontSize: KslFontSizes.lgPlus,
                    fontWeight: 700,
                    lineHeight: 1,
                    pointerEvents: "none",
                    color: isReview ? style.color : KslColors.textPrimary,
                  }}
                >
                  {opt.option_text_kh}
                </Typography>
                {opt.option_text_en && opt.option_text_en !== opt.option_text_kh && (
                  <Typography
                    component="span"
                    noWrap
                    sx={{
                      display: { xs: "none", md: "block" },
                      fontFamily: fontFamilies.english,
                      fontSize: KslFontSizes.xsPlus,
                      color: KslColors.textSecondary,
                      pointerEvents: "none",
                    }}
                  >
                    {opt.option_text_en}
                  </Typography>
                )}
                {isPaired && !isReview && (
                  <Icon
                    icon="solar:link-round-bold"
                    width={16}
                    aria-hidden
                    style={{ marginLeft: "auto", color: KslColors.primary, flexShrink: 0 }}
                  />
                )}
              </Box>
            );
          })}
        </Box>

        {/* Sign grid */}
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns:
              mediaOptions.length > 4
                ? { xs: "repeat(2, minmax(0, 1fr))", sm: "repeat(3, minmax(0, 1fr))" }
                : "repeat(2, minmax(0, 1fr))",
            gap: 1.5,
          }}
        >
          {mediaOptions.map((opt) => {
            const state = getMediaState(opt.id);
            const style = exerciseOptionStyleMap[state];
            const pairedLabelId = isReview
              ? Number(
                  Object.entries(reviewResult!.matching_pairs ?? {}).find(
                    ([, v]) => v === opt.id
                  )?.[0] ?? NaN
                )
              : getLabelForMedia(opt.id);
            const hasPair = pairedLabelId != null && Number.isFinite(pairedLabelId);
            const isCorrectPair = hasPair && pairedLabelId === opt.id;
            const correctLetter = opt.option_text_kh || opt.option_text_en || "";
            const yourPickLetter = hasPair ? getPairedLabelText(pairedLabelId as number) : "";
            const canTapToPair = !isReview && activeLabelId != null;

            function pairWithActive() {
              if (activeLabelId == null) return;
              pairLabelToMedia(activeLabelId, opt.id);
              setActiveLabelId(null);
            }

            return (
              <Box
                key={`media-${opt.id}`}
                data-matching-drop-id={opt.id}
                data-matching-hover="false"
                role={canTapToPair ? "button" : undefined}
                tabIndex={canTapToPair ? 0 : undefined}
                aria-label={
                  canTapToPair && activeLetter
                    ? t("FINGER_SPELLING.EXERCISE.TAP_TO_MATCH").replace("{{letter}}", activeLetter)
                    : undefined
                }
                onClick={canTapToPair ? pairWithActive : undefined}
                onKeyDown={
                  canTapToPair
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          pairWithActive();
                        }
                      }
                    : undefined
                }
                sx={{
                  position: "relative",
                  display: "flex",
                  flexDirection: "column",
                  gap: 0.75,
                  p: 0.75,
                  borderRadius: `${KslRadii.card}px`,
                  border: `2px solid ${canTapToPair ? KslColors.secondary : style.border}`,
                  bgcolor: canTapToPair ? KslColors.secondaryLighter : style.bg,
                  cursor: canTapToPair ? "pointer" : "default",
                  outline: "none",
                  transition:
                    "border-color 0.12s ease, background-color 0.12s ease, box-shadow 0.12s ease",
                  "&[data-matching-hover='true']": {
                    borderColor: KslColors.secondary,
                    bgcolor: KslColors.secondaryLighter,
                    boxShadow: "0 0 0 4px rgba(19, 127, 236, 0.15)",
                  },
                  "&:focus-visible": {
                    outline: `2px solid ${KslColors.secondary}`,
                    outlineOffset: 2,
                  },
                }}
              >
                <ExerciseSignMedia
                  url={opt.media_url}
                  alt={opt.option_text_kh ?? t("A11Y.SIGN")}
                  size="fluid"
                  radius={11}
                  elevated={false}
                  reviewState={
                    state === "correct" ? "correct" : state === "incorrect" ? "incorrect" : "neutral"
                  }
                />

                {/* Drop slot */}
                {isReview ? (
                  <Box sx={{ textAlign: "center", minHeight: 40 }}>
                    <Typography
                      sx={{
                        fontFamily: fontFamilies.khmer,
                        fontSize: KslFontSizes.md,
                        fontWeight: 700,
                        color: KslColors.primary,
                        lineHeight: 1.2,
                      }}
                    >
                      {correctLetter}
                    </Typography>
                    {hasPair && !isCorrectPair ? (
                      <Typography
                        sx={{
                          fontFamily: fontFamilies.khmer,
                          fontSize: KslFontSizes.sm,
                          fontWeight: 700,
                          color: KslColors.error,
                          lineHeight: 1.2,
                          textDecoration: "line-through",
                          mt: 0.25,
                        }}
                      >
                        {yourPickLetter}
                      </Typography>
                    ) : null}
                  </Box>
                ) : hasPair && !canTapToPair ? (
                  <Box
                    sx={{
                      height: 44,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1,
                      pl: 1.5,
                      pr: 0.5,
                      borderRadius: `${KslRadii.md}px`,
                      bgcolor: KslColors.primaryLight,
                      color: KslColors.primaryDark,
                    }}
                  >
                    <Typography
                      component="span"
                      sx={{ fontFamily: fontFamilies.khmer, fontWeight: 700, fontSize: KslFontSizes.lg, lineHeight: 1 }}
                    >
                      {yourPickLetter}
                    </Typography>
                    <Box
                      component="button"
                      type="button"
                      aria-label={t("FINGER_SPELLING.EXERCISE.REMOVE_MATCH")}
                      onClick={(e) => {
                        e.stopPropagation();
                        clearMediaPair(opt.id);
                      }}
                      sx={{
                        width: 36,
                        height: 36,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        border: 0,
                        borderRadius: `${KslRadii.sm}px`,
                        bgcolor: "transparent",
                        color: "inherit",
                        cursor: "pointer",
                        outline: "none",
                        "&:hover": { bgcolor: "rgba(20, 123, 85, 0.12)" },
                        "&:focus-visible": {
                          outline: `2px solid ${KslColors.secondary}`,
                          outlineOffset: 1,
                        },
                      }}
                    >
                      <Icon icon="mingcute:close-line" width={18} aria-hidden />
                    </Box>
                  </Box>
                ) : (
                  <Box
                    sx={{
                      height: 44,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      px: 1,
                      borderRadius: `${KslRadii.md}px`,
                      border: `1.5px dashed ${canTapToPair ? KslColors.secondary : KslColors.border}`,
                      color: canTapToPair ? KslColors.secondaryDark : KslColors.textSecondary,
                      fontSize: KslFontSizes.xsPlus,
                      fontWeight: 600,
                      textAlign: "center",
                      lineHeight: 1.2,
                    }}
                  >
                    {canTapToPair && activeLetter
                      ? t("FINGER_SPELLING.EXERCISE.TAP_TO_MATCH").replace("{{letter}}", activeLetter)
                      : t("FINGER_SPELLING.EXERCISE.DROP_HERE")}
                  </Box>
                )}
              </Box>
            );
          })}
        </Box>
      </Box>

      {draggingLabelId != null ? (
        <Box
          ref={ghostRef}
          sx={{
            position: "fixed",
            top: 0,
            left: 0,
            zIndex: 1400,
            pointerEvents: "none",
            willChange: "transform",
            px: 2,
            borderRadius: `${KslRadii.card - 4}px`,
            border: `2px solid ${KslColors.secondary}`,
            bgcolor: KslColors.secondaryLight,
            color: KslColors.secondaryDark,
            boxShadow: "0 12px 28px rgba(20, 40, 76, 0.22)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Typography sx={{ fontFamily: fontFamilies.khmer, fontSize: KslFontSizes.lgPlus, fontWeight: 700 }}>
            {getPairedLabelText(draggingLabelId)}
          </Typography>
        </Box>
      ) : null}
    </Box>
  );
}

export default memo(ExerciseMatching);
