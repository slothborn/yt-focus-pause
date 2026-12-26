import { settingsDefaults } from "../../src/shared/settings.js";
import { expect, test } from "bun:test";
import { attachYouTube } from "../../src/content/youtubeAdapter.js";

function defaultDetail(type) {
  if (type === "dblclick") {
    return 2;
  }
  return 1;
}

function eventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, listener) {
      if (!listeners.has(type)) {
        listeners.set(type, []);
      }
      listeners.get(type).push(listener);
    },
    removeEventListener(type, listener) {
      const registered = listeners.get(type);
      if (!registered) {
        return;
      }
      const index = registered.indexOf(listener);
      if (index !== -1) {
        registered.splice(index, 1);
      }
    },
    emit(type, properties = {}) {
      const event = {
        type, target: this, timeStamp: 0, button: 0, detail: defaultDetail(type), isTrusted: true,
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

function makeStyle(initial = {}) {
  const values = new Map(Object.entries(initial));
  const priorities = new Map();
  return {
    setProperty(name, value, priority = "") {
      values.set(name, value);
      priorities.set(name, priority);
    },
    getPropertyValue(name) { return values.get(name) ?? ""; },
    getPropertyPriority(name) { return priorities.get(name) ?? ""; },
    removeProperty(name) {
      const value = values.get(name) ?? "";
      values.delete(name);
      priorities.delete(name);
      return value;
    },
  };
}

function makeVideo() {
  const calls = [];
  const player = {
    adShowing: false,
    children: [],
    classList: {
      contains(name) {
        return player.adShowing && (name === "ad-showing" || name === "ad-interrupting");
      },
    },
    append(element) {
      this.children.push(element);
      element.parent = this;
    },
    querySelector(selector) {
      return selector === ".ytp-bezel" ? this.bezel : null;
    },
    querySelectorAll() {
      return this.panels;
    },
    panels: [],
  };
  const wrapper = { style: makeStyle() };
  player.bezelWrapper = wrapper;
  player.bezel = {
    visible: false,
    style: makeStyle(),
    classList: {
      contains(name) { return name === "ytp-bezel"; },
    },
    parentElement: wrapper,
    getClientRects() {
      return this.visible ? [{}] : [];
    },
    closest(selector) {
      return selector === ".html5-video-player" ? player : null;
    },
    getAnimations() {
      return this.animations;
    },
    animations: [{
      animationName: "ytp-delhi-modern-bezel-fadeout",
      currentTime: 0,
      effect: {
        getKeyframes() {
          return [
            { opacity: "0", offset: 0 },
            { opacity: "1", offset: 0.25 },
            { opacity: "1", offset: 0.75 },
            { opacity: "0", offset: 1 },
          ];
        },
        getComputedTiming() {
          return { duration: 1000, delay: 0 };
        },
      },
    }],
  };
  return {
    ...eventTarget(),
    paused: false,
    isConnected: true,
    played: { length: 1 },
    player,
    calls,
    matches: (selector) => selector === "video",
    closest(selector) {
      if (selector === ".html5-video-player") {
        return this.player;
      }
      if (selector.startsWith("video") || this.preview || (this.inactive && selector.includes("ytd-reel"))) {
        return this;
      }
      return null;
    },
    pause() {
      this.paused = true;
      this.calls.push("pause");
    },
    async play() {
      this.paused = false;
      this.calls.push("play");
    },
  };
}

function setup(updateToolbar, isActiveTab) {
  const video = makeVideo();
  const videos = [video];
  const document = {
    ...eventTarget(),
    focused: true,
    hidden: false,
    activeElement: null,
    hasFocus() { return this.focused; },
    createElementNS(namespace, tagName) {
      return this.createElement(tagName);
    },
    createElement(tagName) {
      return {
        tagName,
        style: { cssText: "" },
        attributes: {},
        children: [],
        removed: false,
        setAttribute(name, value) {
          this.attributes[name] = value;
        },
        append(child) {
          this.children.push(child);
          child.parent = this;
        },
        remove() {
          this.removed = true;
          if (!this.parent) {
            return;
          }
          const index = this.parent.children.indexOf(this);
          if (index !== -1) {
            this.parent.children.splice(index, 1);
          }
          this.parent = null;
        },
        animate(keyframes, options) {
          const animation = {
            keyframes,
            options,
            canceled: false,
            cancel() { this.canceled = true; },
            finish() { this.onfinish?.(); },
          };
          this.animation = animation;
          return animation;
        },
      };
    },
    querySelector: () => videos.find((candidate) => candidate.isConnected && !candidate.inactive),
    querySelectorAll: () => videos,
  };
  const timers = [];
  const page = {
    location: new URL("https://www.youtube.com/watch?v=track"),
    performance: { now: () => 10 },
    ...eventTarget(),
    document,
    MutationObserver: class {
      constructor(callback) { page.observe = callback; }
      observe() {}
    },
    setTimeout(callback, delay) {
      timers.push({ callback, delay, cancelled: false });
      return timers.length;
    },
    clearTimeout(id) {
      const timer = timers[id - 1];
      if (timer) {
        timer.cancelled = true;
      }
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
  return { page, video, timers, focus, visibility, add, configure, setEnabled, ...adapter };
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

test("instant playback starts off, follows settings live and respects the master switch", () => {
  const tab = setup();
  const native = tab.page.emit("click", { target: tab.video });
  expect(native.stopped).toBeUndefined();
  expect(native.cancelled).toBeUndefined();
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);

  tab.configure({ instantPlayPause: true });
  expect(tab.video.player.children).toEqual([]);
  const paused = tab.page.emit("click", { target: tab.video });
  expect(paused.stopped).toBe(true);
  expect(paused.cancelled).toBe(true);
  expect(tab.video.paused).toBe(true);
  expect(tab.video.calls).toEqual(["pause"]);

  const overlay = tab.video.player.children[0];
  expect(overlay.attributes["aria-hidden"]).toBe("true");
  expect(overlay.style.cssText).toContain("position:absolute");
  expect(overlay.style.cssText).toContain("pointer-events:none");
  expect(overlay.style.cssText).toContain("opacity:1");
  expect(overlay.children[0].tagName).toBe("svg");
  expect(overlay.children[0].attributes.viewBox).toBe("0 0 24 24");
  expect(overlay.children[0].children[0].attributes.d).toContain("M6 5h4v14H6z");
  expect(overlay.animation.keyframes[0]).toEqual({ opacity: 1, offset: 0 });
  expect(overlay.animation.keyframes[1]).toEqual({ opacity: 1, offset: 0.75 });
  expect(overlay.animation.keyframes[2]).toEqual({ opacity: 0, offset: 1 });
  expect(overlay.animation.options.duration).toBe(1000);
  expect(overlay.animation.options.fill).toBe("forwards");

  tab.setEnabled(false);
  expect(overlay.removed).toBe(true);
  expect(overlay.animation.canceled).toBe(true);
  expect(tab.video.player.children).toEqual([]);

  const ignored = tab.page.emit("click", { target: tab.video });
  expect(ignored.stopped).toBeUndefined();
  expect(tab.video.paused).toBe(true);
  expect(tab.video.calls).toEqual(["pause"]);

  tab.setEnabled(true);
  const played = tab.page.emit("click", { target: tab.video });
  expect(played.stopped).toBe(true);
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual(["pause", "play"]);
  const playOverlay = tab.video.player.children[0];
  expect(playOverlay.children[0].children[0].attributes.d).toContain("M8 5v14l11-7z");
});

test("instant playback ignores modified, secondary, touch and synthetic clicks", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const variants = [
    { button: 1 },
    { ctrlKey: true },
    { shiftKey: true },
    { altKey: true },
    { metaKey: true },
    { isTrusted: false },
    { sourceCapabilities: { firesTouchEvents: true } },
    { mozInputSource: 5 },
  ];
  for (const changes of variants) {
    const event = tab.page.emit("click", { target: tab.video, ...changes });
    expect(event.stopped).toBeUndefined();
    expect(event.cancelled).toBeUndefined();
  }
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);
});

test("instant playback leaves previews, inactive Shorts, ads and controls alone", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const preview = makeVideo();
  preview.preview = true;
  tab.add(preview);
  expect(tab.page.emit("click", { target: preview }).stopped).toBeUndefined();
  expect(preview.calls).toEqual([]);
  expect(preview.player.children).toEqual([]);

  const inactive = makeVideo();
  inactive.inactive = true;
  tab.add(inactive);
  expect(tab.page.emit("click", { target: inactive }).stopped).toBeUndefined();
  expect(inactive.calls).toEqual([]);
  expect(inactive.player.children).toEqual([]);

  tab.video.player.adShowing = true;
  expect(tab.page.emit("click", { target: tab.video }).stopped).toBeUndefined();
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);

  const control = { closest: () => null };
  expect(tab.page.emit("click", { target: control }).stopped).toBeUndefined();
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);
});

