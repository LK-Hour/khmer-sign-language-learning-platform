import { expect, it } from "vitest";
import { assignHands } from "./useWordDetectionLandmarker";

const at = (x: number) => ({ x, y: 0.5, z: 0, visibility: 1 });
const hand = (x: number) => Array.from({ length: 21 }, () => at(x));
// Camera's own view of someone facing it: their right wrist (16) is on the image's left.
const pose = Array.from({ length: 33 }, (_, i) => at(i === 15 ? 0.7 : i === 16 ? 0.3 : 0.5));
const right = hand(0.3);
const left = hand(0.7);

it.each([["with a pose", pose], ["without a pose", []]])("puts each hand in its own slot %s", (_, p) => {
  expect(assignHands([right], p)).toEqual([[], right]);
  expect(assignHands([left], p)).toEqual([left, []]);
  expect(assignHands([right, left], p)).toEqual([left, right]);
});
