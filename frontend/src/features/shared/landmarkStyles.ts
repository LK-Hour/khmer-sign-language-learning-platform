import { KslPalette } from "@/theme/theme";

/** Drawing options for the landmarks overlaid on every camera feed. */

export const HAND_CONNECTOR_STYLE = {
  color: KslPalette.landmark.hand,
  lineWidth: 1.5,
};

export const HAND_POINT_STYLE = {
  color: KslPalette.landmark.point,
  fillColor: KslPalette.landmark.hand,
  lineWidth: 1,
  radius: 2,
};

export const POSE_CONNECTOR_STYLE = {
  color: KslPalette.landmark.pose,
  lineWidth: 2,
};

export const POSE_POINT_STYLE = {
  color: KslPalette.landmark.point,
  fillColor: KslPalette.landmark.pose,
  lineWidth: 1,
  radius: 2.5,
};
