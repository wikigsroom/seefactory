import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const targetName = process.argv[2];
const deploy = process.argv.includes("--deploy");
const pnpm = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const sshHost = process.env.SEEFACTORY_SSH_HOST || "JP-HOST";
const deployDir = path.join(root, ".deploy");
const localSecretPath = path.join(deployDir, "seefactory.local.json");
const productionApiBase = "https://api.seefactory.xyz/api/v1";
const productionGoogleClientId = "924770590253-jnc2789egcio9l2rso6ssu50lifmmapt.apps.googleusercontent.com";
const productionXRedirectUri = `${productionApiBase}/auth/h5/x-callback`;

const targets = {
  app: {
    sourceDir: "frontend/main",
    branch: "main",
    buildScript: "build:h5:prod",
    runtimeTarget: "h5",
    domain: "app.seefactory.xyz",
    remoteRoot: "/www/wwwroot/app.seefactory.xyz",
    archivePrefix: "frontend-app",
    requiredIndexMarkers: [],
    forbiddenIndexMarkers: [
      "seeFactoryTgLaunchParams",
      "__SEEFACTORY_TG_LAUNCH_PARAMS__",
      "#/pages/index/index?tgLaunch=",
      "http://127.0.0.1",
      "localhost:10087",
      "43.165.167.179:31087"
    ],
    forbiddenDistMarkers: [
      "telegram-web-app.js",
      "telegram.org/js",
      "telegram-web",
      "-app.js?62",
      "seeFactoryTgLaunchParams",
      "__SEEFACTORY_TG_LAUNCH_PARAMS__",
      "#/pages/index/index?tgLaunch="
    ],
    requiredRemoteMarkers: []
  },
  tma: {
    sourceDir: "frontend/tma",
    branch: "tma",
    buildScript: "build:tma:prod",
    runtimeTarget: "telegram-tma",
    domain: "tma.seefactory.xyz",
    remoteRoot: "/www/wwwroot/tma.seefactory.xyz",
    archivePrefix: "frontend-tma",
    requiredIndexMarkers: [
      "seeFactoryTgLaunchParams",
      "__SEEFACTORY_TG_LAUNCH_PARAMS__",
      "#/pages/index/index?tgLaunch="
    ],
    forbiddenIndexMarkers: [
      "http://127.0.0.1",
      "localhost:10087",
      "43.165.167.179:31087"
    ],
    requiredRemoteMarkers: [
      "seeFactoryTgLaunchParams",
      "#/pages/index/index?tgLaunch="
    ]
  }
};

function fail(message) {
  console.error(message);
  process.exit(1);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: options.capture ? "pipe" : "inherit",
    encoding: "utf8",
    shell: process.platform === "win32" && options.shell !== false,
    env: { ...process.env, ...(options.env || {}) }
  });
  if (result.status !== 0) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    process.exit(result.status || 1);
  }
  return (result.stdout || "").trim();
}

function git(sourceDir, args, capture = true) {
  return run("git", ["-C", path.join(root, sourceDir), ...args], { capture, shell: false });
}

function assertCleanBranch(target) {
  const branch = git(target.sourceDir, ["rev-parse", "--abbrev-ref", "HEAD"]);
  assert.equal(branch, target.branch, `${target.sourceDir} must be on branch ${target.branch}, got ${branch}.`);

  const status = git(target.sourceDir, ["status", "--short"]);
  assert.equal(status, "", `${target.sourceDir} must be clean before deployment.\n${status}`);
}

function verifyDist(target, distDir) {
  const indexPath = path.join(distDir, "index.html");
  assert.ok(fs.existsSync(indexPath), `${target.sourceDir}/dist/index.html must exist.`);
  const index = fs.readFileSync(indexPath, "utf8");
  for (const marker of target.requiredIndexMarkers) {
    assert.ok(index.includes(marker), `${target.domain} dist/index.html must include ${marker}.`);
  }
  for (const marker of target.forbiddenIndexMarkers) {
    assert.ok(!index.includes(marker), `${target.domain} dist/index.html must not include ${marker}.`);
  }
  const textFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (/\.(?:html|js|css|json)$/i.test(entry.name)) {
        textFiles.push(fullPath);
      }
    }
  };
  walk(distDir);
  const joined = textFiles.map((file) => fs.readFileSync(file, "utf8")).join("\n");
  for (const marker of target.forbiddenDistMarkers || []) {
    assert.ok(!joined.includes(marker), `${target.domain} production dist must not include ${marker}.`);
  }
}

function build(target) {
  run(pnpm, ["--dir", path.join(root, target.sourceDir), target.buildScript], {
    env: {
      SEEFACTORY_API_BASE: productionApiBase,
      SEEFACTORY_GOOGLE_CLIENT_ID: target.runtimeTarget === "h5" ? productionGoogleClientId : process.env.SEEFACTORY_GOOGLE_CLIENT_ID || "",
      SEEFACTORY_X_REDIRECT_URI: target.runtimeTarget === "h5" ? productionXRedirectUri : process.env.SEEFACTORY_X_REDIRECT_URI || "",
      SEEFACTORY_DEV_LOGIN_ENABLED: "false",
      SEEFACTORY_RUNTIME_TARGET: target.runtimeTarget
    }
  });
}

function pack(target, distDir) {
  fs.mkdirSync(deployDir, { recursive: true });
  const version = String(Date.now());
  const archive = path.join(deployDir, `${target.archivePrefix}-${version}.tgz`);
  run("tar", ["-czf", archive, "-C", distDir, "."], { shell: false });
  return { archive, version };
}

function deployArchive(target, archive) {
  if (fs.existsSync(localSecretPath)) {
    run("python", [
      path.join(root, "scripts", "deploy-static-site.py"),
      "--config", localSecretPath,
      "--host", sshHost,
      "--archive", archive,
      "--remote-root", target.remoteRoot,
      "--domain", target.domain
    ], { shell: false });
    return;
  }

  const remoteArchive = `/tmp/${path.basename(archive)}`;
  run("scp", [archive, `${sshHost}:${remoteArchive}`], { shell: false });
  const remoteCommands = [
    "set -e",
    `target='${target.remoteRoot}'`,
    `archive='${remoteArchive}'`,
    `test "$target" = '${target.remoteRoot}'`,
    "mkdir -p \"$target\"",
    "find \"$target\" -mindepth 1 ! -name '.user.ini' -exec rm -rf {} +",
    "tar -xzf \"$archive\" -C \"$target\"",
    "rm -f \"$archive\"",
    "find \"$target\" -mindepth 1 ! -name '.user.ini' -exec chown -R www:www {} + 2>/dev/null || true"
  ];
  for (const marker of target.requiredRemoteMarkers || []) {
    remoteCommands.push(`grep -q ${JSON.stringify(marker)} "$target/index.html"`);
  }
  const remoteScript = remoteCommands.join("; ");
  run("ssh", [sshHost, remoteScript], { shell: false });
}

if (!targetName || !targets[targetName]) {
  fail(`Usage: node scripts/deploy-frontend.mjs ${Object.keys(targets).join("|")} [--deploy]`);
}

const target = targets[targetName];
const sourceRoot = path.join(root, target.sourceDir);
const distDir = path.join(sourceRoot, "dist");

assertCleanBranch(target);
build(target);
verifyDist(target, distDir);
const { archive, version } = pack(target, distDir);

if (deploy) {
  deployArchive(target, archive);
}

console.log(JSON.stringify({
  target: targetName,
  domain: target.domain,
  sourceDir: target.sourceDir,
  branch: target.branch,
  archive,
  version,
  deployed: deploy
}, null, 2));
