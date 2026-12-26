import { currentVideo } from "./currentVideo.js";

const feedbackDuration = 1000;
const playbackKeyWindow = 250;
// A replacement click may arrive later than the keyboard match window, but
// still while its center icon is useful.
const supersededClickWindow = 750;
const fullscreenGuardDuration = 600;
const feedbackStyle = [
  "position:absolute",
  "left:50%",
  "top:50%",
  "transform:translate(-50%,-50%)",
  "width:72px",
  "height:72px",
  "display:flex",
  "align-items:center",
  "justify-content:center",
  "border-radius:50%",
  "background:rgba(0,0,0,.55)",
  "pointer-events:none",
  "user-select:none",
  "z-index:60",
  "opacity:1"
].join(";");
const svgNamespace = "http://www.w3.org/2000/svg";
const playPath = "M8 5v14l11-7z";
const pausePath = "M6 5h4v14H6zM14 5h4v14h-4z";

function isPlaybackKey(event) {
  if (event.key === "k" || event.key === "K") {
    return true;
  }
  if (event.key === " " || event.code === "Space") {
    return true;
  }
  return event.key === "MediaPlayPause" || event.code === "MediaPlayPause";
}

function isEditable(element) {
  if (!element) {
    return false;
  }
  if (element.isContentEditable) {
    return true;
  }
  return element.tagName === "INPUT" || element.tagName === "TEXTAREA" || element.tagName === "SELECT";
}

function isPlainPrimaryClick(event) {
  if (!event.isTrusted || event.button !== 0) {
    return false;
  }
  // Leave touch and pen gestures, such as double-tap seeking, to the player.
  if (event.sourceCapabilities?.firesTouchEvents || event.mozInputSource === 5) {
    return false;
  }
  return !event.shiftKey && !event.altKey && !event.metaKey && !event.ctrlKey;
}

function isAdPlaying(player) {
  return player.classList.contains("ad-showing") || player.classList.contains("ad-interrupting");
}

function hasOpenPlayerPanel(player) {
  for (const panel of player.querySelectorAll(".ytp-popup, .ytp-contextmenu")) {
    if (panel.getClientRects().length > 0) {
      return true;
    }
  }
  return false;
}

function currentMainPlayer(page, element) {
  const player = element.closest?.(".html5-video-player");
  if (!player) {
    return null;
  }
  const current = currentVideo(page);
  if (!current?.video) {
    return null;
  }
  if (current.video.closest?.(".html5-video-player") !== player) {
    return null;
  }
  if (isAdPlaying(player)) {
    return null;
  }
  return player;
}

function createIcon(page, willPlay) {
  const svg = page.document.createElementNS(svgNamespace, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  svg.setAttribute("height", "36");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "36");
  svg.style.cssText = "display:block;fill:#fff;";
  const path = page.document.createElementNS(svgNamespace, "path");
  if (willPlay) {
    path.setAttribute("d", playPath);
  } else {
    path.setAttribute("d", pausePath);
  }
  path.setAttribute("fill", "#fff");
  svg.append(path);
  return svg;
}

function showFirstVisibleFrame(bezel, animationName) {
  const animations = bezel.getAnimations?.() ?? [];
  let animation = animations.find((item) => item.animationName === animationName);
  if (!animation) {
    animation = animations[0];
  }
  if (!animation?.effect) {
    return;
  }
  const keyframes = animation.effect.getKeyframes?.() ?? [];
  const first = keyframes[0];
  if (!first || Number(first.opacity) !== 0) {
    return;
  }
  const visible = keyframes.find((keyframe) => Number(keyframe.opacity) === 1);
  if (!visible) {
    return;
  }
  let offset = 0.25;
  if (typeof visible.offset === "number") {
    offset = visible.offset;
  } else if (typeof visible.computedOffset === "number") {
    offset = visible.computedOffset;
  }
  if (offset <= 0 || offset >= 1) {
    return;
  }
  const timing = animation.effect.getComputedTiming?.();
  if (!timing || !Number.isFinite(timing.duration) || timing.duration <= 0) {
    return;
  }
  let delay = 0;
  if (typeof timing.delay === "number") {
    delay = timing.delay;
  }
  try {
    animation.currentTime = delay + timing.duration * offset;
  } catch (error) {
    console.warn("YT Focus Pause could not advance the keyboard playback icon", error);
  }
}