test("instant playback leaves open player panels to the page", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player.panels = [{ getClientRects: () => [{}] }];
  const event = tab.page.emit("click", { target: tab.video });
  expect(event.stopped).toBeUndefined();
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);
  tab.video.player.panels = [{ getClientRects: () => [] }];
  const hidden = tab.page.emit("click", { target: tab.video });
  expect(hidden.stopped).toBe(true);
  expect(tab.video.calls).toEqual(["pause"]);
  expect(tab.video.player.children.length).toBe(1);
});

test("instant playback works without player JavaScript methods", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  expect("showPlaybackIcon" in tab.video.player).toBe(false);
  const event = tab.page.emit("click", { target: tab.video });
  expect(event.stopped).toBe(true);
  expect(tab.video.paused).toBe(true);
  expect(tab.video.calls).toEqual(["pause"]);
  expect(tab.video.player.children.length).toBe(1);
});

test("instant playback ignores a missing player root without failing", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player = null;
  const event = tab.page.emit("click", { target: tab.video });
  expect(event.stopped).toBeUndefined();
  expect(event.cancelled).toBeUndefined();
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual([]);
});

test("the center feedback replaces itself on repeated clicks and cleans up after fading out", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("click", { target: tab.video });
  const first = tab.video.player.children[0];
  tab.page.emit("click", { target: tab.video });
  const second = tab.video.player.children[0];
  expect(second).not.toBe(first);
  expect(first.removed).toBe(true);
  expect(first.animation.canceled).toBe(true);
  expect(tab.video.player.children.length).toBe(1);
  expect(second.children[0].children[0].attributes.d).toContain("M8 5v14l11-7z");
  second.animation.finish();
  expect(second.removed).toBe(true);
  expect(tab.video.player.children).toEqual([]);
});

