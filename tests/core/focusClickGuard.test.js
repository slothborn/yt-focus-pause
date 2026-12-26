import { expect, test } from "bun:test";
import { createFocusClickGuard } from "../../src/core/focusClickGuard.js";

const press = { time: 25, isTrusted: true, button: 0, onVideo: true, focused: true };

test("quick and held clicks consume only the first press after focus", () => {
  for (const releaseTime of [30, 425]) {
    const guard = createFocusClickGuard();
    guard.focus(0);
    guard.pointerDown(press);
    expect(guard.consumeClick({ ...press, time: releaseTime })).toBe(true);
    guard.pointerDown({ ...press, time: releaseTime + 1 });
    expect(guard.consumeClick(press)).toBe(false);
  }
});

test("a new press consumes the focus window even if the first never clicked", () => {
  const guard = createFocusClickGuard();
  guard.focus(0);
  guard.pointerDown(press);
  guard.pointerDown(press);
  expect(guard.consumeClick(press)).toBe(false);
});

test("a press can precede window focus", () => {
  const guard = createFocusClickGuard();
  guard.pointerDown({ ...press, focused: false });
  guard.focus(30);
  expect(guard.consumeClick(press)).toBe(true);
  guard.pointerDown({ ...press, time: 40 });
  expect(guard.consumeClick(press)).toBe(false);
});

test("Alt+Tab does not swallow later presses", () => {
  const guard = createFocusClickGuard(20);
  guard.focus(0);
  guard.pointerDown(press);
  expect(guard.consumeClick(press)).toBe(false);
});

test("a press before focus with no click cannot arm the next press", () => {
  for (const button of [0, 1, 2]) {
    const guard = createFocusClickGuard();
    guard.pointerDown({ ...press, focused: false, button });
    guard.focus(30);
    guard.pointerDown({ ...press, time: 60 });
    expect(guard.consumeClick(press)).toBe(false);
  }
});

test("reject non-primary, synthetic, preview and unrelated targets at both ends", () => {
  for (const change of [{ button: 2 }, { isTrusted: false }, { inlinePreview: true }, { onVideo: false }]) {
    const guard = createFocusClickGuard();
    guard.focus(0);
    guard.pointerDown({ ...press, ...change });
    expect(guard.consumeClick(press)).toBe(false);
    guard.focus(0);
    guard.pointerDown(press);
    expect(guard.consumeClick({ ...press, ...change })).toBe(false);
  }
});

test("blur or pointercancel clears both focus and pending press", () => {
  const guard = createFocusClickGuard();
  guard.focus(0);
  guard.reset();
  guard.pointerDown(press);
  expect(guard.consumeClick(press)).toBe(false);
  guard.focus(0);
  guard.pointerDown(press);
  guard.reset();
  expect(guard.consumeClick(press)).toBe(false);
});

test("larger timestamp inversions use the handler interval", () => {
  const guard = createFocusClickGuard();
  guard.focus(200, 210);
  guard.pointerDown({ ...press, handledAt: 215 });
  expect(guard.consumeClick(press)).toBe(true);
  guard.focus(300, 310);
  guard.pointerDown({ ...press, handledAt: 415 });
  expect(guard.consumeClick(press)).toBe(false);
});
