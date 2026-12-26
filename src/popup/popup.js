import { featureDefaults } from "../shared/settings.js";

export function mountPopup(document, api) {
  const { message } = api;
  const toggle = document.getElementById("toggle");
  const background = document.getElementById("background");
  const scope = document.getElementById("scope");
  const status = document.getElementById("status");
  const icon = document.getElementById("icon");
  const error = document.getElementById("error");
  const shortcut = document.getElementById("shortcut");
  let saving = false;
  let revision = 0;
  let activeVideo;
  let autoPause = false;
  let updatingVideo = false;
  const switches = new Map();

  function showError(description) {
    error.textContent = description;
    error.hidden = false;
  }

  for (const key of Object.keys(featureDefaults)) {
    const control = document.getElementById(key);
    switches.set(key, control);
    let savingFeature = false;
    control.addEventListener("click", async () => {
      if (savingFeature || control.disabled) {
        return;
      }
      savingFeature = true;
      control.setAttribute("aria-busy", "true");
      error.hidden = true;
      try {
        // The storage listener updates the switch and all open YouTube tabs.
        await api.saveFeature(key, control.getAttribute("aria-checked") !== "true");
      } catch {
        showError(message("saveError"));
      } finally {
        savingFeature = false;
        control.setAttribute("aria-busy", "false");
      }
    });
  }

  function renderSettings(settings) {
    if (toggle.disabled || settings.enabled !== autoPause) {
      render(settings.enabled);
    }
    for (const [key, control] of switches) {
      control.disabled = false;
      control.setAttribute("aria-checked", String(settings[key]));
    }
  }

  function render(enabled) {
    revision++;
    autoPause = enabled;
    renderVideo(activeVideo);
    toggle.disabled = false;
    toggle.setAttribute("aria-checked", String(enabled));
    error.hidden = true;
    if (enabled) {
      status.textContent = message("enabled");
      icon.src = "icons/enabled-48.png";
      return;
    }
    status.textContent = message("disabled");
    icon.src = "icons/disabled-48.png";
  }

  function renderVideo(video) {
    activeVideo = video;
    background.disabled = !video || (!autoPause && !video.allowed);
    background.setAttribute("aria-checked", String(Boolean(video?.allowed)));
    if (video === undefined) {
      return;
    }
    if (!video) {
      scope.textContent = message("openVideo");
      return;
    }
    if (background.disabled) {
      scope.textContent = message("enableFirst");
      return;
    }
    scope.textContent = message("thisTab");
    if (video.allowed) {
      scope.textContent = message("playsInBackground");
    }
  }

  async function loadVideo() {
    try {
      renderVideo(await api.activeVideo());
    } catch {
      renderVideo(null);
      showError(message("refreshTab"));
    }
  }

  background.addEventListener("click", async () => {
    if (background.disabled || !activeVideo || updatingVideo) {
      return;
    }
    updatingVideo = true;
    background.setAttribute("aria-busy", "true");
    error.hidden = true;
    try {
      const result = await api.setBackgroundPlayback(activeVideo, !activeVideo.allowed);
      if (!result) {
        await loadVideo();
        showError(message("videoChanged"));
        return;
      }
      renderVideo({ ...activeVideo, allowed: result.allowed });
    } catch {
      showError(message("backgroundError"));
    } finally {
      updatingVideo = false;
      background.setAttribute("aria-busy", "false");
    }
  });

  toggle.addEventListener("click", async () => {
    if (saving || toggle.disabled) {
      return;
    }
    saving = true;
    const previous = revision;
    toggle.setAttribute("aria-busy", "true");
    try {
      const response = await api.toggle();
      if (typeof response?.enabled !== "boolean") {
        throw new Error("Invalid toggle response");
      }
      // A shortcut may have changed storage again while awaiting the reply.
      if (revision === previous) {
        render(response.enabled);
      }
    } catch {
      showError(message("toggleError"));
    } finally {
      saving = false;
      toggle.setAttribute("aria-busy", "false");
    }
  });

  async function showShortcut() {
    try {
      const commands = await api.commands.getAll();
      const toggleCommand = commands.find((command) => command.name === "toggle-enabled");
      shortcut.textContent = toggleCommand?.shortcut || message("unassigned");
    } catch {
      shortcut.textContent = message("unavailable");
    }
  }

  return Promise.all([
    showShortcut(),
    api.watchSettings(renderSettings, () => {
      if (toggle.disabled) {
        status.textContent = message("unavailable");
      }
      showError(message("readError"));
    }),
    loadVideo(),
  ]);
}
