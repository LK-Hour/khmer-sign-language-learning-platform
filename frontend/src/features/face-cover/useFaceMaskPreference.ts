"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { FaceCoverAppearance } from "./FaceCoverOverlay";

/**
 * Learner-facing privacy choices. "skeleton" hides the whole camera image and keeps only the tracking lines.
 */
export type FaceMaskOption = "off" | FaceCoverAppearance | "skeleton";

/** A choice that hides something, i.e. everything but "off". */
export type FaceMaskStyle = Exclude<FaceMaskOption, "off">;

export const FACE_MASK_OPTIONS: readonly FaceMaskOption[] = ["off", "blur", "avatar", "solid", "skeleton"];

/** The face-cover appearance for an option, or null when no face detection is needed. */
export function toFaceCoverAppearance(option: FaceMaskOption): FaceCoverAppearance | null {
  return option === "off" || option === "skeleton" ? null : option;
}

const STORAGE_KEY = "ksl.faceMask";
const LAST_STYLE_KEY = "ksl.faceMask.lastStyle";
const CHANGE_EVENT = "ksl:face-mask-change";
// Fallback for browsers that block localStorage (e.g. some private modes).
let memoryValue: FaceMaskOption = "off";
let memoryLastStyle: FaceMaskStyle = "blur";

function isFaceMaskOption(value: unknown): value is FaceMaskOption {
  return typeof value === "string" && (FACE_MASK_OPTIONS as readonly string[]).includes(value);
}

function readPreference(): FaceMaskOption {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    return isFaceMaskOption(stored) ? stored : "off";
  } catch {
    return memoryValue;
  }
}

/** The style to restore when the mask is switched back on. */
function readLastStyle(): FaceMaskStyle {
  try {
    const stored = window.localStorage.getItem(LAST_STYLE_KEY);
    return isFaceMaskOption(stored) && stored !== "off" ? stored : memoryLastStyle;
  } catch {
    return memoryLastStyle;
  }
}

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

/** Face mask choice shared by every camera panel, remembered across visits. */
export function useFaceMaskPreference() {
  const mask = useSyncExternalStore(subscribe, readPreference, () => "off" as const);

  const setMask = useCallback((next: FaceMaskOption) => {
    // Leaving a style (or picking one) records it, so the switch can restore it.
    const current = readPreference();
    const style = next !== "off" ? next : current !== "off" ? current : null;
    if (style) memoryLastStyle = style;
    memoryValue = next;
    try {
      if (style) window.localStorage.setItem(LAST_STYLE_KEY, style);
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Storage blocked: memoryValue keeps the choice for this page session.
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  const setEnabled = useCallback(
    (enabled: boolean) => setMask(enabled ? readLastStyle() : "off"),
    [setMask],
  );

  return [mask, setMask, setEnabled] as const;
}
