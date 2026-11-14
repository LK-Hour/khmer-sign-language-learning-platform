# Word prediction pipeline

The browser captures pose/hands at up to 30 fps and maintains the model's
30-frame, 258-value raw landmark format. Sequence resampling is lazy: overlays
do not build prediction payloads. A 100 ms sampling loop sends only when the
WebSocket is authenticated and has no outstanding request. Busy samples are
dropped; the next send reads the latest camera detection. No request queue is
kept in the browser.

Requests and responses carry `requestId` and `attemptId`. Resetting an attempt
invalidates its response without opening another slot until that response has
been drained. A 10-second timeout replaces the socket; callbacks from replaced
sockets are ignored. Deploy the backend protocol and `/lessons/{id}/learning`
endpoint before updating the frontend.

## Timing and accuracy

- Hand warmup: three 100 ms samples (previously ten).
- Captured result: at least two distinct responses spanning 300 ms, with the
  same label and confidence >= 70%. A changed label, No Action, low confidence,
  or a long sample gap resets stability. Missing hands stop new requests but do
  not invalidate responses to earlier hand-present samples.
- Live predictions appear before the captured result; a captured match enables
  Continue. Wrong confident results retain the existing retry behavior.
- These thresholds need camera validation on representative Khmer signs and
  slower devices; automated tests cannot establish recognition accuracy.

Browser Performance entries retain the latest sample for each stage:
`word-detection.landmarks`, `word-detection.prediction-round-trip`, and
`word-detection.progress-save`. The predictor hook also exposes `roundTripMs`
and server `processingMs` in `livePrediction`. Backend DEBUG logging for
`src.ml.word_predictor` separates feature construction from model inference.
The first inference includes lazy model initialization in `processingMs`.

Compare these timings on a warm session and a cold session before moving
MediaPipe into a worker or changing the model/backend runtime. No camera or
production latency benchmark is implied by the regression tests.

## Progress and recordings

Automatic completion and Continue share one save promise. A lesson is saved
only after successful confirmation; failure stays visible and Continue retries
with the successful confidence. Navigation prefetch begins after confirmation.
The learning endpoint returns lesson, chapter, unit and next lesson ID together,
without fetching every sibling's media/progress.

Recording and contribution upload do not disable Continue. Recordings own
cloned camera tracks, so an already agreed, successful contribution can finish
its four seconds after client-side navigation. Tracks are stopped when finished.
Without donation consent, no MediaRecorder is constructed and no donation tracks
are cloned. The webcam still runs for landmark recognition. Skipping, dismissing,
or not answering the permission dialog does not grant recording permission.
Agree grants consent for the current lesson; Remember my choice persists it.
With one-lesson consent, a qualifying clip is offered for review before upload,
and leaving cancels/discards it. This background work lasts only
within the open browser tab; closing/reloading the tab does not guarantee upload.
A retry cancels its old recording and starts a separate session.

Recording and prediction are joined in either completion order. A finished clip
waits in memory for the current attempt's confirmed matching prediction; a confirmed
prediction waits for the recording's full duration. Each attempt handles at most
one clip. Reset, retry, or leaving an unqualified attempt releases the waiting clip;
it is never paired with another lesson or attempt. Failed foreground uploads keep
the clip in the preview for explicit retry without recording again.

## Verification

From `frontend`: `npm test -- src/features/word-detection`.
From `backend`: `venv/bin/python -m pytest tests/test_word_prediction_pipeline.py tests/test_word_features.py tests/test_label_match_filter.py -q`.

Manual checks: hold a correct sign, try an incorrect sign, remove the hand,
retry during a pending prediction, throttle the network, fail a progress save,
and Continue during an agreed recording. Check that the result stays fresh,
failed saving never navigates, and no donation changes the next lesson's state.
