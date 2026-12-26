import { settingsDefaults } from "./settings.js";

export const youtubePattern = "https://www.youtube.com/*";

export function browserApi(api = globalThis.browser ?? globalThis.chrome) {
  const { storage, runtime, action, commands, tabs } = api;

  async function readSettings() {
    const stored = await storage.local.get(settingsDefaults);
    const settings = {};
    for (const key of Object.keys(settingsDefaults)) {
      if (stored[key] === undefined) {
        settings[key] = settingsDefaults[key];
        continue;
      }
      settings[key] = stored[key] !== false;
    }
    return settings;
  }

  function watchSettings(onSettings, onError) {
    let generation = 0;
    let current;
    function publish(settings) {
      current = settings;
      onSettings(settings);
    }

    async function refresh() {
      const request = ++generation;
      try {
        const settings = await readSettings();
        if (request === generation) {
          publish(settings);
        }
      } catch (error) {
        if (request === generation) {
          onError(error);
        }
      }
    }

    storage.onChanged.addListener((changes, area) => {
      if (area !== "local") {
        return;
      }
      const updates = {};
      for (const key of Object.keys(settingsDefaults)) {
        if (!changes[key]) {
          continue;
        }
        if (changes[key].newValue === undefined) {
          updates[key] = settingsDefaults[key];
          continue;
        }
        updates[key] = changes[key].newValue !== false;
      }
      if (Object.keys(updates).length === 0) {
        return;
      }
      if (!current) {
        void refresh();
        return;
      }
      generation++;
      publish({ ...current, ...updates });
    });
    // A delayed message from an earlier toggle must never overwrite storage.
    runtime.onMessage.addListener((message) => {
      if (message?.type === "enabled-changed") {
        void refresh();
      }
    });
    return refresh();
  }

  async function broadcast(enabled) {
    const youtubeTabs = await tabs.query({ url: youtubePattern });
    await Promise.allSettled(youtubeTabs.map((tab) =>
      tabs.sendMessage(tab.id, { type: "enabled-changed", enabled })
    ));
  }

  async function activeVideo() {
    const [tab] = await tabs.query({ active: true, currentWindow: true, url: youtubePattern });
    if (!tab) {
      return null;
    }
    const preference = await tabs.sendMessage(tab.id, { type: "get-video-preference" });
    if (!preference) {
      return null;
    }
    return { ...preference, tabId: tab.id };
  }

  function setBackgroundPlayback({ tabId, videoId }, allowed) {
    return tabs.sendMessage(tabId, { type: "set-video-preference", videoId, allowed });
  }

  return {
    message: (key) => api.i18n.getMessage(key),
    activeVideo,
    setBackgroundPlayback,
    readSettings,
    watchSettings,
    saveFeature: (key, value) => storage.local.set({ [key]: value }),
    onBadgeChange(listener) {
      storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.showBadges) {
          listener();
        }
      });
    },
    isActiveTab: () => runtime.sendMessage({ type: "is-active-tab" }),
    broadcast,
    saveEnabled: (enabled) => storage.local.set({ enabled }),
    toggle: () => runtime.sendMessage({ type: "toggle-enabled" }),
    runtime,
    commands,
    action,
  };
}
