import { settingsDefaults } from "../../src/shared/settings.js";
import { expect, test } from "bun:test";
import { attachYouTube } from "../../src/content/youtubeAdapter.js";

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(listener);
    },
    emit(type, properties = {}) {
      const event = {
        type, target: this, timeStamp: 0, button: 0, isTrusted: true,
        preventDefault() { this.cancelled = true; },
        stopImmediatePropagation() { this.stopped = true; },
        ...properties,
      };
      for (const listener of listeners.get(type) ?? []) {
        listener(event);
        if (event.stopped) {
          break;
        }
      }
      return event;
    },
  };
}

function makeVideo() {
  return {
    ...eventTarget(),
    paused: false,
    isConnected: true,
    played: { length: 1 },
    matches: (selector) => selector === "video",
    closest(selector) {
      if (selector.startsWith("video") || this.preview || (this.inactive && selector.includes("ytd-reel"))) {
        return this;
      }
      return null;
    },
    pause() { this.paused = true; },
    async play() { this.paused = false; },
  };
}

function setup(updateToolbar, isActiveTab) {
  const video = makeVideo();
  const videos = [video];
  const document = {
    ...eventTarget(),
    focused: true,
    hidden: false,
    hasFocus() { return this.focused; },
    querySelector: () => videos.find((candidate) => candidate.isConnected && !candidate.inactive),
    querySelectorAll: () => videos,
  };
  const page = {
    location: new URL("https://www.youtube.com/watch?v=track"),
    performance: { now: () => 10 },
    ...eventTarget(),
    document,
    MutationObserver: class {
      constructor(callback) { page.observe = callback; }
      observe() {}
    },
  };
  const adapter = attachYouTube(page, updateToolbar, isActiveTab);
  let settings = settingsDefaults;
  adapter.setSettings(settings);
  function configure(changes) {
    settings = { ...settings, ...changes };
    return adapter.setSettings(settings);
  }
  function setEnabled(enabled) {
    return configure({ enabled });
  }
  function focus(focused) {
    document.focused = focused;
    if (focused) {
      page.emit("focus", { timeStamp: 10 });
      return;
    }
    page.emit("blur");
  }
  function visibility(hidden) {
    document.hidden = hidden;
    document.emit("visibilitychange");
  }
  function add(newVideo) {
    videos.push(newVideo);
    page.observe([{ removedNodes: [], addedNodes: [{ querySelectorAll: () => [newVideo] }] }]);
  }
  return { page, video, focus, visibility, add, configure, setEnabled, ...adapter };
}

test("KDE return and child element focus cannot restart video without window focus", () => {
  const { page, video, visibility, focus } = setup();
  focus(false);
  expect(video.paused).toBe(true);
  video.emit("pause");
  visibility(true);
  visibility(false);
  page.emit("focus", { target: video });
  expect(video.paused).toBe(true);
  focus(true);
  expect(video.paused).toBe(false);
});

test("returning to a different Short does not start the previous one", () => {
  const { page, video, focus } = setup();
  focus(false);
  video.inactive = true;
  page.observe([{ type: "attributes", target: { querySelectorAll: () => [video] } }]);
  focus(true);
  expect(video.paused).toBe(true);
});

test("quick and held focusing clicks play immediately, a second click toggles normally", () => {
  for (const duration of [10, 400]) {
    const { page, video, focus } = setup();
    const container = {
      closest(selector) {
        if (selector.includes(".html5-video-container")) {
          return this;
        }
        return null;
      },
      querySelectorAll: () => [video],
    };
    page.addEventListener("click", () => video.pause());
    focus(false);
    focus(true);
    expect(video.paused).toBe(false);
    page.emit("pointerdown", { target: container, timeStamp: 20 });
    const first = page.emit("click", { target: container, timeStamp: 20 + duration });
    expect(first.cancelled).toBe(true);
    expect(video.paused).toBe(false);
    page.emit("pointerdown", { target: video, timeStamp: 21 + duration });
    page.emit("click", { target: video });
    expect(video.paused).toBe(true);
    focus(false);
    focus(true);
    expect(video.paused).toBe(true);
  }
});

test("only a video resumed on focus consumes its click, including press before focus", () => {
  const { page, video, focus } = setup();
  focus(false);
  page.emit("pointerdown", { target: video });
  focus(true);
  expect(page.emit("click", { target: video }).stopped).toBe(true);
  video.pause();
  focus(false);
  focus(true);
  page.emit("pointerdown", { target: video, timeStamp: 15 });
  expect(page.emit("click", { target: video }).stopped).toBeUndefined();
});

