import { copyFileSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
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
const protectedSourceFiles = {
  main: new Set(),
  tma: new Set([
    "src/platform/login.js",
    "src/platform/payment.js"
  ]),
  wechat: new Set([
    "src/platform/login.js",
    "src/platform/payment.js"
  ]),
  alipay: new Set([
    "src/app.config.js",
    "src/platform/login.js",
    "src/platform/payment.js"
  ]),
  douyin: new Set([
    "src/app.config.js",
    "src/platform/login.js",
    "src/platform/payment.js"
  ]),
  qq: new Set([
    "src/app.config.js",
    "src/platform/login.js",
    "src/platform/payment.js"
  ]),
  apk: new Set([
    "src/app.jsx",
    "src/hooks/useAuthState.js",
    "src/hooks/useAuthStatus.js",
    "src/pages/agent/index.jsx",
    "src/pages/index/index.jsx",
    "src/pages/login/index.jsx",
    "src/pages/mine/index.jsx",
    "src/pages/wallet/index.jsx",
    "src/pages/workflow-cases/index.jsx",
    "src/pages/workflow-linear/index.jsx",
    "src/pages/workflow-purchases/index.jsx",
    "src/pages/workflow-runs/detail/index.jsx",
    "src/pages/works/index.jsx",
    "src/platform/deeplink.js",
    "src/platform/externalAuth.js",
    "src/platform/login.js",
    "src/platform/payment.js",
    "src/services/api.js",
    "src/utils/storage.js"
  ])
};

function toPosix(file) {
  return file.replace(/\\/g, "/");
}

function listFiles(directory) {
  return readdirSync(directory).flatMap((name) => {
    const file = resolve(directory, name);
    return statSync(file).isDirectory() ? listFiles(file) : [file];
  });
}

const sourceFiles = listFiles(resolve(sourceRoot, "src"));
const sharedSourceFiles = sourceFiles.map((file) => toPosix(relative(sourceRoot, file)));
const requiredLoginExports = [
  "readTelegramLaunchParams",
  "getTelegramInitDataFromLaunchParams",
  "getTelegramUserFromInitData"
];

function source(file) {
  return readFileSync(resolve(sourceRoot, file), "utf8");
}

function updateFile(file, transform) {
  const before = readFileSync(file, "utf8");
  const after = transform(before);
  if (after !== before) writeFileSync(file, after, "utf8");
}

const sourceReadme = source("README.md");
const changelogHeading = "## Changelog";
const changelogStart = sourceReadme.indexOf(`\n${changelogHeading}\n`);
const appChangelog = changelogStart >= 0 ? sourceReadme.slice(changelogStart + 1).trim() : "";
if (!appChangelog) throw new Error("Unable to locate App Changelog.");

for (const { branch, targetRoot } of targets) {
  const protectedFiles = protectedSourceFiles[branch];
  if (!protectedFiles) throw new Error(`${branch}: protected source file policy missing.`);
  for (const file of sharedSourceFiles) {
    if (protectedFiles.has(file)) continue;
    const destination = resolve(targetRoot, file);
    mkdirSync(dirname(destination), { recursive: true });
    copyFileSync(resolve(sourceRoot, file), destination);
  }
  const loginSource = readFileSync(resolve(targetRoot, "src/platform/login.js"), "utf8");
  for (const exportName of requiredLoginExports) {
    if (!loginSource.includes(`export function ${exportName}`)) {
      throw new Error(`${branch}: platform login module must export ${exportName}.`);
    }
  }
  copyFileSync(resolve(sourceRoot, "scripts/verify-generation-core-upgrades.mjs"), resolve(targetRoot, "scripts/verify-generation-core-upgrades.mjs"));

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
  sharedSourceFiles,
  protectedSourceFiles: Object.fromEntries(
    targets.map(({ branch }) => [branch, [...protectedSourceFiles[branch]]])
  ),
  patched: ["README.md", "package.json", "scripts/verify-runtime-contract.mjs"]
}, null, 2));
