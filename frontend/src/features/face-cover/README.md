# Camera privacy (face cover)

Learners can hide their face or their whole camera image in the finger-spelling
and word-detection lesson practice steps. It changes only the on-screen
preview; it does not modify camera tracks, recognition inputs, recordings, or
uploads. No additional npm packages are required.

## Options

Learners open the ⋮ button in the camera's top-right corner (tooltip:
"Privacy") and pick from the menu. The "Face cover" switch at the
top turns the cover off (the normal preview) or back on with the last used
style (blur the first time). Choosing a style also turns it on.

| Option | Effect |
| --- | --- |
| None selected (default) | Normal camera preview |
| Blur | Translucent blur over the face outline, feathered at the edges |
| Avatar | Gradient cartoon face that follows the face outline and head tilt |
| Solid cover | Opaque fill over the face outline |
| Skeleton only | Hides the whole image; only the hand/pose tracking lines remain |

The choice is saved in localStorage (`ksl.faceMask`) and shared by every open
camera panel.

## Files

- `useFaceMaskPreference.ts`: the saved choice (`FaceMaskOption`) and
  `toFaceCoverAppearance`, which maps it to a face-cover appearance (or `null`
  when no face detection is needed).
- `FaceMaskPicker.tsx`: the ⋮ button and its menu, positioned absolutely at the
  top-right of the camera container (`zIndex: 3`).
- `FaceMaskLayers.tsx`: drawn inside the camera frame: the plain cover for
  Skeleton only and a small status pill while the face detector is loading,
  searching, or unavailable.
- `FaceCoverOverlay.tsx`: the face detector and drawing canvas.

## Using it in a camera panel

`FingerSpellingCameraPanel` and `WordDetectionCameraPanel` take
`showFaceMask`, which renders the overlay, the layers and the ⋮ menu inside the
camera frame. Inside a panel:

```tsx
<FaceCoverOverlay
  videoRef={videoRef}
  enabled={appearance !== null}
  appearance={appearance ?? undefined}
  onStatusChange={setStatus}
/>
<FaceMaskLayers value={faceMask} status={status} />
<FaceMaskPicker />
```

Layer order: face cover `zIndex: 1`, landmark canvas `zIndex: 2` (so tracking
lines stay visible), status text `zIndex: 2`, menu button `zIndex: 3`.

`FaceCoverOverlay` props:

| Prop | Default | Purpose |
| --- | --- | --- |
| `videoRef` | required | Existing webcam video element |
| `enabled` | `true` | Show the cover and run detection; false releases the detector |
| `mirrored` | `true` | Match the video's horizontal mirror transform |
| `appearance` | `"solid"` | `"solid"`, `"blur"`, or `"avatar"` |
| `objectFit` | `"cover"` | Match the video's `cover` or `contain` sizing |
| `onStatusChange` | none | Receives `disabled`, `loading`, `searching`, `tracking`, or `error` |

The video and overlay must fill the same positioned container and use centered
`object-position`. The overlay does not own or stop the camera stream. Disabled
instances do not load MediaPipe.

## Implementation and limits

- Tracks faces locally using MediaPipe FaceLandmarker. The cover follows the 36
  outer mesh landmarks around the forehead, cheeks, and chin, with a 3% edge
  margin. Tracks up to two faces; all returned outlines are covered.
- Only face regions are painted. While loading, when no face is detected, or on
  a detector error, the camera stays visible and a small status pill is shown at
  the top. Switching the cover off and on retries an error.
- Fast head movement: each face is kept as a track matched by nearest center.
  If a face is missed (motion blur, a quick turn), its last outline is held for
  `HOLD_MS` (800 ms), moved along its recent velocity (up to 150 ms ahead) and
  enlarged as it ages. Fast-moving faces also get a wider margin because the
  mesh trails the head by about one frame. Presence/tracking confidence is set
  to 0.4/0.3 so MediaPipe keeps tracking instead of falling back to detection.
- Blur strength scales with face size. Switching appearance does not reload the
  landmarker. The avatar's smile is decorative, not expression tracking.
- Checks new video frames at up to 30 fps on the main thread, alongside the
  hand/pose detectors.
- A detector can miss faces, particularly in profile, under occlusion, or with
  fast movement. This is a display effect, not an anonymity guarantee. Hands in
  the covered region are also visually hidden (their tracking lines are not).
- MediaPipe WASM is loaded from the project's pinned jsDelivr version
  (`0.10.21`); first use requires network access. Webcam frames are not sent to
  the CDN. On first use MediaPipe logs "INFO: Created TensorFlow Lite XNNPACK
  delegate for CPU" through `console.error`; it is informational, and the Next.js
  dev overlay shows it as an error.

The bundled `public/models/face_landmarker.task` comes from
[Google's model storage](https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task)
([model listing](https://ai.google.dev/edge/mediapipe/solutions/vision/face_landmarker#models)).
