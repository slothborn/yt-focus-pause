import messages from "../../src/_locales/en/messages.json";
import { expect, mock, test } from "bun:test";
import { browserApi, youtubePattern } from "../../src/shared/browserApi.js";
import { startBackground } from "../../src/background/background.js";

function channel() {
  const listeners = [];
  function count() { return listeners.length; }
  return {
    count,
    addListener(listener) { listeners.push(listener); },
    send(...values) {
      for (const listener of listeners) {
        listener(...values);
      }
    },
  };
}

function setup() {
  const settings = {};
  const onChanged = channel();
  const extension = {
    i18n: { getMessage: (key) => messages[key].message },
    storage: {
      local: {
        async get(defaults) { return { ...defaults, ...settings }; },
        async set(values) {
          const changes = {};
          for (const [key, value] of Object.entries(values)) {
            settings[key] = value;
            changes[key] = { newValue: value };
          }
          onChanged.send(changes, "local");
        },
      },
      onChanged,
    },
    commands: { onCommand: channel() },
    runtime: {
      onStartup: channel(),
      onMessage: channel(),
      sendMessage(message) {
        return new Promise((resolve) => this.onMessage.send(message, {}, resolve));
      },
    },
    action: {
      setIcon: mock(async () => {}),
      setBadgeText: mock(async () => {}),
      setBadgeBackgroundColor: mock(async () => {}),
      setTitle: mock(async () => {}),
    },
    tabs: {
      query: mock(async () => [{ id: 5 }, { id: 9 }]),
      sendMessage: mock(async (tabId) => {
        if (tabId === 9) {
          throw new Error("Tab closed");
        }
      }),
    },
  };
  return { extension, settings, api: browserApi(extension) };
}

test("shortcut and popup serialize, persist, refresh the badge and notify only YouTube tabs", async () => {
  const { extension, settings, api } = setup();
  await startBackground(api);
  const states = [];
  await api.watchSettings(({ enabled }) => states.push(enabled), (error) => { throw error; });
  extension.commands.onCommand.send("toggle-enabled");
  expect(await api.toggle()).toEqual({ enabled: true });
  expect(states).toEqual([true, false, true]);
  expect(settings.enabled).toBe(true);
  expect(extension.tabs.query).toHaveBeenCalledWith({ url: youtubePattern });
  expect(extension.tabs.sendMessage).toHaveBeenCalledWith(5, { type: "enabled-changed", enabled: false });
  expect(extension.action.setBadgeText).toHaveBeenCalledWith({ text: "OFF" });
  expect(extension.action.setBadgeText).toHaveBeenLastCalledWith({ text: "" });
  expect(extension.action.setIcon.mock.calls[1][0].path[16]).toBe("icons/disabled-16.png");
  expect(extension.action.setIcon.mock.calls[2][0].path[32]).toBe("icons/enabled-32.png");
});

test("browser startup restores the disabled toolbar before any toggle", async () => {
  const { api, extension, settings } = setup();
  settings.enabled = false;
  const ready = startBackground(api);
  expect(extension.runtime.onStartup.count()).toBe(1);
  await ready;
  const { setIcon, setBadgeText, setTitle } = extension.action;
  setIcon.mockClear();
  setBadgeText.mockClear();
  setTitle.mockClear();
  extension.runtime.onStartup.send();
  await Bun.sleep(0);
  expect(setIcon.mock.calls[0][0].path[16]).toBe("icons/disabled-16.png");
  expect(setBadgeText).toHaveBeenCalledWith({ text: "OFF" });
  expect(setTitle).toHaveBeenCalledWith({ title: "YT Focus Pause · Disabled" });
  expect(extension.tabs.query).not.toHaveBeenCalled();
});

test("a stale initial read or delayed broadcast cannot undo a storage change", async () => {
  const { api, extension } = setup();
  const states = [];
  const ready = api.watchSettings(({ enabled }) => states.push(enabled), (error) => { throw error; });
  await extension.storage.local.set({ enabled: false });
  await ready;
  extension.runtime.onMessage.send({ type: "enabled-changed", enabled: true });
  await Bun.sleep(0);
  expect(states).toEqual([false, false]);
});

test("a suspended tab cannot block the next toggle", async () => {
  const { extension, api } = setup();
  extension.tabs.sendMessage = () => new Promise(() => {});
  await startBackground(api);
  expect(await api.toggle()).toEqual({ enabled: false });
  expect(await api.toggle()).toEqual({ enabled: true });
});

test("the popup sends video exceptions only to the selected YouTube tab", async () => {
  const { extension, api } = setup();
  extension.tabs.sendMessage.mockResolvedValueOnce({ videoId: "track", allowed: false });
  const video = await api.activeVideo();
  expect(extension.tabs.query).toHaveBeenCalledWith({ active: true, currentWindow: true, url: youtubePattern });
  expect(video).toEqual({ tabId: 5, videoId: "track", allowed: false });
  await api.setBackgroundPlayback(video, true);
  expect(extension.tabs.sendMessage).toHaveBeenLastCalledWith(5, {
    type: "set-video-preference", videoId: "track", allowed: true,
  });
  extension.tabs.query.mockResolvedValueOnce([]);
  expect(await api.activeVideo()).toBeNull();
  expect(extension.tabs.sendMessage).toHaveBeenCalledTimes(2);
});