test("center feedback is removed on navigation, page exit and media reset", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("click", { target: tab.video });
  const navigation = tab.video.player.children[0];
  tab.page.document.emit("yt-navigate-finish");
  expect(navigation.removed).toBe(true);
  expect(tab.video.player.children).toEqual([]);

  tab.page.emit("click", { target: tab.video });
  const exit = tab.video.player.children[0];
  tab.page.emit("pagehide");
  expect(exit.removed).toBe(true);
  expect(tab.video.player.children).toEqual([]);

  tab.page.emit("click", { target: tab.video });
  const reset = tab.video.player.children[0];
  tab.video.emit("emptied");
  expect(reset.removed).toBe(true);
  expect(tab.video.player.children).toEqual([]);
});

test("two instant clicks restore playback and fullscreen still reaches the page", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  let fullscreen = 0;
  tab.page.addEventListener("dblclick", () => { fullscreen++; });
  const first = tab.page.emit("click", { target: tab.video, detail: 1 });
  const second = tab.page.emit("click", { target: tab.video, detail: 2 });
  expect(first.stopped).toBe(true);
  expect(second.stopped).toBe(true);
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual(["pause", "play"]);
  expect(tab.video.player.children.length).toBe(1);
  tab.page.emit("dblclick");
  expect(fullscreen).toBe(1);
});

test("the focus click guard prevents instant playback from toggling again", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.focus(false);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);
  tab.video.calls.length = 0;
  tab.page.emit("pointerdown", { target: tab.video, timeStamp: 20 });
  const event = tab.page.emit("click", { target: tab.video });
  expect(event.stopped).toBe(true);
  expect(tab.video.paused).toBe(false);
  expect(tab.video.calls).toEqual([]);
  expect(tab.video.player.children).toEqual([]);
});

test("instant playback handles active Shorts and live videos", () => {
  for (const path of ["shorts", "live"]) {
    const tab = setup();
    tab.page.location = new URL(`https://www.youtube.com/${path}/clip`);
    tab.configure({ instantPlayPause: true });
    const event = tab.page.emit("click", { target: tab.video });
    expect(event.stopped).toBe(true);
    expect(tab.video.paused).toBe(true);
    expect(tab.video.calls).toEqual(["pause"]);
    expect(tab.video.player.children.length).toBe(1);
  }
});

