import assert from "node:assert/strict";

const apiBase = "https://api.seefactory.xyz/api/v1";
const forbiddenRuntimeMarkers: RegExp[] = [
  /127\.0\.0\.1/,
  /localhost(?::|\/)/,
  /43\.165\.167\.179/,
  /10087\/api\/v1/,
  /31087\/api\/v1/
];
const previewLoginMarkers = [
  "local-preview-token",
  "onPreviewLogin",
  "previewLogin",
  "本地预览登录"
];

type FetchTextOptions = {
  attempts?: number;
  headers?: Record<string, string>;
  timeoutMs?: number;
};

type SiteBundle = {
  assets: Array<{ text: string; url: string }>;
  combined: string;
  html: string;
};

type ApiEnvelope = {
  data?: unknown;
  success?: unknown;
};

function withTimeout(ms = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { controller, timer };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

async function fetchText(url: string, options: FetchTextOptions = {}) {
  const attempts = options.attempts || 3;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const { controller, timer } = withTimeout(options.timeoutMs || 20000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: {
          "user-agent": "seeFactory-deployed-smoke/1.0",
          ...(options.headers || {})
        }
      });
      const text = await response.text();
      assert.ok(response.status >= 200 && response.status < 300, `${url} must return 2xx, got ${response.status}.`);
      return { response, text };
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`Failed to fetch ${url} after ${attempts} attempts: ${errorMessage(lastError)}`);
}

async function fetchJson(url: string) {
  const { text } = await fetchText(url);
  return JSON.parse(text) as unknown;
}

function assetUrls(html: string, origin: string) {
  const urls = new Set<string>();
  const pattern = /\b(?:src|href)=["']([^"']+)["']/g;
  for (const match of html.matchAll(pattern)) {
    const raw = match[1];
    if (!raw || raw.startsWith("data:") || raw.startsWith("#")) continue;
    const url = new URL(raw, origin);
    if (url.origin !== origin) continue;
    if (!/\.(?:js|css)(?:\?|$)/.test(url.pathname)) continue;
    urls.add(url.toString());
  }
  return [...urls];
}

