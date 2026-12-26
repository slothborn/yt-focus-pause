import messages from "../../src/_locales/en/messages.json";
import { settingsDefaults, featureDefaults } from "../../src/shared/settings.js";
import { expect, mock, test } from "bun:test";
import { mountPopup } from "../../src/popup/popup.js";

async function setup(initial = true, video = null, features = {}) {
  const settings = { ...settingsDefaults, enabled: initial, ...features };
  const toggle = {
    disabled: true,
    getAttribute(name) { return this[name]; },
    setAttribute(name, value) { this[name] = value; },
    addEventListener(type, listener) { this[type] = listener; },
  };
  const elements = {
    toggle, background: { ...toggle, disabled: false }, scope: {},
    icon: {}, status: {}, shortcut: {}, error: { hidden: true },
  };
  for (const key of Object.keys(featureDefaults)) {
    elements[key] = { ...toggle };
  }
  const api = {
    message: (key) => messages[key].message,
    saveFeature: mock(async (key, value) => {
      settings[key] = value;
      api.notify(settings.enabled);
    }),
    activeVideo: mock(async () => video),
    setBackgroundPlayback: mock(async ({ videoId }, allowed) => ({ videoId, allowed })),
    commands: { getAll: async () => [{ name: "toggle-enabled", shortcut: "Ctrl+Shift+Y" }] },
    watchSettings(render, fail) {
      this.notify = (enabled) => {
        settings.enabled = enabled;
        render({ ...settings });
      };
      if (initial === null) {
        fail();
        return;
      }
      this.notify(initial);
    },
    toggle: mock(async () => ({ enabled: !initial })),
  };
  await mountPopup({ getElementById: (name) => elements[name] }, api);
  return { ...elements, api, initialSettings: { ...settings } };
}

test("popup renders the stored value, current shortcut, and toggle response", async () => {
  const { toggle, status, icon, shortcut, api } = await setup(false);
  expect(toggle.disabled).toBe(false);
  expect(toggle["aria-checked"]).toBe("false");
  expect(status.textContent).toBe("Disabled");
  expect(shortcut.textContent).toBe("Ctrl+Shift+Y");
  await toggle.click();
  expect(api.toggle).toHaveBeenCalledTimes(1);
  expect(status.textContent).toBe("Enabled");
  expect(icon.src).toBe("icons/enabled-48.png");
  expect(toggle["aria-checked"]).toBe("true");
});

test("video exception is specific to the active video and independent of the global setting", async () => {
  const video = { tabId: 7, videoId: "track", allowed: false };
  const { api, background, toggle, status } = await setup(true, video);
  expect(background.disabled).toBe(false);
  const saving = background.click();
  await background.click();
  await saving;
  expect(api.setBackgroundPlayback).toHaveBeenCalledTimes(1);
  expect(api.setBackgroundPlayback).toHaveBeenCalledWith(video, true);
  expect(background["aria-checked"]).toBe("true");
  expect(status.textContent).toBe("Enabled");
  expect(api.toggle).not.toHaveBeenCalled();
  await toggle.click();
  expect(background.disabled).toBe(false);
  api.notify(true);
  expect(background.disabled).toBe(false);
  await background.click();
  expect(background["aria-checked"]).toBe("false");
});

test("an existing BG exception can be cleared while global auto-pause is off", async () => {
  const { background, api } = await setup(false, { tabId: 7, videoId: "track", allowed: true });
  expect(background.disabled).toBe(false);
  expect(background["aria-checked"]).toBe("true");
  await background.click();
  expect(background.disabled).toBe(true);
  expect(api.toggle).not.toHaveBeenCalled();
});

test("disable the exception off video pages and restore the current choice on open", async () => {
  const popup = await setup();
  expect(popup.background.disabled).toBe(true);
  expect(popup.scope.textContent).toContain("Open a YouTube video");
  const { background } = await setup(true, { tabId: 7, videoId: "track", allowed: true });
  expect(background["aria-checked"]).toBe("true");
});

test("stale video requests refresh the switch and failed writes leave it unchanged", async () => {
  const { api, background, error } = await setup(true, { tabId: 7, videoId: "one", allowed: true });
  api.activeVideo.mockResolvedValueOnce({ tabId: 7, videoId: "two", allowed: false });
  api.setBackgroundPlayback.mockResolvedValueOnce(null);
  await background.click();
  expect(error.hidden).toBe(false);
  expect(background["aria-checked"]).toBe("false");
  api.setBackgroundPlayback.mockRejectedValueOnce(new Error("Tab closed"));
  await background.click();
  expect(error.hidden).toBe(false);
  expect(background["aria-checked"]).toBe("false");
  expect(background["aria-busy"]).toBe("false");
});

test("pending toggles ignore duplicates and respect a newer shortcut change", async () => {
  const { toggle, api, status } = await setup();
  const request = toggle.click();
  toggle.click();
  api.notify(false);
  api.notify(true);
  await request;
  expect(api.toggle).toHaveBeenCalledTimes(1);
  expect(status.textContent).toBe("Enabled");
  expect(toggle["aria-busy"]).toBe("false");
});

test("failed reads show an alert and leave the switch unavailable", async () => {
  const { toggle, error, status } = await setup(null);
  expect(toggle.disabled).toBe(true);
  expect(status.textContent).toBe("Unavailable");
  expect(error.hidden).toBe(false);
});

test("failed writes leave the previous state and allow retry", async () => {
  const { toggle, error, status, api } = await setup();
  api.toggle.mockResolvedValueOnce({ error: true });
  await toggle.click();
  expect(error.hidden).toBe(false);
  expect(status.textContent).toBe("Enabled");
  await toggle.click();
  expect(error.hidden).toBe(true);
  expect(status.textContent).toBe("Disabled");
});

test("feature switches load individually, save one key and stay configurable with the master off", async () => {
  const popup = await setup(false, null, { useShortcut: false });
  for (const key of Object.keys(featureDefaults)) {
    const control = popup[key];
    const initial = popup.initialSettings[key];
    expect(control.disabled).toBe(false);
    expect(control["aria-checked"]).toBe(String(initial));
    const saving = control.click();
    await control.click();
    await saving;
    expect(popup.api.saveFeature).toHaveBeenLastCalledWith(key, !initial);
    expect(control["aria-checked"]).toBe(String(!initial));
  }
  expect(popup.api.saveFeature).toHaveBeenCalledTimes(Object.keys(featureDefaults).length);
  expect(popup.api.toggle).not.toHaveBeenCalled();
  expect(popup.status.textContent).toBe("Disabled");
});

test("instant play and pause starts off and stays independent of the master switch", async () => {
  const popup = await setup(false);
  expect(popup.instantPlayPause["aria-checked"]).toBe("false");
  expect(popup.instantPlayPause.disabled).toBe(false);
  await popup.instantPlayPause.click();
  expect(popup.api.saveFeature).toHaveBeenCalledWith("instantPlayPause", true);
  expect(popup.api.toggle).not.toHaveBeenCalled();
  expect(popup.status.textContent).toBe("Disabled");
});

test("a failed feature save preserves the previous switch and allows retry", async () => {
  const { api, error, showBadges } = await setup();
  api.saveFeature.mockRejectedValueOnce(new Error("Storage unavailable"));
  await showBadges.click();
  expect(error.hidden).toBe(false);
  expect(showBadges["aria-checked"]).toBe("true");
  await showBadges.click();
  expect(error.hidden).toBe(true);
  expect(showBadges["aria-checked"]).toBe("false");
});