test("turning instant playback off restores the native click without changing the master switch", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.configure({ instantPlayPause: true });
  expect(tab.video.player.children).toEqual([]);
  tab.page.emit("click", { target: tab.video });
  const overlay = tab.video.player.children[0];
  tab.configure({ instantPlayPause: false });
  expect(overlay.removed).toBe(true);
  expect(tab.video.player.children).toEqual([]);
  const event = tab.page.emit("click", { target: tab.video });
  expect(event.stopped).toBeUndefined();
  expect(tab.video.paused).toBe(true);
  expect(tab.video.calls).toEqual(["pause"]);
});

test("playback keyboard shortcuts make the native center feedback immediate", () => {
  const variants = [
    ["k", "KeyK"],
    [" ", "Space"],
    ["MediaPlayPause", "MediaPlayPause"],
  ];
  for (const [key, code] of variants) {
    const tab = setup();
    tab.configure({ instantPlayPause: true });
    const keyEvent = tab.page.emit("keydown", { key, code, isTrusted: true, repeat: false });
    expect(keyEvent.cancelled).toBeUndefined();
    expect(keyEvent.stopped).toBeUndefined();
    tab.page.emit("animationstart", {
      target: tab.video.player.bezel,
      isTrusted: true,
      animationName: "ytp-delhi-modern-bezel-fadeout",
    });
    expect(tab.video.player.bezel.animations[0].currentTime).toBe(250);
  }
});

test("non-playback, stale, editable and ad keyboard feedback keeps the native fade", () => {
  let tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("keydown", { key: "m", code: "KeyM", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.document.activeElement = { tagName: "INPUT", isContentEditable: false };
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.performance.now = () => 1000;
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player.adShowing = true;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player.bezel.animations = [{
    animationName: "ytp-bezel-fadeout",
    currentTime: 0,
    effect: {
      getKeyframes() {
        return [{ opacity: "1", offset: 0 }, { opacity: "0", offset: 1 }];
      },
      getComputedTiming() {
        return { duration: 500, delay: 0 };
      },
    },
  }];
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);
});

test("native center feedback in other players is left alone", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const preview = makeVideo();
  preview.preview = true;
  tab.add(preview);
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: preview.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(preview.player.bezel.animations[0].currentTime).toBe(0);
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(250);
});

test("mixed keyboard and mouse keep a single center feedback", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  bezel.visible = true;
  wrapper.style.setProperty("opacity", "0.75");
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(0);

  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0.75");
  expect(bezel.animations[0].currentTime).toBe(250);
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0.75");
  expect(bezel.animations[0].currentTime).toBe(250);

  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(250);
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0.75");
});

test("touch and control pointer gestures do not adjust native feedback", () => {
  let tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("pointerdown", { target: tab.video, pointerType: "touch", button: 0, isTrusted: true });
  const touchClick = tab.page.emit("click", { target: tab.video });
  expect(touchClick.stopped).toBeUndefined();
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children).toEqual([]);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("pointerdown", { target: tab.video, pointerType: "touch", button: 0, isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  const control = { closest: () => null };
  tab.page.emit("pointerdown", { target: control, pointerType: "mouse", button: 0, isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);
});

test("native feedback stays native while the feature is disabled", () => {
  let tab = setup();
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.setEnabled(false);
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.page.emit("animationstart", {
    target: tab.video.player.bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.bezel.animations[0].currentTime).toBe(0);
});

test("disabling or navigating restores the hidden native feedback", () => {
  let tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player.bezel.visible = true;
  tab.page.emit("click", { target: tab.video });
  const wrapper = tab.video.player.bezelWrapper;
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  tab.setEnabled(false);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(tab.video.player.children).toEqual([]);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.player.bezel.visible = true;
  tab.page.emit("click", { target: tab.video });
  const secondWrapper = tab.video.player.bezelWrapper;
  expect(secondWrapper.style.getPropertyValue("opacity")).toBe("0");
  tab.page.document.emit("yt-navigate-finish");
  expect(secondWrapper.style.getPropertyValue("opacity")).toBe("");
  expect(tab.video.player.children).toEqual([]);
});

test("a delayed keyboard animation does not replace newer click feedback", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children.length).toBe(1);
  const overlay = tab.video.player.children[0];
  expect(overlay.children[0].children[0].attributes.d).toContain("M8 5v14l11-7z");

  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([overlay]);
  expect(overlay.children[0].children[0].attributes.d).toContain("M8 5v14l11-7z");
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(0);

  bezel.visible = false;
  overlay.animation.finish();
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
});

test("a later native gesture after a superseded keyboard animation is not hidden", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");

  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(tab.video.player.children).toEqual([]);
  expect(bezel.animations[0].currentTime).toBe(0);
});

