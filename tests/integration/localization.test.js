import { expect, test } from "bun:test";
import english from "../../src/_locales/en/messages.json";
import portuguese from "../../src/_locales/pt_BR/messages.json";
import { featureDefaults } from "../../src/shared/settings.js";

test("both store locales cover the popup, manifest and toolbar", async () => {
  const html = await Bun.file("src/popup/popup.html").text();
  const popup = await Bun.file("src/popup/popup.js").text();
  const labels = Array.from(html.matchAll(/data-message="(\w+)"/g), (match) => match[1]);
  const dynamic = Array.from(popup.matchAll(/message\("(\w+)"\)/g), (match) => match[1]);
  const keys = new Set([...labels, ...dynamic, "language", "extensionName", "description", "toggleCommand", "excepted"]);
  for (const feature of Object.keys(featureDefaults)) {
    expect(labels).toContain(feature);
    expect(html).toContain(`id="${feature}"`);
  }
  for (const messages of [english, portuguese]) {
    expect(new Set(Object.keys(messages))).toEqual(keys);
    expect(messages.extensionName.message.length).toBeLessThanOrEqual(75);
    expect(messages.description.message.length).toBeLessThanOrEqual(132);
    for (const key of keys) {
      expect(messages[key].message.trim()).not.toBe("");
    }
  }
});