test("live disable clears pending click and stops intervention until re-enabled", () => {
  const { page, video, focus, setEnabled } = setup();
  focus(false);
  focus(true);
  page.emit("pointerdown", { target: video, timeStamp: 20 });
  setEnabled(false);
  expect(page.emit("click", { target: video }).stopped).toBeUndefined();
  focus(false);
  video.emit("play");
  expect(video.paused).toBe(false);
  setEnabled(true);
  expect(video.paused).toBe(true);
});

test("SPA and dynamic players attach without markers, previews and reset sources stay untouched", () => {
  const { page, video, focus, add } = setup();
  const keys = Object.keys(video);
  const shorts = makeVideo();
  const preview = makeVideo();
  preview.preview = true;
  focus(false);
  add(shorts);
  add(preview);
  page.document.emit("yt-navigate-finish");
  expect(shorts.paused).toBe(true);
  expect(preview.paused).toBe(false);
  shorts.emit("emptied");
  focus(true);
  expect(shorts.paused).toBe(true);
  expect(Object.keys(video)).toEqual(keys);
});

test("a container click finds the resumed player behind a paused sibling", () => {
  const { page, video, focus, add } = setup();
  const sibling = makeVideo();
  sibling.pause();
  add(sibling);
  const container = {
    closest(selector) {
      if (selector.includes("container")) {
        return this;
      }
      return null;
    },
    querySelectorAll: () => [sibling, video],
  };
  focus(false);
  focus(true);
  page.emit("pointerdown", { target: container, timeStamp: 20 });
  expect(page.emit("click", { target: container }).stopped).toBe(true);
  expect(sibling.paused).toBe(true);
});

test("synthetic focus and blur do not change playback", () => {
  const { page, video, focus } = setup();
  page.emit("blur", { isTrusted: false });
  expect(video.paused).toBe(false);
  focus(false);
  page.document.focused = true;
  page.emit("focus", { isTrusted: false });
  expect(video.paused).toBe(true);
});

test("only trusted cancellation interrupts a focusing click", () => {
  for (const isTrusted of [true, false]) {
    const { page, video, focus } = setup();
    focus(false);
    video.emit("pause");
    video.emit("pause", { isTrusted: false });
    video.emit("emptied", { isTrusted: false });
    focus(true);
    expect(video.paused).toBe(false);
    page.emit("pointerdown", { target: video, timeStamp: 15 });
    page.emit("pointercancel", { isTrusted });
    expect(Boolean(page.emit("click", { target: video }).stopped)).toBe(!isTrusted);
  }
});

test("Firefox can deliver a press timestamped before the focus handler", () => {
  const { page, video, focus } = setup();
  focus(false);
  focus(true);
  page.performance.now = () => 18;
  page.emit("pointerdown", { target: video, timeStamp: 3 });
  expect(page.emit("click", { target: video }).stopped).toBe(true);
});

test("a timely focusing press stays protected when its handler is delayed", () => {
  const { page, video, focus } = setup();
  focus(false);
  focus(true);
  page.performance.now = () => 120;
  page.emit("pointerdown", { target: video, timeStamp: 15 });
  expect(page.emit("click", { target: video }).stopped).toBe(true);
});

test("a small Firefox timestamp inversion survives a long dispatch delay", () => {
  const { page, video, focus } = setup();
  focus(false);
  focus(true);
  page.performance.now = () => 110;
  page.emit("pointerdown", { target: video, timeStamp: 5 });
  expect(page.emit("click", { target: video }).stopped).toBe(true);
});

test("a later intentional press survives batched event delivery", () => {
  const { page, video, focus } = setup();
  page.performance.now = () => 210;
  focus(false);
  focus(true);
  page.emit("pointerdown", { target: video, timeStamp: 200 });
  expect(page.emit("click", { target: video }).stopped).toBeUndefined();
});

test("allowing the current video undoes popup blur, leaves other players and tabs alone", () => {
  const tab = setup();
  const otherTab = setup();
  const otherPlayer = makeVideo();
  tab.add(otherPlayer);
  tab.focus(false);
  expect(tab.video.paused).toBe(true);
  expect(tab.videoPreference({ videoId: "track", allowed: true })).toEqual({ videoId: "track", allowed: true });
  expect(tab.video.paused).toBe(false);
  expect(otherPlayer.paused).toBe(true);
  tab.video.emit("pause");
  tab.video.emit("play");
  tab.visibility(true);
  otherTab.focus(false);
  expect(otherTab.video.paused).toBe(true);
  expect(tab.video.paused).toBe(false);
  tab.visibility(false);
  tab.focus(true);
  tab.page.emit("pointerdown", { target: tab.video, timeStamp: 20 });
  expect(tab.page.emit("click", { target: tab.video }).stopped).toBeUndefined();
  tab.focus(false);
  tab.videoPreference({ videoId: "track", allowed: false });
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
});

