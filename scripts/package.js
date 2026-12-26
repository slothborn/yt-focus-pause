import { locales } from "./build.js";
import { $ } from "bun";
import assert from "node:assert/strict";
import { iconPaths } from "../src/shared/icons.js";
import { version } from "../package.json";

function validateManifest(manifest, target) {
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.version, version);
  const components = version.split(".");
  assert.ok(components.length <= 4 && components.some((part) => Number(part) > 0));
  for (const part of components) {
    assert.match(part, /^(0|[1-9][0-9]{0,4})$/);
    assert.ok(Number(part) <= 65535);
  }
  assert.equal(manifest.default_locale, "en");
  assert.equal(manifest.name, "__MSG_extensionName__");
  assert.equal(manifest.description, "__MSG_description__");
  assert.deepEqual(manifest.permissions, ["storage"]);
  assert.deepEqual(manifest.host_permissions, ["https://www.youtube.com/*"]);
  assert.deepEqual(manifest.content_scripts, [{
    matches: ["https://www.youtube.com/*"],
    js: ["content.js"],
    run_at: "document_start",
    all_frames: false,
  }]);
  assert.equal(manifest.action.default_popup, "popup.html");
  assert.deepEqual(manifest.action.default_icon, iconPaths("enabled"));
  assert.deepEqual(manifest.icons, iconPaths("enabled"));
  assert.ok(manifest.commands["toggle-enabled"].description);
  if (target === "firefox") {
    assert.deepEqual(manifest.background, { scripts: ["background.js"] });
    const { gecko } = manifest.browser_specific_settings;
    assert.equal(gecko.id, "yt-focus-pause@slothborn.github.io");
    assert.ok(gecko.strict_min_version);
    assert.deepEqual(gecko.data_collection_permissions.required, ["none"]);
    return;
  }
  assert.deepEqual(manifest.background, { service_worker: "background.js" });
  assert.equal(manifest.browser_specific_settings, undefined);
}

// Package a fixed list, never stale files from a previous build or archive.
const files = [
  "manifest.json", "background.js", "content.js", "popup.html", "popup.css", "popup.js",
  ...locales.map((locale) => `_locales/${locale}/messages.json`),
  ...Object.values(iconPaths("enabled")),
  ...Object.values(iconPaths("disabled")),
];

for (const [target, suffix] of Object.entries({ chromium: "zip", firefox: "xpi" })) {
  const folder = `dist/${target}`;
  const output = `dist/yt-focus-pause-${target}.${suffix}`;
  validateManifest(await Bun.file(`${folder}/manifest.json`).json(), target);
  for (const file of files) {
    assert.ok(Bun.file(`${folder}/${file}`).size > 0, `Missing or empty: ${file}`);
  }
  const archive = await $`zip -q -X - ${files}`.cwd(folder).bytes();
  await Bun.write(output, archive);
  await $`unzip -tq ${output}`.quiet();
  const contents = await $`unzip -Z1 ${output}`.text();
  assert.deepEqual(contents.trim().split("\n").sort(), [...files].sort());
  console.log(`${output} (${files.length} files, ${archive.length} bytes)`);
}
