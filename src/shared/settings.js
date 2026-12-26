export const featureDefaults = {
  pauseOnTabSwitch: true,
  pauseOnWindowBlur: true,
  resumeOnReturn: true,
  keepManualPauses: true,
  protectFocusClick: true,
  showBadges: true,
  useShortcut: true,
  instantPlayPause: false,
};

export const settingsDefaults = { enabled: true, ...featureDefaults };