test("allowing background playback never starts manually paused or untouched media", () => {
  for (const playedLength of [0, 1]) {
    const tab = setup();
    tab.video.played.length = playedLength;
    tab.video.pause();
    tab.focus(false);
    tab.videoPreference({ videoId: "track", allowed: true });
    tab.focus(true);
    expect(tab.video.paused).toBe(true);
  }
});

test("the same video keeps its exception across timestamp changes and player replacement", () => {
  const tab = setup();
  tab.videoPreference({ videoId: "track", allowed: true });
  tab.page.location.search = "?list=mix&v=track&t=12";
  tab.page.document.emit("yt-navigate-finish");
  tab.video.isConnected = false;
  const replacement = makeVideo();
  tab.add(replacement);
  tab.focus(false);
  expect(replacement.paused).toBe(false);
  tab.page.location.search = "?v=next&list=mix";
  tab.page.document.emit("yt-navigate-finish");
  expect(replacement.paused).toBe(true);
  expect(tab.videoPreference({ videoId: "track", allowed: true })).toBeNull();
  tab.page.location.search = "?v=track";
  tab.page.emit("popstate");
  expect(tab.videoPreference().allowed).toBe(false);
});

test("exceptions expire on navigation even when the global feature is disabled", () => {
  const tab = setup();
  tab.videoPreference({ videoId: "track", allowed: true });
  tab.setEnabled(false);
  tab.page.location = new URL("https://www.youtube.com/");
  tab.page.document.emit("yt-navigate-finish");
  expect(tab.videoPreference()).toBeNull();
  tab.page.location = new URL("https://www.youtube.com/watch?v=track");
  tab.setEnabled(true);
  tab.focus(false);
  expect(tab.video.paused).toBe(true);
});

test("autoplay on a reused element pauses even before the navigation event", () => {
  const tab = setup();
  tab.videoPreference({ videoId: "track", allowed: true });
  tab.visibility(true);
  expect(tab.video.paused).toBe(false);
  tab.page.location.search = "?v=next";
  tab.video.emit("play");
  expect(tab.video.paused).toBe(true);
  expect(tab.videoPreference()).toEqual({ videoId: "next", allowed: false });
});

test("Shorts and live videos use their path ID and clear the exception on page exit", () => {
  for (const path of ["shorts", "live"]) {
    const tab = setup();
    tab.page.location = new URL(`https://www.youtube.com/${path}/clip`);
    expect(tab.videoPreference()).toEqual({ videoId: "clip", allowed: false });
    tab.videoPreference({ videoId: "clip", allowed: true });
    tab.focus(false);
    expect(tab.video.paused).toBe(false);
    tab.page.emit("pagehide");
    expect(tab.videoPreference().allowed).toBe(false);
  }
});

test("exception toolbar takes priority across toggles, then follows the global setting", () => {
  const updates = [];
  const tab = setup((state) => updates.push(state));
  tab.videoPreference({ videoId: "track", allowed: true });
  tab.setEnabled(false);
  tab.setEnabled(true);
  tab.setEnabled(false);
  expect(updates).toEqual([{ enabled: true, showBadges: true, allowed: true }]);
  tab.videoPreference({ videoId: "track", allowed: false });
  expect(updates.at(-1)).toEqual({ enabled: false, showBadges: true, allowed: false });
  tab.setEnabled(true);
  expect(updates.at(-1)).toEqual({ enabled: true, showBadges: true, allowed: false });
});

test("navigation, autoplay and page exit clear only the excepted video's indicator", () => {
  for (const change of ["history", "autoplay", "exit"]) {
    const updates = [];
    const tab = setup((state) => updates.push(state));
    tab.videoPreference({ videoId: "track", allowed: true });
    tab.page.location.search = "?v=next";
    if (change === "history") {
      tab.setEnabled(false);
      tab.page.document.emit("yt-navigate-finish");
    }
    if (change === "autoplay") {
      tab.video.emit("play");
    }
    if (change === "exit") {
      tab.page.emit("pagehide");
    }
    expect(updates).toEqual([
      { enabled: true, showBadges: true, allowed: true },
      { enabled: change !== "history", showBadges: true, allowed: false },
    ]);
  }
});

test("pause triggers are independent even when tab changes fire blur first", async () => {
  for (const pauseOnTabSwitch of [true, false]) {
    for (const pauseOnWindowBlur of [true, false]) {
      for (const selected of [true, false]) {
        const tab = setup(undefined, async () => selected);
        await tab.configure({ pauseOnTabSwitch, pauseOnWindowBlur });
        tab.focus(false);
        tab.visibility(true);
        await Promise.resolve();
        let shouldPause = pauseOnTabSwitch;
        if (selected) {
          shouldPause = pauseOnWindowBlur;
        }
        expect(tab.video.paused).toBe(shouldPause);
        tab.visibility(false);
        tab.focus(true);
        expect(tab.video.paused).toBe(false);
      }
    }
  }
});