function clickVideoTwice(tab) {
  for (const detail of [1, 2]) {
    tab.page.emit("pointerdown", {
      target: tab.video,
      pointerType: "mouse",
      button: 0,
      isTrusted: true,
    });
    tab.page.emit("click", { target: tab.video, detail });
  }
}

function doubleClickVideo(tab) {
  clickVideoTwice(tab);
  tab.page.emit("dblclick", { target: tab.video, isTrusted: true });
}

test("fullscreen double-click preserves a manually paused video", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.pause();
  doubleClickVideo(tab);
  expect(tab.video.paused).toBe(true);
  expect(tab.timers.some((timer) => timer.delay === 600)).toBe(true);

  tab.video.paused = false;
  tab.video.emit("play");
  expect(tab.video.paused).toBe(true);

  tab.video.paused = false;
  tab.page.document.emit("fullscreenchange");
  expect(tab.video.paused).toBe(true);

  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.video.paused = false;
  tab.video.emit("play");
  expect(tab.video.paused).toBe(false);
});

test("fullscreen double-click preserves a playing video", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  doubleClickVideo(tab);
  expect(tab.video.paused).toBe(false);

  tab.video.paused = true;
  tab.video.emit("pause");
  expect(tab.video.paused).toBe(false);

  tab.video.paused = true;
  tab.page.document.emit("fullscreenchange");
  expect(tab.video.paused).toBe(false);
});

test("fullscreen correction expires and ignores invalid click sequences", () => {
  let tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.pause();
  doubleClickVideo(tab);
  const guardTimer = tab.timers.find((timer) => timer.delay === 600 && !timer.cancelled);
  expect(guardTimer).toBeDefined();
  guardTimer.callback();
  tab.video.paused = false;
  tab.video.emit("play");
  expect(tab.video.paused).toBe(false);

  tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  const control = { closest: () => null };
  tab.page.emit("pointerdown", {
    target: control,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video, detail: 2 });
  tab.page.emit("dblclick", { target: tab.video, isTrusted: true });
  tab.video.paused = false;
  tab.page.document.emit("fullscreenchange");
  expect(tab.video.paused).toBe(false);
});

test("fullscreen correction is limited to the video that was double-clicked", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const preview = makeVideo();
  preview.preview = true;
  tab.add(preview);
  tab.video.pause();
  clickVideoTwice(tab);
  tab.page.emit("dblclick", { target: preview, isTrusted: true });
  tab.video.paused = false;
  tab.page.document.emit("fullscreenchange");
  expect(tab.video.paused).toBe(false);
});

test("emptying an unrelated video keeps the active click feedback", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const secondary = makeVideo();
  secondary.preview = true;
  tab.add(secondary);
  tab.video.player.bezel.visible = true;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);
  expect(tab.video.player.bezelWrapper.style.getPropertyValue("opacity")).toBe("0");

  secondary.emit("emptied");
  expect(tab.video.player.children.length).toBe(1);
  expect(tab.video.player.bezelWrapper.style.getPropertyValue("opacity")).toBe("0");

  tab.video.emit("emptied");
  expect(tab.video.player.children).toEqual([]);
  expect(tab.video.player.bezelWrapper.style.getPropertyValue("opacity")).toBe("");
});

test("emptying an unrelated video keeps the fullscreen correction", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const secondary = makeVideo();
  secondary.preview = true;
  tab.add(secondary);
  tab.video.pause();
  doubleClickVideo(tab);
  const guardTimer = tab.timers.find((timer) => timer.delay === 600 && !timer.cancelled);
  expect(guardTimer).toBeDefined();

  secondary.emit("emptied");
  expect(guardTimer.cancelled).toBe(false);
  tab.video.paused = false;
  tab.video.emit("play");
  expect(tab.video.paused).toBe(true);

  tab.video.emit("emptied");
  expect(guardTimer.cancelled).toBe(true);
  tab.video.paused = false;
  tab.video.emit("play");
  expect(tab.video.paused).toBe(false);
});

test("a protected refocus click pairs with the next click for fullscreen correction", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.focus(false);
  tab.focus(true);
  expect(tab.video.paused).toBe(false);

  tab.page.emit("pointerdown", { target: tab.video, timeStamp: 20 });
  tab.page.emit("click", { target: tab.video, detail: 1 });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children).toEqual([]);

  tab.page.emit("pointerdown", { target: tab.video, timeStamp: 30 });
  tab.page.emit("click", { target: tab.video, detail: 2 });
  expect(tab.video.paused).toBe(true);
  expect(tab.video.player.children.length).toBe(1);

  tab.page.emit("dblclick", { target: tab.video, isTrusted: true });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children).toEqual([]);
  expect(tab.timers.some((timer) => timer.delay === 600 && !timer.cancelled)).toBe(true);
});

