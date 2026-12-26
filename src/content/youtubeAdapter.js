import { createFocusClickGuard } from "../core/focusClickGuard.js";
import { createPlaybackController } from "../core/playbackController.js";
import { settingsDefaults } from "../shared/settings.js";
import { currentVideo } from "./currentVideo.js";
import { createInstantPlayback } from "./instantPlayback.js";

export function attachYouTube(page, updateToolbar = () => {}, isActiveTab) {
  const { document } = page;
  const playback = createPlaybackController();
  const guard = createFocusClickGuard();
  const instantPlayback = createInstantPlayback(page);
  const attached = new WeakSet();
  let resumed = new WeakSet();
  let settings = { ...settingsDefaults, enabled: false };
  let activeTab;
  let attentionRevision = 0;
  let exceptionId = null;
  let hasTabToolbar = false;
  playback.setEnabled(false);

  function refreshToolbar() {
    updateToolbar({
      enabled: settings.enabled,
      allowed: exceptionId !== null,
      showBadges: settings.showBadges,
    });
  }

  function setException(videoId) {
    if (exceptionId === videoId) {
      return;
    }
    exceptionId = videoId;
    hasTabToolbar = true;
    refreshToolbar();
  }

  function readSelection() {
    const current = currentVideo(page);
    if (current?.videoId !== exceptionId) {
      setException(null);
    }
    return current;
  }

  function allowsBackground(video) {
    if (exceptionId === null) {
      return false;
    }
    // Autoplay can reuse the element before yt-navigate-finish fires.
    const current = readSelection();
    return exceptionId !== null && current?.video === video;
  }

  function videoPreference(change) {
    const current = readSelection();
    if (!current?.video) {
      return null;
    }
    if (change) {
      if (change.videoId !== current.videoId || typeof change.allowed !== "boolean") {
        return null;
      }
      let selectedId = null;
      if (change.allowed) {
        selectedId = current.videoId;
      }
      setException(selectedId);
      guard.reset();
      resumed.delete(current.video);
      attach(current.video);
      sync(current.video);
    }
    return { videoId: current.videoId, allowed: exceptionId === current.videoId };
  }

  function sync(video, eventType) {
    if (!video.isConnected || video.closest("#inline-preview-player, ytd-reel-video-renderer:not([is-active])")) {
      playback.forget(video);
      resumed.delete(video);
      return;
    }
    const state = {
      settings,
      activeTab,
      visible: !document.hidden,
      focused: document.hasFocus(),
      allowBackground: allowsBackground(video),
    };
    if (eventType === "blur") {
      state.focused = false;
    }
    if (playback.sync(video, state, eventType) && !state.allowBackground && settings.protectFocusClick) {
      resumed.add(video);
    }
  }

  function attach(video) {
    if (attached.has(video)) {
      return;
    }
    attached.add(video);
    for (const eventType of ["play", "pause"]) {
      video.addEventListener(eventType, (event) => {
        if (event.isTrusted) {
          sync(video, eventType);
        }
      });
    }
    video.addEventListener("emptied", (event) => {
      if (!event.isTrusted) {
        return;
      }
      instantPlayback.clear(video);
      playback.forget(video);
      resumed.delete(video);
    });
  }

  function refresh(eventType) {
    if (!settings.enabled) {
      return;
    }
    for (const video of document.querySelectorAll("video")) {
      attach(video);
      sync(video, eventType);
    }
  }

  async function attentionChanged(eventType) {
    const revision = ++attentionRevision;
    activeTab = undefined;
    const away = eventType === "blur" || document.hidden || !document.hasFocus();
    if (settings.enabled && away && settings.pauseOnTabSwitch !== settings.pauseOnWindowBlur) {
      let selected;
      try {
        selected = await isActiveTab();
      } catch (error) {
        console.warn("YT Focus Pause could not determine the active tab", error);
      }
      // A focus or visibility event may have superseded this lookup.
      if (revision !== attentionRevision) {
        return;
      }
      activeTab = selected ?? !document.hidden;
    }
    refresh(eventType);
  }

  function setSettings(next) {
    const previous = settings;
    settings = next;
    instantPlayback.setActive(settings.enabled && settings.instantPlayPause);
    const masterChanged = previous.enabled !== settings.enabled;
    if (hasTabToolbar && (previous.showBadges !== settings.showBadges ||
        (masterChanged && exceptionId === null))) {
      refreshToolbar();
    }
    if (masterChanged || previous.protectFocusClick !== settings.protectFocusClick ||
        previous.resumeOnReturn !== settings.resumeOnReturn) {
      guard.reset();
      resumed = new WeakSet();
    }
    if (!masterChanged && previous.pauseOnTabSwitch === settings.pauseOnTabSwitch &&
        previous.pauseOnWindowBlur === settings.pauseOnWindowBlur) {
      return;
    }
    playback.setEnabled(settings.enabled);
    return attentionChanged();
  }

  function describe(event) {
    const target = event.target;
    return {
      time: event.timeStamp,
      handledAt: page.performance.now(),
      button: event.button,
      isTrusted: event.isTrusted,
      focused: document.hasFocus(),
      onVideo: Boolean(target.closest?.("video, .html5-video-container")),
      inlinePreview: Boolean(target.closest?.("#inline-preview-player")),
    };
  }

  page.addEventListener("focus", (event) => {
    if (!event.isTrusted || event.target !== page || !settings.enabled) {
      return;
    }
    guard.focus(event.timeStamp, page.performance.now());
    void attentionChanged("focus");
  }, true);
  page.addEventListener("blur", (event) => {
    if (!event.isTrusted || event.target !== page) {
      return;
    }
    guard.reset();
    resumed = new WeakSet();
    void attentionChanged("blur");
  }, true);
  document.addEventListener("visibilitychange", (event) => {
    if (!event.isTrusted) {
      return;
    }
    if (document.hidden) {
      guard.reset();
      resumed = new WeakSet();
    }
    void attentionChanged("visibilitychange");
  });
  page.addEventListener("pointercancel", (event) => {
    if (event.isTrusted) {
      guard.reset();
    }
  }, true);
  page.addEventListener("pointerdown", (event) => {
    if (settings.enabled && settings.protectFocusClick) {
      guard.pointerDown(describe(event));
    }
  }, true);
  page.addEventListener("click", (event) => {
    if (!settings.enabled || !settings.protectFocusClick || !guard.consumeClick(describe(event))) {
      return;
    }
    const target = event.target.closest("video, .html5-video-container");
    visitVideos(target, (video) => {
      if (resumed.has(video) && !video.paused && document.hasFocus() && !document.hidden) {
        event.preventDefault();
        event.stopImmediatePropagation();
        instantPlayback.noteProtectedClick(video, event.detail);
      }
    });
  }, true);
  // Registered after the focus guard so a protected click never reaches it.
  page.addEventListener("click", instantPlayback.handleClick, true);

  function navigate() {
    instantPlayback.clear();
    if (exceptionId !== null) {
      readSelection();
    }
    refresh();
  }

  document.addEventListener("yt-navigate-finish", navigate);
  page.addEventListener("popstate", navigate);
  page.addEventListener("pagehide", () => {
    instantPlayback.clear();
    setException(null);
  });

  function visitVideos(node, visit) {
    if (node.matches?.("video")) {
      visit(node);
      return;
    }
    if (node.querySelectorAll) {
      for (const video of node.querySelectorAll("video")) {
        visit(video);
      }
    }
  }

  function register(video) {
    attach(video);
    sync(video);
  }

  const observer = new page.MutationObserver((records) => {
    if (!settings.enabled) {
      return;
    }
    for (const record of records) {
      if (record.type === "attributes") {
        visitVideos(record.target, register);
        continue;
      }
      for (const node of record.removedNodes) {
        visitVideos(node, sync);
      }
      for (const node of record.addedNodes) {
        visitVideos(node, register);
      }
    }
  });
  observer.observe(document, { subtree: true, childList: true, attributeFilter: ["is-active"] });
  return { setSettings, videoPreference };
}