test("a delayed tab lookup cannot pause after refocus or change a newer decision", async () => {
  const requests = [];
  const tab = setup(undefined, () => new Promise((resolve) => requests.push(resolve)));
  await tab.configure({ pauseOnWindowBlur: false });
  tab.focus(false);
  tab.visibility(true);
  requests[1](false);
  await Promise.resolve();
  expect(tab.video.paused).toBe(true);
  tab.visibility(false);
  requests[2](true);
  await Promise.resolve();
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  requests[0](false);
  await Promise.resolve();
  expect(tab.video.paused).toBe(false);
});

test("live pause trigger changes affect background playback without resuming unfocused media", async () => {
  const tab = setup(undefined, async () => true);
  await tab.configure({ pauseOnWindowBlur: false });
  tab.focus(false);
  await Promise.resolve();
  expect(tab.video.paused).toBe(false);
  await tab.configure({ pauseOnWindowBlur: true });
  expect(tab.video.paused).toBe(true);
  await tab.configure({ pauseOnWindowBlur: false });
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
});

test("turning resume off leaves the video paused and consumes the pending resume on return", () => {
  const tab = setup();
  tab.focus(false);
  tab.configure({ resumeOnReturn: false });
  tab.focus(true);
  expect(tab.video.paused).toBe(true);
  tab.configure({ resumeOnReturn: true });
  tab.focus(false);
  tab.focus(true);
  expect(tab.video.paused).toBe(true);
  tab.video.play();
  tab.focus(false);
  tab.configure({ resumeOnReturn: false });
  tab.videoPreference({ videoId: "track", allowed: true });
  expect(tab.video.paused).toBe(false);
});

test("manual pauses survive background play attempts until the user plays again", () => {
  const tab = setup();
  tab.video.pause();
  tab.video.emit("pause");
  tab.focus(false);
  tab.visibility(true);
  tab.video.play();
  tab.video.emit("play");
  expect(tab.video.paused).toBe(true);
  tab.video.emit("pause");
  tab.visibility(false);
  tab.focus(true);
  expect(tab.video.paused).toBe(true);
  tab.video.play();
  tab.video.emit("play");
  tab.focus(false);
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
});

test("opting out resumes observed manual pauses only after an enabled trigger and full return", async () => {
  const tab = setup(undefined, async () => !tab.page.document.hidden);
  await tab.configure({ keepManualPauses: false, pauseOnWindowBlur: false });
  tab.video.pause();
  tab.video.emit("pause");
  tab.focus(false);
  await Promise.resolve();
  tab.focus(true);
  expect(tab.video.paused).toBe(true);
  tab.visibility(true);
  await Promise.resolve();
  tab.focus(false);
  tab.visibility(false);
  await Promise.resolve();
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
});

test.each([
  ["restoring manual pause protection", (tab) => tab.configure({ keepManualPauses: true })],
  ["disabling automatic resume", (tab) => tab.configure({ resumeOnReturn: false })],
  ["granting an exception", (tab) => tab.videoPreference({ videoId: "track", allowed: true })],
  ["disabling and re-enabling", (tab) => {
    tab.setEnabled(false);
    tab.setEnabled(true);
  }],
  ["emptying the player", (tab) => tab.video.emit("emptied")],
  ["loading fresh media", (tab) => { tab.video.played.length = 0; }],
])("%s prevents a pending manual resume", (description, change) => {
  const tab = setup();
  tab.configure({ keepManualPauses: false });
  tab.video.pause();
  tab.video.emit("pause");
  tab.focus(false);
  change(tab);
  expect(tab.video.paused).toBe(true);
  tab.focus(true);
  expect(tab.video.paused).toBe(true);
});

test("a disabled click guard lets YouTube receive the focusing click after auto-resume", () => {
  const tab = setup();
  tab.configure({ protectFocusClick: false });
  tab.focus(false);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
  tab.page.emit("pointerdown", { target: tab.video, timeStamp: 12 });
  expect(tab.page.emit("click", { target: tab.video }).stopped).toBeUndefined();
});

test("badge preferences refresh tab overrides without changing the exception", () => {
  const updates = [];
  const tab = setup((state) => updates.push(state));
  tab.videoPreference({ videoId: "track", allowed: true });
  tab.configure({ showBadges: false });
  expect(updates.at(-1)).toEqual({ enabled: true, allowed: true, showBadges: false });
  tab.focus(false);
  expect(tab.video.paused).toBe(false);
});
