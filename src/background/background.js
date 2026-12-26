import { iconPaths } from "../shared/icons.js";

export function startBackground(api) {
  function toolbarState(enabled, allowBackground) {
    if (allowBackground) {
      return { status: "excepted", badge: "BG", color: "#76dfc0" };
    }
    if (enabled) {
      return { status: "enabled", badge: "" };
    }
    return { status: "disabled", badge: "OFF", color: "#c73535" };
  }

  async function updateToolbar({ enabled, showBadges = true, allowed }, target = {}) {
    const { status, badge, color } = toolbarState(enabled, allowed);
    let text = "";
    if (showBadges) {
      text = badge;
    }
    const updates = [
      api.action.setTitle({ ...target, title: `YT Focus Pause · ${api.message(status)}` }),
      api.action.setBadgeText({ ...target, text }),
    ];
    if (color) {
      updates.push(api.action.setBadgeBackgroundColor({ ...target, color }));
    }
    if (target.tabId === undefined) {
      updates.push(api.action.setIcon({ path: iconPaths(status) }));
    }
    await Promise.all(updates);
  }

  // Serialize read-modify-write even when shortcut and popup overlap.
  let queue = Promise.resolve();
  function schedule(source) {
    const result = queue.then(async () => {
      const settings = await api.readSettings();
      let { enabled } = settings;
      if (source === "shortcut" && !settings.useShortcut) {
        return { enabled };
      }
      if (source === "popup" || source === "shortcut") {
        enabled = !enabled;
        await api.saveEnabled(enabled);
        // A suspended tab must not hold up the popup or the next toggle.
        api.broadcast(enabled).catch((error) => {
          console.warn("YT Focus Pause could not notify tabs", error);
        });
      }
      await updateToolbar({ ...settings, enabled }).catch((error) => {
        console.warn("YT Focus Pause could not refresh the toolbar", error);
      });
      return { enabled };
    });
    queue = result.catch((error) => console.error("YT Focus Pause storage failed", error));
    return result;
  }

  // Wake nonpersistent backgrounds to restore the stored toolbar state.
  api.runtime.onStartup.addListener(() => schedule());
  api.onBadgeChange(() => schedule());
  api.commands.onCommand.addListener((command) => {
    if (command === "toggle-enabled") {
      void schedule("shortcut");
    }
  });
  api.runtime.onMessage.addListener((message, sender, respond) => {
    if (message?.type === "is-active-tab" && sender.tab) {
      respond(sender.tab.active);
      return false;
    }
    if (message?.type === "video-toolbar" && Number.isInteger(sender.tab?.id)) {
      // Scope the override to the sending document's tab, even for background playback.
      updateToolbar(message, { tabId: sender.tab.id }).then(
        () => respond({ updated: true }),
        (error) => {
          console.warn("YT Focus Pause could not refresh the tab indicator", error);
          respond({ updated: false });
        },
      );
      return true;
    }
    if (message?.type !== "toggle-enabled") {
      return false;
    }
    schedule("popup").then(respond, () => respond({ error: true }));
    return true;
  });
  return schedule();
}
