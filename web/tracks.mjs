import { computeSignals, createActivity } from "./signals.mjs";

export const FRAME_RATE = 60;

export function parseTrack(jsonlText) {
  return jsonlText.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

// Plays recorded features through computeSignals at FRAME_RATE. step(i, pointer) returns the signals
// for frame i; stepping back to an earlier frame starts the clock and the activity again.
export function createTrackPlayer(features, patch) {
  let activity = createActivity();
  let prev = null;
  let last = -1;
  return {
    length: features.length,
    input(i) {
      activity.input(i / FRAME_RATE);
    },
    step(i, pointer = { x: -1, y: -1 }) {
      if (i < last) {
        activity = createActivity();
        prev = null;
      }
      last = i;
      const time = i / FRAME_RATE;
      prev = computeSignals(features[i], patch, { time, active: activity.activeAt(time, features[i]), pointerX: pointer.x, pointerY: pointer.y }, prev);
      return prev;
    },
  };
}

export function playTrack(features, patch) {
  const player = createTrackPlayer(features, patch);
  return features.map((_, i) => player.step(i));
}
