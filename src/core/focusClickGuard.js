export function createFocusClickGuard(focusWindowMs = 80) {
  let focusTime = null;
  let pendingClick = false;
  let pressBeforeFocus = false;

  function reset() {
    focusTime = null;
    pendingClick = false;
    pressBeforeFocus = false;
  }

  function focus(time, handledAt = time) {
    if (pressBeforeFocus) {
      pressBeforeFocus = false;
      return;
    }
    focusTime = { time, handledAt };
  }

  function matchesVideo(event) {
    return event.isTrusted && event.button === 0 && event.onVideo && !event.inlinePreview;
  }

  function pointerDown(event) {
    if (!event.isTrusted) {
      return;
    }

    let recentFocus = false;
    if (focusTime) {
      let elapsed = event.time - focusTime.time;
      // Firefox can timestamp the activating press just before focus. Both
      // orders survive delayed dispatch. Fall back only for larger inversions.
      if (elapsed < -focusWindowMs) {
        elapsed = event.handledAt - focusTime.handledAt;
      }
      recentFocus = Math.abs(elapsed) <= focusWindowMs;
    }
    focusTime = null;
    // Some browsers dispatch pointerdown before the window gains focus.
    pressBeforeFocus = !event.focused;
    pendingClick = matchesVideo(event) && (pressBeforeFocus || recentFocus);
  }

  function consumeClick(event) {
    if (!event.isTrusted) {
      return false;
    }

    const shouldConsume = pendingClick && matchesVideo(event);
    reset();
    return shouldConsume;
  }

  return { focus, pointerDown, consumeClick, reset };
}
