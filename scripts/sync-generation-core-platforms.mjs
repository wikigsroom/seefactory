import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceRoot = resolve(root, "app");
const branches = ["main", "tma", "wechat", "alipay", "douyin", "qq", "apk"];
const requestedTargetRoots = process.argv.slice(2).filter(Boolean);
const targets = requestedTargetRoots.length
  ? requestedTargetRoots.map((target) => ({
    branch: basename(resolve(target)),
    targetRoot: resolve(target)
  }))
  : branches.map((branch) => ({
    branch,
    targetRoot: resolve(root, "frontend", branch)
  }));
const sharedFiles = [
  "src/pages/tool/index.jsx",
  "src/pages/work-detail/index.jsx",
  "src/components/WorkMedia.jsx",
  "src/utils/upload.js"
];

function source(file) {
  return readFileSync(resolve(sourceRoot, file), "utf8");
}

function updateFile(file, transform) {
  const before = readFileSync(file, "utf8");
  const after = transform(before);
  if (after !== before) writeFileSync(file, after, "utf8");
}

const sourceApi = source("src/services/api.js");
const apiFunctions = sourceApi.match(/export async function prepareWorkReuseContext[\s\S]*?(?=export async function createGenerationTask)/)?.[0];
if (!apiFunctions) throw new Error("Unable to locate generation reuse API block.");

const sourceCss = source("src/app.css");
const sourceReadme = source("README.md");
const changelogHeading = "## Changelog";
const changelogStart = sourceReadme.indexOf(`\n${changelogHeading}\n`);
const appChangelog = changelogStart >= 0 ? sourceReadme.slice(changelogStart + 1).trim() : "";
if (!appChangelog) throw new Error("Unable to locate App Changelog.");
const channelStart = sourceCss.indexOf(".tool-channel-head {");
const channelEnd = sourceCss.indexOf("\n.tool-option-grid {", channelStart);
const mediaStart = sourceCss.indexOf(".interactive-media-frame.previewing {");
const mediaEnd = sourceCss.indexOf("\n.video-preview-badge {", mediaStart);
if ([channelStart, channelEnd, mediaStart, mediaEnd].some((value) => value < 0)) {
  throw new Error("Unable to locate generation core CSS blocks.");
}
const cssBlock = [
  "/* generation-core-sync:start */",
  sourceCss.slice(channelStart, channelEnd).trim(),
  sourceCss.slice(mediaStart, mediaEnd).trim(),
  "/* generation-core-sync:end */"
].join("\n\n");

for (const { branch, targetRoot } of targets) {
  for (const file of sharedFiles) copyFileSync(resolve(sourceRoot, file), resolve(targetRoot, file));
  copyFileSync(resolve(sourceRoot, "scripts/verify-generation-core-upgrades.mjs"), resolve(targetRoot, "scripts/verify-generation-core-upgrades.mjs"));

  updateFile(resolve(targetRoot, "src/services/api.js"), (value) => {
    let next = value;
    if (!next.includes("export async function prepareWorkReuseContext")) {
      const anchor = "export async function createGenerationTask(payload)";
      if (!next.includes(anchor)) throw new Error(`${branch}: API generation task anchor missing.`);
      next = next.replace(anchor, `${apiFunctions}${anchor}`);
    }
    if (!/export function toApiWork\(item\)[\s\S]*?return normalizeWorkMedia\(\{\s*\.\.\.item,/.test(next)) {
      next = next.replace(
        /(export function toApiWork\(item\) \{[\s\S]*?return normalizeWorkMedia\(\{\r?\n)(\s*)/,
        "$1$2...item,\n$2"
      );
    }
    return next;
  });

  updateFile(resolve(targetRoot, "src/app.css"), (value) => {
    const withoutPrevious = value.replace(/\n?\/\* generation-core-sync:start \*\/[\s\S]*?\/\* generation-core-sync:end \*\/\n?/g, "\n");
    return `${withoutPrevious.trimEnd()}\n\n${cssBlock}\n`;
  });

  updateFile(resolve(targetRoot, "README.md"), (value) => {
    if (value.includes("### 2026-07-17 - 生成核心六项能力")) return value;
    return `${value.trimEnd()}\n\n${appChangelog}\n`;
  });

  updateFile(resolve(targetRoot, "package.json"), (value) => {
    const pkg = JSON.parse(value);
    pkg.scripts["verify:generation-core-upgrades"] = "node scripts/verify-generation-core-upgrades.mjs";
    if (typeof pkg.scripts.verify === "string" && !pkg.scripts.verify.includes("verify:generation-core-upgrades")) {
      pkg.scripts.verify = pkg.scripts.verify.replace(
        "pnpm verify:branch-diff",
        "pnpm verify:generation-core-upgrades && pnpm verify:branch-diff"
      );
    }
    return `${JSON.stringify(pkg, null, 2)}\n`;
  });

  updateFile(resolve(targetRoot, "scripts/verify-runtime-contract.mjs"), (value) => value
    .replace('"modelKey: effectiveModel,"', '"...(channelOffers.length ? {} : { model: effectiveModel })"')
    .replace('"params: { style, ratio, resolution: effectiveResolution, size: effectiveResolution, duration, model: effectiveModel, count: 1 }"', '"const generationParams = {",\n  "const generationRequestPayload = {"')
    .replace('"pnpm verify:runtime-contract && pnpm verify:env-example && pnpm verify:feedback-system && pnpm verify:branch-diff && pnpm build:all"', '"pnpm verify:runtime-contract && pnpm verify:env-example && pnpm verify:feedback-system && pnpm verify:generation-core-upgrades && pnpm verify:branch-diff && pnpm build:all"')
    .replace('"\\"verify:branch-diff\\"",', '"\\"verify:branch-diff\\"",\n  "\\"verify:generation-core-upgrades\\"",'));
}

console.log(JSON.stringify({
  targets: targets.map(({ branch, targetRoot }) => ({ branch, targetRoot })),
  sharedFiles,
  patched: ["README.md", "src/services/api.js", "src/app.css", "package.json", "scripts/verify-runtime-contract.mjs"]
}, null, 2));