test("a browser-recognized slow double-click still pairs", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video, detail: 1 });
  tab.page.performance.now = () => 1000;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video, detail: 2 });
  tab.page.emit("dblclick", { target: tab.video, isTrusted: true });
  expect(tab.video.paused).toBe(true);
  expect(tab.video.player.children).toEqual([]);
  expect(tab.timers.some((timer) => timer.delay === 600 && !timer.cancelled)).toBe(true);
});

test("independent detail-1 clicks stay independent even when close together", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  tab.video.pause();
  for (let index = 0; index < 2; index++) {
    tab.page.emit("pointerdown", {
      target: tab.video,
      pointerType: "mouse",
      button: 0,
      isTrusted: true,
    });
    tab.page.emit("click", { target: tab.video, detail: 1 });
  }
  expect(tab.video.paused).toBe(true);
  expect(tab.video.player.children.length).toBe(1);
  tab.page.emit("dblclick", { target: tab.video, isTrusted: true });
  expect(tab.video.player.children.length).toBe(1);
  expect(tab.timers.some((timer) => timer.delay === 600 && !timer.cancelled)).toBe(false);
});

test("a keyboard animation delayed past its window still yields to active click feedback", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children.length).toBe(1);
  const overlay = tab.video.player.children[0];

  tab.page.performance.now = () => 500;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([overlay]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("a much later click does not revive a stale keyboard action", () => {
  const tab = setup();
  tab.page.performance.now = () => 0;
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.performance.now = () => 1000;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children.length).toBe(1);

  tab.page.performance.now = () => 1200;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("a superseded key is not retained after its click feedback finishes", () => {
  const tab = setup();
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  const overlay = tab.video.player.children[0];
  overlay.animation.finish();
  expect(tab.video.player.children).toEqual([]);

  tab.page.performance.now = () => 500;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("a 300 ms replacement click supersedes delayed keyboard feedback", () => {
  const tab = setup();
  tab.page.performance.now = () => 0;
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.performance.now = () => 300;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.paused).toBe(false);
  expect(tab.video.player.children.length).toBe(1);
  const overlay = tab.video.player.children[0];

  tab.page.performance.now = () => 340;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([overlay]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("a superseded keyboard association ends with its replacement overlay", () => {
  const tab = setup();
  tab.page.performance.now = () => 0;
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.performance.now = () => 300;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  const firstOverlay = tab.video.player.children[0];
  firstOverlay.animation.finish();
  expect(tab.video.player.children).toEqual([]);

  tab.page.performance.now = () => 5000;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);

  tab.page.performance.now = () => 5100;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("a rapid replacement click keeps the keyboard association", () => {
  const tab = setup();
  tab.page.performance.now = () => 0;
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.performance.now = () => 300;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  tab.page.performance.now = () => 500;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);
  const overlay = tab.video.player.children[0];

  tab.page.performance.now = () => 600;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([overlay]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("0");
  expect(bezel.animations[0].currentTime).toBe(0);
});

test("canceling a replacement overlay drops its keyboard association", () => {
  const tab = setup();
  tab.page.performance.now = () => 0;
  tab.configure({ instantPlayPause: true });
  const bezel = tab.video.player.bezel;
  const wrapper = tab.video.player.bezelWrapper;
  tab.page.emit("keydown", { key: "k", code: "KeyK", isTrusted: true });
  tab.video.pause();
  tab.page.performance.now = () => 300;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  tab.page.performance.now = () => 1000;
  tab.page.emit("pointerdown", {
    target: tab.video,
    pointerType: "mouse",
    button: 0,
    isTrusted: true,
  });
  tab.page.emit("click", { target: tab.video });
  expect(tab.video.player.children.length).toBe(1);

  tab.page.performance.now = () => 1100;
  bezel.visible = true;
  tab.page.emit("animationstart", {
    target: bezel,
    isTrusted: true,
    animationName: "ytp-delhi-modern-bezel-fadeout",
  });
  expect(tab.video.player.children).toEqual([]);
  expect(wrapper.style.getPropertyValue("opacity")).toBe("");
  expect(bezel.animations[0].currentTime).toBe(0);
});
