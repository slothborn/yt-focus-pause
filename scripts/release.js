import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { $ } from "bun";
import { name, version } from "../package.json";

if (process.env.GITHUB_REF_TYPE === "tag") {
  assert.equal(process.env.GITHUB_REF_NAME, `v${version}`, "Release tag must match package.json");
}

async function archive(output, files) {
  const bytes = await $`zip -q -X -MM - ${files.sort()}`.bytes();
  await Bun.write(output, bytes);
  await $`unzip -tq ${output}`.quiet();
  console.log(`${output} (${files.length} files)`);
}

const source = `dist/${name}-source.zip`;
const inputs = new Bun.Glob("{src,tests}/**/*.{js,html,css,json,png,svg}");
await archive(source, [
  "BUILDING.md", "README.md", "LICENSE", "package.json", "scripts/build.js", "scripts/package.js",
  ...inputs.scanSync({ onlyFiles: true }),
]);

// Reviewers must be able to rebuild both packages from the source ZIP alone.
await mkdir("temp", { recursive: true });
if (!await Bun.file("temp/.gitignore").exists()) {
  await writeFile("temp/.gitignore", "*\n");
}
const scratch = await mkdtemp("temp/verify-");
try {
  await $`unzip -q ${source} -d ${scratch}`;
  await $`bun run build`.cwd(scratch);
  for (const [target, extension] of [["firefox", "xpi"], ["chromium", "zip"]]) {
    const submitted = `${scratch}/${target}`;
    await $`unzip -q dist/${name}-${target}.${extension} -d ${submitted}`;
    await $`diff -r ${submitted} ${scratch}/dist/${target}`;
  }
} finally {
  await rm(scratch, { recursive: true });
}

async function verifyImage(path, width, height) {
  const header = Buffer.from(await Bun.file(path).slice(0, 26).arrayBuffer());
  assert.equal(header.toString("hex", 0, 8), "89504e470d0a1a0a", path);
  assert.equal(header.readUInt32BE(16), width, path);
  assert.equal(header.readUInt32BE(20), height, path);
  assert.equal(header[24], 8, path);
  if (width !== 128) {
    assert.equal(header[25], 2, `Use RGB without transparency for ${path}`);
  }
}

const storeFiles = ["store/README.md", "store/icon.png", "site/index.html"];
await verifyImage("store/icon.png", 128, 128);
const sizes = {
  focus: [1280, 800], exception: [1280, 800], manual: [1280, 800],
  small: [440, 280], marquee: [1400, 560],
};
for (const locale of ["en", "pt-BR"]) {
  const folder = `store/${locale}`;
  const listings = await Bun.file(`${folder}/listing.md`).text();
  const catalog = await Bun.file(`src/_locales/${locale.replace("-", "_")}/messages.json`).json();
  assert.ok(listings.includes(catalog.description.message), `Update the summary in ${folder}`);
  storeFiles.push(`${folder}/listing.md`);
  for (const [image, dimensions] of Object.entries(sizes)) {
    const path = `${folder}/${image}.png`;
    await verifyImage(path, ...dimensions);
    storeFiles.push(path);
  }
}
await archive(`dist/${name}-store.zip`, storeFiles);
console.log(`Verified ${name} ${version} against both extracted browser packages.`);
