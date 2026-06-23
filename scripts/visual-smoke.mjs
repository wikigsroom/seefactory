import { existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import os from "node:os";

const defaultUrls = [
  "https://app.seefactory.xyz",
  "https://tma.seefactory.xyz",
  "https://admin.seefactory.xyz",
  "https://seefactory.xyz"
];

const viewports = [
  { name: "iphone14", width: 390, height: 844 },
  { name: "desktop", width: 1440, height: 1000 }
];

function candidateBrowsers() {
  const home = os.homedir();
  const platform = os.platform();
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  if (platform === "win32") {
    candidates.push(
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      join(home, "AppData\\Local\\Google\\Chrome\\Application\\chrome.exe"),
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      join(home, "AppData\\Local\\Microsoft\\Edge\\Application\\msedge.exe")
    );
  } else if (platform === "darwin") {
    candidates.push(
      "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
      "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
    );
  } else {
    candidates.push(
      "/usr/bin/google-chrome",
      "/usr/bin/google-chrome-stable",
      "/usr/bin/chromium",
      "/usr/bin/chromium-browser",
      "/usr/bin/microsoft-edge"
    );
  }
  return candidates;
}

function findBrowser() {
  return candidateBrowsers().find((candidate) => candidate && existsSync(candidate));
}

function safeName(value) {
  return value.replace(/^https?:\/\//, "").replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "");
}

function configuredUrls() {
  const raw = process.env.VISUAL_SMOKE_URLS;
  if (!raw) return defaultUrls;
  return raw.split(",").map((item) => item.trim()).filter(Boolean);
}

const browser = findBrowser();
if (!browser) {
  const message = "No Chrome/Edge executable found. Set CHROME_BIN or run on a machine with Chrome/Edge to execute visual smoke screenshots.";
  if (process.env.VISUAL_SMOKE_REQUIRED === "1") {
    throw new Error(message);
  }
  console.log(JSON.stringify({ skipped: true, reason: message }, null, 2));
  process.exit(0);
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const outputDir = resolve(".visual-smoke", timestamp);
mkdirSync(outputDir, { recursive: true });
const chromeTimeoutMs = Number(process.env.VISUAL_SMOKE_TIMEOUT_MS || 120_000);
const virtualTimeBudgetMs = Number(process.env.VISUAL_SMOKE_VIRTUAL_TIME_BUDGET_MS || 8000);

const results = [];
for (const url of configuredUrls()) {
  for (const viewport of viewports) {
    const screenshotPath = join(outputDir, `${safeName(url)}-${viewport.name}.png`);
    const profileDir = join(outputDir, `profile-${safeName(url)}-${viewport.name}`);
    mkdirSync(profileDir, { recursive: true });
    const args = [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      "--hide-scrollbars",
      "--ignore-certificate-errors",
      "--disable-background-networking",
      "--disable-dev-shm-usage",
      `--user-data-dir=${profileDir}`,
      `--window-size=${viewport.width},${viewport.height}`,
      `--virtual-time-budget=${virtualTimeBudgetMs}`,
      `--screenshot=${screenshotPath}`,
      url
    ];
    if (os.platform() !== "win32") args.unshift("--no-sandbox");
    const result = spawnSync(browser, args, {
      encoding: "utf8",
      timeout: chromeTimeoutMs
    });
    if (result.error) {
      results.push({
        url,
        viewport: viewport.name,
        width: viewport.width,
        height: viewport.height,
        screenshotPath,
        bytes: existsSync(screenshotPath) ? statSync(screenshotPath).size : 0,
        status: null,
        ok: false,
        stderr: result.error.message
      });
      continue;
    }
    const exists = existsSync(screenshotPath);
    const size = exists ? statSync(screenshotPath).size : 0;
    const ok = result.status === 0 && exists && size > Number(process.env.VISUAL_SMOKE_MIN_BYTES || 8000);
    results.push({
      url,
      viewport: viewport.name,
      width: viewport.width,
      height: viewport.height,
      screenshotPath,
      bytes: size,
      status: result.status,
      ok,
      stderr: ok ? undefined : String(result.stderr || "").slice(0, 800)
    });
  }
}

const failed = results.filter((item) => !item.ok);
console.log(JSON.stringify({
  browser,
  outputDir,
  screenshots: readdirSync(outputDir).filter((file) => file.endsWith(".png")).length,
  results
}, null, 2));

if (failed.length) {
  throw new Error(`Visual smoke failed for ${failed.length} screenshot(s).`);
}
