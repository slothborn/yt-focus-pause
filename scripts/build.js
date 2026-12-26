import { copyFile, mkdir } from "node:fs/promises";
import { version } from "../package.json";
import { youtubePattern } from "../src/shared/browserApi.js";
import { iconPaths } from "../src/shared/icons.js";

export const locales = ["en", "pt_BR"];

const sharedManifest = {
  manifest_version: 3,
  default_locale: "en",
  name: "__MSG_extensionName__",
  version,
  description: "__MSG_description__",
  permissions: ["storage"],
  host_permissions: [youtubePattern],
  content_scripts: [{
    matches: [youtubePattern],
    js: ["content.js"],
    run_at: "document_start",
    all_frames: false,
  }],
  commands: {
    "toggle-enabled": {
      suggested_key: { default: "Alt+Shift+Y" },
      description: "__MSG_toggleCommand__",
    },
  },
  icons: iconPaths("enabled"),
  action: {
    default_title: "YT Focus Pause",
    default_popup: "popup.html",
    default_icon: iconPaths("enabled"),
  },
};

const targets = {
  chromium: { background: { service_worker: "background.js" } },
  firefox: {
    background: { scripts: ["background.js"] },
    browser_specific_settings: {
      gecko: {
        id: "yt-focus-pause@slothborn.github.io",
        strict_min_version: "140.0",
        data_collection_permissions: { required: ["none"] },
      },
    },
  },
};

const bundle = await Bun.build({
  entrypoints: ["src/content/index.js", "src/background/index.js", "src/popup/index.js"],
  naming: "[dir].js",
  target: "browser",
  format: "iife",
});
if (!bundle.success) {
  throw new AggregateError(bundle.logs, "Extension build failed");
}

for (const [browserName, settings] of Object.entries(targets)) {
  const folder = `dist/${browserName}`;
  for (const locale of locales) {
    const directory = `_locales/${locale}`;
    await mkdir(`${folder}/${directory}`, { recursive: true });
    await copyFile(`src/${directory}/messages.json`, `${folder}/${directory}/messages.json`);
  }
  await mkdir(`${folder}/icons`, { recursive: true });
  for (const state of ["enabled", "disabled"]) {
    for (const path of Object.values(iconPaths(state))) {
      await copyFile(`src/assets/${path}`, `${folder}/${path}`);
    }
  }
  for (const file of ["popup.html", "popup.css"]) {
    await copyFile(`src/popup/${file}`, `${folder}/${file}`);
  }
  for (const script of bundle.outputs) {
    await Bun.write(`${folder}/${script.path}`, script);
  }
  const manifest = { ...sharedManifest, ...settings };
  await Bun.write(`${folder}/manifest.json`, JSON.stringify(manifest, null, 2) + "\n");
}