export function createInstantPlayback(page) {
  let active = false;
  let feedback = null;
  let feedbackVideo = null;
  let animation = null;
  let removalTimer = null;
  let pendingPlaybackKey = null;
  let lastClickAction = null;
  let actionOrder = 0;
  let lastPointerType = null;
  let lastVideoClick = null;
  let doubleClickCandidate = null;
  let fullscreenGuard = null;
  const hiddenWrappers = new Map();

  function removeFeedback(element) {
    if (pendingPlaybackKey && pendingPlaybackKey.supersededFeedback === element) {
      pendingPlaybackKey.supersededFeedback = null;
    }
    const current = element === feedback;
    if (current) {
      feedback = null;
      feedbackVideo = null;
      animation = null;
      removalTimer = null;
    }
    element.remove();
    if (current) {
      restoreHiddenNativeFeedback();
    }
  }

  function clearFeedback() {
    if (animation) {
      animation.cancel();
      animation = null;
    }
    if (removalTimer !== null) {
      page.clearTimeout(removalTimer);
      removalTimer = null;
    }
    if (feedback) {
      if (pendingPlaybackKey && pendingPlaybackKey.supersededFeedback === feedback) {
        pendingPlaybackKey.supersededFeedback = null;
      }
      feedback.remove();
      feedback = null;
    }
    feedbackVideo = null;
  }

  function hideBezel(bezel, video) {
    const wrapper = bezel.parentElement;
    if (!wrapper || hiddenWrappers.has(wrapper)) {
      return;
    }
    hiddenWrappers.set(wrapper, {
      opacity: wrapper.style.getPropertyValue("opacity"),
      priority: wrapper.style.getPropertyPriority("opacity"),
      video
    });
    wrapper.style.setProperty("opacity", "0");
  }

  function restoreWrapper(wrapper) {
    const entry = hiddenWrappers.get(wrapper);
    if (!entry) {
      return;
    }
    hiddenWrappers.delete(wrapper);
    if (entry.opacity) {
      wrapper.style.setProperty("opacity", entry.opacity, entry.priority);
      return;
    }
    wrapper.style.removeProperty("opacity");
  }

  function restoreAllWrappers() {
    for (const wrapper of [...hiddenWrappers.keys()]) {
      restoreWrapper(wrapper);
    }
  }

  function restoreWrappersForVideo(video) {
    for (const [wrapper, entry] of [...hiddenWrappers.entries()]) {
      if (entry.video === video) {
        restoreWrapper(wrapper);
      }
    }
  }

  function restoreHiddenNativeFeedback() {
    const video = currentVideo(page)?.video;
    const player = video?.closest?.(".html5-video-player");
    const bezel = player?.querySelector?.(".ytp-bezel");
    if (!bezel) {
      restoreAllWrappers();
      return;
    }
    if (bezel.getClientRects().length === 0) {
      restoreWrapper(bezel.parentElement);
    }
  }

  function hideVisibleBezel(player, video) {
    const bezel = player.querySelector?.(".ytp-bezel");
    if (!bezel || bezel.getClientRects().length === 0) {
      return;
    }
    hideBezel(bezel, video);
  }

  function clearClickSequence() {
    lastVideoClick = null;
    doubleClickCandidate = null;
  }

  function clearFullscreenGuard(guard = fullscreenGuard) {
    if (!guard || fullscreenGuard !== guard) {
      return;
    }
    fullscreenGuard = null;
    if (guard.timer !== null && typeof page.clearTimeout === "function") {
      page.clearTimeout(guard.timer);
    }
    guard.video.removeEventListener("play", guard.onMediaChange);
    guard.video.removeEventListener("pause", guard.onMediaChange);
  }

  function applyFullscreenGuard(guard) {
    if (!active || fullscreenGuard !== guard) {
      return;
    }
    const player = guard.video.closest?.(".html5-video-player");
    if (!player || !guard.video.isConnected || guard.video.ended || currentVideo(page)?.video !== guard.video || isAdPlaying(player) || page.document.hidden || !page.document.hasFocus()) {
      clearFullscreenGuard(guard);
      return;
    }
    if (guard.pausedBefore) {
      if (!guard.video.paused) {
        guard.video.pause();
      }
      return;
    }
    if (guard.video.paused) {
      guard.video.play().catch(() => {});
    }
  }

  function startFullscreenGuard(video, pausedBefore) {
    clearFullscreenGuard();
    const guard = { video, pausedBefore, timer: null, onMediaChange: null };
    guard.onMediaChange = () => applyFullscreenGuard(guard);
    video.addEventListener("play", guard.onMediaChange);
    video.addEventListener("pause", guard.onMediaChange);
    if (typeof page.setTimeout === "function") {
      guard.timer = page.setTimeout(() => clearFullscreenGuard(guard), fullscreenGuardDuration);
    }
    fullscreenGuard = guard;
    applyFullscreenGuard(guard);
  }

  function recordClick(video, detail) {
    if (detail === 1) {
      lastVideoClick = { video, beforePaused: video.paused };
      doubleClickCandidate = null;
      return;
    }
    if (detail === 2 && lastVideoClick && lastVideoClick.video === video) {
      doubleClickCandidate = { video, beforePaused: lastVideoClick.beforePaused };
      lastVideoClick = null;
      return;
    }
    clearClickSequence();
  }

  function showFeedback(video, player, willPlay) {
    clearFeedback();
    hideVisibleBezel(player, video);
    const element = page.document.createElement("div");
    element.setAttribute("aria-hidden", "true");
    element.style.cssText = feedbackStyle;
    element.append(createIcon(page, willPlay));
    player.append(element);
    feedback = element;
    feedbackVideo = video;
    if (typeof element.animate !== "function") {
      removalTimer = page.setTimeout(() => removeFeedback(element), feedbackDuration);
      return element;
    }
    try {
      animation = element.animate([
        { opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.75 },
        { opacity: 0, offset: 1 }
      ], { duration: feedbackDuration, easing: "cubic-bezier(.05,0,0,1)", fill: "forwards" });
      animation.onfinish = () => removeFeedback(element);
    } catch (error) {
      console.warn("YT Focus Pause could not animate the playback icon", error);
      removalTimer = page.setTimeout(() => removeFeedback(element), feedbackDuration);
    }
    return element;
  }

  function handleKeyDown(event) {
    if (!active || !event.isTrusted || event.repeat) {
      return;
    }
    clearClickSequence();
    clearFullscreenGuard();
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || isEditable(page.document.activeElement) || !isPlaybackKey(event)) {
      pendingPlaybackKey = null;
      return;
    }
    const video = currentVideo(page)?.video;
    const player = video?.closest?.(".html5-video-player");
    if (!player || isAdPlaying(player)) {
      pendingPlaybackKey = null;
      return;
    }
    pendingPlaybackKey = { player, video, at: page.performance.now(), order: ++actionOrder };
    if (!feedback && hiddenWrappers.size === 0) {
      return;
    }
    // A keyboard action replaces any click feedback already on the player.
    clearFeedback();
    restoreAllWrappers();
    const bezel = player.querySelector?.(".ytp-bezel");
    if (!bezel) {
      return;
    }
    const animations = bezel.getAnimations?.() ?? [];
    let running = animations.find((item) => item.animationName?.includes?.("bezel"));
    if (!running) {
      running = animations[0];
    }
    showFirstVisibleFrame(bezel, running?.animationName);
  }

  function handlePointerDown(event) {
    if (!active || !event.isTrusted) {
      return;
    }
    clearFullscreenGuard();
    lastPointerType = event.pointerType ?? null;
    const mouse = lastPointerType === "mouse" || lastPointerType === null || lastPointerType === "";
    const plain = mouse && event.button === 0 && !event.shiftKey && !event.altKey &&
      !event.metaKey && !event.ctrlKey;
    const video = event.target.closest?.("video.html5-main-video");
    if (!plain || video !== currentVideo(page)?.video) {
      pendingPlaybackKey = null;
      clearClickSequence();
    }
  }

  function recentPlaybackKeyFor(player) {
    const pending = pendingPlaybackKey;
    if (!pending || pending.player !== player) {
      return null;
    }
    const replaced = pending.supersededFeedback && pending.supersededFeedback === feedback &&
      feedbackVideo === pending.video && lastClickAction &&
      lastClickAction.player === player && lastClickAction.video === pending.video &&
      lastClickAction.order > pending.order;
    if (!replaced && page.performance.now() - pending.at > playbackKeyWindow) {
      pendingPlaybackKey = null;
      return null;
    }
    pendingPlaybackKey = null;
    return pending;
  }

  function handleAnimationStart(event) {
    if (!active || !event.isTrusted) {
      return;
    }
    const bezel = event.target;
    if (!bezel.classList?.contains("ytp-bezel")) {
      return;
    }
    const player = currentMainPlayer(page, bezel);
    if (!player) {
      return;
    }
    const pending = recentPlaybackKeyFor(player);
    if (pending && pending.supersededFeedback === feedback &&
        lastClickAction && lastClickAction.player === player &&
        lastClickAction.video === pending.video && lastClickAction.order > pending.order) {
      // A later click already replaced this keyboard animation.
      hideBezel(bezel, currentVideo(page)?.video);
      return;
    }
    // Current keyboard or unrelated native feedback replaces our click overlay.
    clearFeedback();
    restoreWrapper(bezel.parentElement);
    if (!pending) {
      return;
    }
    showFirstVisibleFrame(bezel, event.animationName);
  }

  function handleDoubleClick(event) {
    if (!active || !event.isTrusted) {
      clearClickSequence();
      return;
    }
    const candidate = doubleClickCandidate;
    clearClickSequence();
    if (!candidate) {
      return;
    }
    const video = event.target.closest?.("video.html5-main-video");
    if (!video || video !== candidate.video || currentVideo(page)?.video !== video) {
      return;
    }
    clearFeedback();
    startFullscreenGuard(video, candidate.beforePaused);
  }

  function handleFullscreenChange() {
    if (fullscreenGuard) {
      applyFullscreenGuard(fullscreenGuard);
    }
  }

  function setActive(value) {
    const nextActive = Boolean(value);
    if (active === nextActive) {
      return;
    }
    active = nextActive;
    if (active) {
      return;
    }
    pendingPlaybackKey = null;
    lastClickAction = null;
    lastPointerType = null;
    clearClickSequence();
    clearFullscreenGuard();
    clearFeedback();
    restoreAllWrappers();
  }

  function clear(video = null) {
    if (!video) {
      pendingPlaybackKey = null;
      lastClickAction = null;
      lastPointerType = null;
      clearClickSequence();
      clearFullscreenGuard();
      clearFeedback();
      restoreAllWrappers();
      return;
    }
    if (fullscreenGuard && fullscreenGuard.video === video) {
      clearFullscreenGuard();
    }
    if (feedbackVideo === video) {
      clearFeedback();
    }
    restoreWrappersForVideo(video);
    if (lastVideoClick && lastVideoClick.video === video || doubleClickCandidate && doubleClickCandidate.video === video) {
      clearClickSequence();
    }
    if (pendingPlaybackKey && pendingPlaybackKey.video === video) {
      pendingPlaybackKey = null;
    }
    if (lastClickAction && lastClickAction.video === video) {
      lastClickAction = null;
    }
  }

  function noteProtectedClick(video, detail) {
    if (!active) {
      return;
    }
    if (lastPointerType === "touch" || lastPointerType === "pen" || currentVideo(page)?.video !== video) {
      clearClickSequence();
      return;
    }
    const player = video.closest?.(".html5-video-player");
    if (!player || isAdPlaying(player) || hasOpenPlayerPanel(player)) {
      clearClickSequence();
      return;
    }
    recordClick(video, detail);
  }

  function handleClick(event) {
    const pointerType = lastPointerType;
    lastPointerType = null;
    if (!active || pointerType === "touch" || pointerType === "pen" || !isPlainPrimaryClick(event)) {
      clearClickSequence();
      return false;
    }
    const video = event.target.closest?.("video.html5-main-video");
    if (!video) {
      clearClickSequence();
      return false;
    }
    // Previews, inactive Shorts and other players must keep their own behavior.
    if (currentVideo(page)?.video !== video) {
      clearClickSequence();
      return false;
    }
    const player = video.closest?.(".html5-video-player");
    if (!player || typeof player.append !== "function" || isAdPlaying(player) ||
        hasOpenPlayerPanel(player)) {
      clearClickSequence();
      return false;
    }
    recordClick(video, event.detail);
    const clickedAt = page.performance.now();
    const pending = pendingPlaybackKey;
    const supersedes = pending && pending.player === player && pending.video === video &&
      clickedAt >= pending.at && clickedAt - pending.at <= supersededClickWindow;
    lastClickAction = { player, video, at: clickedAt, order: ++actionOrder };
    const willPlay = video.paused;
    const element = showFeedback(video, player, willPlay);
    if (supersedes && element) {
      // Tie the key to this exact overlay so a later click cannot revive it.
      pending.supersededFeedback = element;
    }
    if (willPlay) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
    // YouTube would otherwise run its delayed click handler and toggle again.
    event.preventDefault();
    event.stopImmediatePropagation();
    return true;
  }

  page.addEventListener("keydown", handleKeyDown, true);
  page.addEventListener("pointerdown", handlePointerDown, true);
  page.addEventListener("animationstart", handleAnimationStart, true);
  page.addEventListener("dblclick", handleDoubleClick, true);
  page.document.addEventListener("fullscreenchange", handleFullscreenChange, true);

  return { setActive, handleClick, clear, noteProtectedClick };
}
