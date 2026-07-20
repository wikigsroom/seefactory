import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawn } from "node:child_process";
import os from "node:os";

const defaultUrls = [
  "https://app.seefactory.xyz",
  "https://tma.seefactory.xyz",
  "https://admin.seefactory.xyz",
  "https://seefactory.xyz"
];

const viewports = [
  {
    name: "iphone14",
    width: 390,
    height: 844,
    mobile: true,
    deviceScaleFactor: 1,
    userAgent:
      "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1"
  },
  { name: "desktop", width: 1440, height: 1000, mobile: false, deviceScaleFactor: 1 }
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pickPort() {
  return Number(process.env.VISUAL_SMOKE_CDP_PORT || 9400 + Math.floor(Math.random() * 400));
}

async function fetchJsonWithRetry(port, pathname) {
  const deadline = Date.now() + Number(process.env.VISUAL_SMOKE_TIMEOUT_MS || 120_000);
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}${pathname}`);
      if (response.ok) return response.json();
    } catch (_) {
      // Chrome may still be opening the remote debugging endpoint.
    }
    await sleep(250);
  }
  throw new Error("Chrome DevTools endpoint did not become ready.");
}

function eventText(event) {
  const value = event && "data" in event ? event.data : event;
  if (typeof value === "string") return value;
  if (value instanceof ArrayBuffer) return Buffer.from(value).toString("utf8");
  if (ArrayBuffer.isView(value)) return Buffer.from(value.buffer).toString("utf8");
  return String(value);
}

let commandId = 0;

function wsCall(ws, method, params = {}, timeoutMs = 20_000) {
  const id = ++commandId;
  ws.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener("message", onMessage);
      reject(new Error(`${method} timed out.`));
    }, timeoutMs);

    function onMessage(event) {
      const message = JSON.parse(eventText(event));
      if (message.id !== id) return;
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      if (message.error) {
        reject(new Error(`${method} failed: ${JSON.stringify(message.error)}`));
      } else {
        resolve(message.result);
      }
    }

    ws.addEventListener("message", onMessage);
  });
}

async function openDevToolsConnection(browser, profileDir, port) {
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
    `--remote-debugging-port=${port}`,
    "about:blank"
  ];
  if (os.platform() !== "win32") args.unshift("--no-sandbox");

  const child = spawn(browser, args, {
    stdio: "ignore"
  });

  const pages = await fetchJsonWithRetry(port, "/json");
  const page = pages.find((item) => item.type === "page") || pages[0];
  if (!page?.webSocketDebuggerUrl) {
    child.kill();
    throw new Error("No debuggable Chrome page was found.");
  }

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  await wsCall(ws, "Page.enable");
  await wsCall(ws, "Runtime.enable");

  return { child, ws };
}

async function captureUrl(ws, url, viewport, screenshotPath) {
  await wsCall(ws, "Emulation.setDeviceMetricsOverride", {
    width: viewport.width,
    height: viewport.height,
    deviceScaleFactor: viewport.deviceScaleFactor,
    mobile: viewport.mobile,
    screenWidth: viewport.width,
    screenHeight: viewport.height
  });
  if (viewport.userAgent) {
    await wsCall(ws, "Emulation.setUserAgentOverride", { userAgent: viewport.userAgent });
  } else {
    await wsCall(ws, "Emulation.setUserAgentOverride", { userAgent: "" });
  }

  await wsCall(ws, "Page.navigate", { url });
  await sleep(Number(process.env.VISUAL_SMOKE_VIRTUAL_TIME_BUDGET_MS || 8000));

  const metrics = await wsCall(ws, "Runtime.evaluate", {
    returnByValue: true,
    expression: `(() => ({
      innerWidth,
      innerHeight,
      documentClientWidth: document.documentElement.clientWidth,
      documentScrollWidth: document.documentElement.scrollWidth,
      bodyScrollWidth: document.body ? document.body.scrollWidth : 0
    }))()`
  });
  const value = metrics.result?.value || {};
  const overflow = Math.max(value.documentScrollWidth || 0, value.bodyScrollWidth || 0) > (value.innerWidth || viewport.width) + 1;

  const screenshot = await wsCall(ws, "Page.captureScreenshot", {
    format: "png",
    fromSurface: true,
    captureBeyondViewport: false
  });
  writeFileSync(screenshotPath, Buffer.from(screenshot.data, "base64"));

  return { metrics: value, overflow };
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

if (typeof WebSocket === "undefined") {
  throw new Error("Visual smoke requires a Node.js runtime with global WebSocket support.");
}

const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
const outputDir = resolve(".visual-smoke", timestamp);
const profileDir = join(outputDir, "profile");
mkdirSync(outputDir, { recursive: true });
mkdirSync(profileDir, { recursive: true });

const port = pickPort();
const { child, ws } = await openDevToolsConnection(browser, profileDir, port);
const results = [];

try {
  for (const url of configuredUrls()) {
    for (const viewport of viewports) {
      const screenshotPath = join(outputDir, `${safeName(url)}-${viewport.name}.png`);
      try {
        const { metrics, overflow } = await captureUrl(ws, url, viewport, screenshotPath);
        const exists = existsSync(screenshotPath);
        const size = exists ? statSync(screenshotPath).size : 0;
        const ok = exists && size > Number(process.env.VISUAL_SMOKE_MIN_BYTES || 8000) && !overflow;
        results.push({
          url,
          viewport: viewport.name,
          width: viewport.width,
          height: viewport.height,
          screenshotPath,
          bytes: size,
          status: ok ? 0 : 1,
          ok,
          metrics,
          stderr: overflow ? "Horizontal document overflow detected." : undefined
        });
      } catch (error) {
        results.push({
          url,
          viewport: viewport.name,
          width: viewport.width,
          height: viewport.height,
          screenshotPath,
          bytes: existsSync(screenshotPath) ? statSync(screenshotPath).size : 0,
          status: null,
          ok: false,
          stderr: error.message
        });
      }
    }
  }
} finally {
  ws.close();
  child.kill();
  try {
    rmSync(profileDir, { recursive: true, force: true });
  } catch (_) {}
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
