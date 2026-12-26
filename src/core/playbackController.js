import { featureDefaults } from "../shared/settings.js";

function shouldPause(settings, activeTab) {
  if (settings.pauseOnTabSwitch === settings.pauseOnWindowBlur) {
    return settings.pauseOnTabSwitch;
  }
  if (activeTab === undefined) {
    // Wait for the browser to distinguish a tab switch from window blur.
    return false;
  }
  if (activeTab) {
    return settings.pauseOnWindowBlur;
  }
  return settings.pauseOnTabSwitch;
}

export function createPlaybackController() {
  let enabled = true;
  let pauses = new WeakMap();
  const pendingPauses = new WeakMap();

  function setEnabled(value) {
    enabled = value;
    if (!enabled) {
      // Disabling relinquishes ownership without starting playback in the background.
      pauses = new WeakMap();
    }
  }

  function forget(video) {
    pauses.delete(video);
    pendingPauses.delete(video);
  }

  // pause() changes paused synchronously but queues its event. Account for
  // each outstanding event across rapid blur/focus and enable transitions.
  function sync(video, state, eventType) {
    const { visible, focused, allowBackground, activeTab, settings = featureDefaults } = state;
    const outstanding = pendingPauses.get(video) ?? 0;
    // If a play event arrives after our pauses drained and the media is
    // paused again, a subsequent pause has already happened. Respect it
    // even if focus returns before the corresponding pause event.
    if (eventType === "pause" && outstanding > 0) {
      pendingPauses.set(video, outstanding - 1);
    } else if (outstanding === 0 && video.paused && (eventType === "pause" || eventType === "play")) {
      pauses.set(video, "manual");
    }
    if (!enabled || video.ended || video.error) {
      pauses.delete(video);
      return false;
    }
    if (video.played.length === 0) {
      pauses.delete(video);
    }

    if (!allowBackground && (!visible || !focused)) {
      if (!shouldPause(settings, activeTab)) {
        if (!video.paused) {
          pauses.delete(video);
        }
        return false;
      }
      if (video.paused) {
        if (pauses.get(video) === "manual" && !settings.keepManualPauses && settings.resumeOnReturn &&
            (eventType === "blur" || eventType === "visibilitychange")) {
          pauses.set(video, "resume-manual");
        }
        return false;
      }
      // A background play attempt must not turn a manual pause into an
      // automatic one. Restored tabs waiting for a first frame have no ranges.
      if (video.played.length > 0 && !pauses.has(video)) {
        pauses.set(video, "auto");
      }
      pendingPauses.set(video, (pendingPauses.get(video) ?? 0) + 1);
      video.pause();
      return false;
    }

    if (!video.paused) {
      pauses.delete(video);
      return false;
    }

    // Granting an exception can undo only a pause caused by opening the popup.
    const reason = pauses.get(video);
    if (reason === "auto") {
      pauses.delete(video);
      if (!allowBackground && !settings.resumeOnReturn) {
        return false;
      }
    } else if (reason === "resume-manual") {
      if (allowBackground || settings.keepManualPauses || !settings.resumeOnReturn) {
        pauses.set(video, "manual");
        return false;
      }
      pauses.delete(video);
    } else {
      return false;
    }

    // A new pause, source replacement, or browser policy can interrupt play().
    // Consume ownership once so a later focus cannot override a manual pause.
    video.play().catch(() => {});
    return true;
  }

  return { setEnabled, sync, forget };
}