test("the sending tab's BG tooltip and badge override both global states", async () => {
  const { api, extension } = setup();
  await startBackground(api);
  const { action, runtime } = extension;
  const sender = { tab: { id: 17 } };
  for (const enabled of [true, false]) {
    await new Promise((resolve) => {
      runtime.onMessage.send({ type: "video-toolbar", tabId: 8, enabled, allowed: true }, sender, resolve);
    });
    expect(action.setTitle).toHaveBeenLastCalledWith({
      tabId: 17, title: "YT Focus Pause · Auto-pause off for this video",
    });
    expect(action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 17, text: "BG" });
    expect(action.setBadgeBackgroundColor).toHaveBeenLastCalledWith({ tabId: 17, color: "#76dfc0" });
  }
  expect(action.setIcon).toHaveBeenCalledTimes(1);
  await new Promise((resolve) => {
    runtime.onMessage.send({ type: "video-toolbar", enabled: false, allowed: false }, sender, resolve);
  });
  expect(action.setBadgeText).toHaveBeenLastCalledWith({ tabId: 17, text: "OFF" });
  expect(action.setTitle).toHaveBeenLastCalledWith({ tabId: 17, title: "YT Focus Pause · Disabled" });
});

test("a disabled shortcut preserves the master setting and the popup still toggles", async () => {
  const { extension, api } = setup();
  await startBackground(api);
  await api.saveFeature("useShortcut", false);
  extension.commands.onCommand.send("toggle-enabled");
  expect(await api.toggle()).toEqual({ enabled: false });
  expect(extension.tabs.query).toHaveBeenCalledTimes(1);
});

test("badges can be hidden globally and on excepted tabs without changing tooltips", async () => {
  const { extension, api, settings } = setup();
  settings.enabled = false;
  await startBackground(api);
  await api.saveFeature("showBadges", false);
  await Bun.sleep(0);
  expect(extension.action.setBadgeText).toHaveBeenLastCalledWith({ text: "" });
  expect(extension.action.setTitle).toHaveBeenLastCalledWith({ title: "YT Focus Pause · Disabled" });
  await new Promise((resolve) => {
    extension.runtime.onMessage.send({
      type: "video-toolbar", enabled: false, allowed: true, showBadges: false,
    }, { tab: { id: 2 } }, resolve);
  });
  expect(extension.action.setBadgeText).toHaveBeenLastCalledWith({ text: "", tabId: 2 });
  expect(extension.action.setTitle).toHaveBeenLastCalledWith({
    title: "YT Focus Pause · Auto-pause off for this video", tabId: 2,
  });
});

test("settings migrate an existing master flag and synchronize individual writes across listeners", async () => {
  const { extension, api, settings } = setup();
  settings.enabled = false;
  const values = [];
  await api.watchSettings((value) => values.push(value), (error) => { throw error; });
  expect(values[0].resumeOnReturn).toBe(true);
  expect(values[0].keepManualPauses).toBe(true);
  await api.saveFeature("keepManualPauses", false);
  await api.saveFeature("resumeOnReturn", false);
  await api.saveFeature("showBadges", false);
  const restored = await browserApi(extension).readSettings();
  expect(values.at(-1)).toEqual(restored);
  expect(restored).toMatchObject({
    enabled: false, keepManualPauses: false, resumeOnReturn: false, showBadges: false, useShortcut: true,
  });
  extension.storage.onChanged.send({ showBadges: {} }, "local");
  expect(values.at(-1).showBadges).toBe(true);
});

test("the background identifies the sending tab without querying browsing history", async () => {
  const { extension, api } = setup();
  await startBackground(api);
  const active = await new Promise((resolve) => {
    extension.runtime.onMessage.send({ type: "is-active-tab" }, { tab: { active: false } }, resolve);
  });
  expect(active).toBe(false);
  expect(extension.tabs.query).not.toHaveBeenCalled();
});

test("instant play and pause is off by default and persists independently", async () => {
  const { extension, api } = setup();
  expect((await api.readSettings()).instantPlayPause).toBe(false);
  await extension.storage.local.set({ instantPlayPause: true });
  const settings = await api.readSettings();
  expect(settings.instantPlayPause).toBe(true);
  expect(settings.enabled).toBe(true);
});

test("missing stored settings fall back to their declared defaults", async () => {
  const { extension, api } = setup();
  extension.storage.local.get = async () => ({});
  const settings = await api.readSettings();
  expect(settings.instantPlayPause).toBe(false);
  expect(settings.pauseOnTabSwitch).toBe(true);
  expect(settings.enabled).toBe(true);
});

test("removing a stored preference restores its declared default", async () => {
  const { extension, api } = setup();
  const states = [];
  await api.watchSettings((settings) => states.push(settings.instantPlayPause), (error) => { throw error; });
  extension.storage.onChanged.send({ instantPlayPause: {} }, "local");
  expect(states.at(-1)).toBe(false);
  expect(states).toEqual([false, false]);
});