function assetUrlsFromText(text: string, origin: string) {
  const urls = new Set<string>();
  const pathPattern = /["'`](\/?(?:assets|js|css|chunk)\/[^"'`\s)]+\.(?:js|css)(?:\?[^"'`\s)]*)?)/g;
  for (const match of text.matchAll(pathPattern)) {
    const raw = match[1];
    if (!raw) continue;
    const url = new URL(raw, origin);
    if (url.origin === origin) urls.add(url.toString());
  }

  const versionMatch = text.match(/["']chunk\/["']\s*\+\s*\w+\s*\+\s*["']\.js\?v=([^"']+)["']/);
  const chunkVersion = versionMatch?.[1] ? `?v=${versionMatch[1]}` : "";
  for (const match of text.matchAll(/\.e\((\d+)\)/g)) {
    const chunkId = match[1];
    if (chunkId) urls.add(new URL(`/chunk/${chunkId}.js${chunkVersion}`, origin).toString());
  }
  return [...urls];
}

async function fetchSiteBundle(origin: string): Promise<SiteBundle> {
  const { text: html } = await fetchText(`${origin}/`);
  const pending = assetUrls(html, origin);
  const visited = new Set<string>();
  const fetchedAssets: SiteBundle["assets"] = [];
  for (let index = 0; index < pending.length; index += 1) {
    const url = pending[index];
    if (!url || visited.has(url)) continue;
    visited.add(url);
    const { text } = await fetchText(url);
    fetchedAssets.push({ url, text });
    for (const nextUrl of assetUrlsFromText(text, origin)) {
      if (!visited.has(nextUrl) && !pending.includes(nextUrl)) pending.push(nextUrl);
    }
    assert.ok(pending.length <= 120, `${origin} asset graph must stay bounded.`);
  }
  assert.ok(fetchedAssets.length > 0, `${origin} must expose JS/CSS assets.`);
  return {
    html,
    assets: fetchedAssets,
    combined: [html, ...fetchedAssets.map((asset) => asset.text)].join("\n")
  };
}

function assertNoForbiddenRuntimeMarkers(label: string, text: string) {
  for (const pattern of forbiddenRuntimeMarkers) {
    assert.ok(!pattern.test(text), `${label} must not contain forbidden runtime marker ${pattern}.`);
  }
}

function assertNoPreviewLogin(label: string, text: string) {
  for (const marker of previewLoginMarkers) {
    assert.ok(!text.includes(marker), `${label} must not contain preview login marker ${marker}.`);
  }
}

function listFromEnvelope(payload: unknown, path: string) {
  const envelope = payload as ApiEnvelope;
  assert.equal(envelope.success, true, `${path} must return success=true.`);
  if (Array.isArray(envelope.data)) return envelope.data;
  if (envelope.data && typeof envelope.data === "object") {
    const list = (envelope.data as { list?: unknown }).list;
    if (Array.isArray(list)) return list;
  }
  throw new Error(`${path} must return a list payload.`);
}

async function verifyPublicApi() {
  const health = (await fetchJson(`${apiBase}/health`)) as ApiEnvelope;
  assert.equal(health.success, true, "API health must return success=true.");

  const config = (await fetchJson(`${apiBase}/app/config`)) as ApiEnvelope;
  assert.equal(config.success, true, "/app/config must return success=true.");
  const appConfig = config.data as { brand?: { name?: unknown } } | undefined;
  assert.equal(appConfig?.brand?.name, "seeFactory", "/app/config must expose seeFactory brand.");

  const publicLists: Array<[string, string]> = [
    ["/tools", "public tools"],
    ["/models?pageSize=12", "user model capabilities"],
    ["/workflow-cases?pageSize=12", "workflow marketplace cases"],
    ["/gallery/works?pageSize=12", "public gallery works"]
  ];
  const counts: Record<string, number> = {};
  for (const [path, label] of publicLists) {
    const payload = await fetchJson(`${apiBase}${path}`);
    const list = listFromEnvelope(payload, path);
    assert.ok(list.length > 0, `${label} must not be empty on the current deployment.`);
    counts[path] = list.length;
  }
  return counts;
}

async function verifyStaticSites() {
  const admin = await fetchSiteBundle("https://admin.seefactory.xyz");
  assert.ok(admin.combined.includes(`${apiBase}/admin`), "Admin bundle must embed production admin API base.");
  assertNoForbiddenRuntimeMarkers("Admin bundle", admin.combined);

  const app = await fetchSiteBundle("https://app.seefactory.xyz");
  assert.ok(app.combined.includes(apiBase), "App H5 bundle must embed production API base.");
  assertNoForbiddenRuntimeMarkers("App H5 bundle", app.combined);

  const tma = await fetchSiteBundle("https://tma.seefactory.xyz");
  assert.ok(tma.combined.includes(apiBase), "TMA bundle must embed production API base.");
  assert.ok(tma.combined.includes("seeFactoryTgLaunchParams"), "TMA bundle must preserve Telegram launch parameter bridge.");
  assert.ok(tma.combined.includes("#/pages/index/index?tgLaunch="), "TMA bundle must preserve launch redirect route.");
  assertNoForbiddenRuntimeMarkers("TMA bundle", tma.combined);

  const dashboard = await fetchSiteBundle("https://seefactory.xyz");
  assert.ok(dashboard.combined.includes(apiBase), "Dashboard bundle must embed production API base.");
  assert.ok(dashboard.combined.includes("grid-template-columns:1fr"), "Dashboard deployed CSS must include mobile single-column model row layout.");
  assert.ok(dashboard.combined.includes(".model-row.header{display:none}"), "Dashboard deployed CSS must hide model table header on mobile.");
  assert.ok(!dashboard.combined.includes("min-width:620px"), "Dashboard deployed CSS must not regress to fixed-width mobile model rows.");
  assertNoPreviewLogin("Dashboard bundle", dashboard.combined);
  assertNoForbiddenRuntimeMarkers("Dashboard bundle", dashboard.combined);

  return {
    adminAssets: admin.assets.length,
    appAssets: app.assets.length,
    tmaAssets: tma.assets.length,
    dashboardAssets: dashboard.assets.length
  };
}

const [apiCounts, siteAssets] = await Promise.all([verifyPublicApi(), verifyStaticSites()]);

console.log(JSON.stringify({
  checked: [
    "API health endpoint is reachable",
    "public AppConfig exposes seeFactory brand",
    "public tools, models, workflow cases and gallery works are non-empty",
    "Admin/App/TMA/Dashboard static sites return production assets",
    "static bundles exclude local/origin API markers",
    "TMA production bundle keeps Telegram launch bridge",
    "Dashboard production bundle excludes preview login bypass",
    "Dashboard production CSS keeps mobile model rows as card layout"
  ],
  apiCounts,
  siteAssets
}, null, 2));
