import { expect, test } from "bun:test";
import { createPlaybackController } from "../../src/core/playbackController.js";

const foreground = { visible: true, focused: true };
const blurred = { visible: true, focused: false };
const hidden = { visible: false, focused: true };

function createVideo(paused = false) {
  return {
    paused,
    played: { length: Number(!paused) },
    starts: 0,
    pause() {
      this.paused = true;
    },
    async play() {
      this.starts++;
      this.paused = false;
    },
  };
}

test("resume once on focus after blur, even with late media events", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  controller.sync(video, blurred);
  expect(video.paused).toBe(true);
  expect(controller.sync(video, foreground)).toBe(true);
  controller.sync(video, foreground);
  expect(video.starts).toBe(1);
  video.pause();
  controller.sync(video, blurred);
  controller.sync(video, foreground);
  expect(video.paused).toBe(true);
});

test("KDE desktop return requires both visibility and focus", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, hidden);
  expect(video.paused).toBe(true);
  controller.sync(video, blurred);
  controller.sync(video, hidden);
  expect(video.starts).toBe(0);
  controller.sync(video, foreground);
  expect(video.starts).toBe(1);
});

test("queued external play then pause revokes ownership in the background", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  video.play();
  video.pause();
  controller.sync(video, blurred, "pause");
  controller.sync(video, blurred, "play");
  controller.sync(video, blurred, "pause");
  controller.sync(video, foreground);
  expect(video.paused).toBe(true);
  expect(video.starts).toBe(1);
});

test("two rapid blurs retain ownership across delayed extension pauses", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  controller.sync(video, foreground);
  controller.sync(video, blurred);
  controller.sync(video, blurred, "pause");
  controller.sync(video, blurred, "play");
  controller.sync(video, blurred, "pause");
  expect(controller.sync(video, foreground)).toBe(true);
  expect(video.starts).toBe(2);
});

test("focus between external play and pause events preserves the manual pause", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  controller.sync(video, blurred, "pause");
  video.play();
  video.pause();
  controller.sync(video, blurred, "play");
  controller.sync(video, foreground);
  controller.sync(video, foreground, "pause");
  expect(video.paused).toBe(true);
  expect(video.starts).toBe(1);
});

test("ambiguous queued pause/play/pause favors staying paused", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  video.pause();
  video.play();
  controller.sync(video, blurred);
  // The browser exposes exactly the same state and event order here as
  // when the external play/pause happened after our pause instead.
  for (const eventType of ["pause", "play", "pause"]) {
    controller.sync(video, blurred, eventType);
  }
  controller.sync(video, foreground);
  expect(video.paused).toBe(true);
});

test("manual pause and never-started video remain independent of playing video", () => {
  const controller = createPlaybackController();
  const playing = createVideo();
  const manual = createVideo();
  const untouched = createVideo(true);
  manual.pause();
  for (const video of [playing, manual, untouched]) {
    controller.sync(video, blurred);
    controller.sync(video, foreground);
  }
  expect(playing.starts).toBe(1);
  expect(manual.starts).toBe(0);
  expect(untouched.starts).toBe(0);
});

test("pending first playback is stopped without claiming it, buffering retains ownership", () => {
  const controller = createPlaybackController();
  const pending = createVideo();
  pending.played.length = 0;
  const buffering = createVideo();
  for (const video of [pending, buffering]) {
    video.readyState = 1;
    controller.sync(video, hidden, "play");
    expect(video.paused).toBe(true);
    controller.sync(video, foreground);
  }
  expect(pending.starts).toBe(0);
  expect(buffering.starts).toBe(1);
});

test("disabled playback is untouched and re-enabling forgets previous ownership", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  controller.setEnabled(false);
  controller.sync(video, blurred, "pause");
  controller.sync(video, foreground);
  controller.setEnabled(true);
  controller.sync(video, foreground);
  expect(video.starts).toBe(0);
  controller.setEnabled(false);
  video.play();
  controller.sync(video, hidden);
  expect(video.paused).toBe(false);
  controller.setEnabled(true);
  controller.sync(video, hidden);
  expect(video.paused).toBe(true);
  controller.sync(video, hidden, "pause");
  controller.sync(video, foreground);
  expect(video.starts).toBe(2);
});

test("source reset, ended and failed media lose ownership", () => {
  for (const property of ["ended", "error", "reset"]) {
    const controller = createPlaybackController();
    const video = createVideo();
    controller.sync(video, blurred);
    if (property === "reset") {
      controller.forget(video);
    } else {
      video[property] = true;
      controller.sync(video, blurred);
      video[property] = false;
    }
    controller.sync(video, foreground);
    expect(video.starts).toBe(0);
  }
});

test("rejected play is handled once without a focus retry", async () => {
  const controller = createPlaybackController();
  const video = createVideo();
  video.play = async () => {
    video.starts++;
    throw new Error("Playback blocked");
  };
  controller.sync(video, blurred);
  controller.sync(video, foreground);
  await Promise.resolve();
  controller.sync(video, foreground);
  expect(video.starts).toBe(1);
});

test("a fresh source cannot inherit ownership before the reset event arrives", () => {
  const controller = createPlaybackController();
  const video = createVideo();
  controller.sync(video, blurred);
  video.played.length = 0;
  controller.sync(video, foreground);
  expect(video.starts).toBe(0);
});
