import assert from "node:assert/strict";

const apiBase = "https://api.seefactory.xyz/api/v1";
const allowEmptyGallery = process.argv.includes("--allow-empty-gallery");
const defaultAttempts = 2;
const defaultFetchTimeoutMs = 12000;
const assetFetchTimeoutMs = 8000;
const largeSiteAssetFetchTimeoutMs = 25000;
const apiTaskTimeoutMs = 60000;
const staticSiteTaskTimeoutMs = 150000;
const defaultSiteAssetBudgetMs = 60000;
const largeSiteAssetBudgetMs = 120000;
const siteAssetFetchConcurrency = 8;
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
const telegramMiniAppMarkers = [
  "telegram-web-app.js",
  "telegram.org/js",
  "telegram-web",
  "-app.js?62",
  "seeFactoryTgLaunchParams",
  "__SEEFACTORY_TG_LAUNCH_PARAMS__",
  "#/pages/index/index?tgLaunch="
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

type PublicWork = {
  coverUrl?: unknown;
  downloadEnabled?: unknown;
  id?: unknown;
  params?: unknown;
  prompt?: unknown;
  resultUrls?: unknown;
  title?: unknown;
};

function withTimeout(ms = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return { controller, timer };
}

function errorMessage(error: unknown) {
  if (error && typeof error === "object" && "name" in error && error.name === "AbortError") return "request timed out";
  return error instanceof Error ? error.message : String(error);
}

async function fetchText(url: string, options: FetchTextOptions = {}) {
  const attempts = options.attempts || defaultAttempts;
  const timeoutMs = options.timeoutMs || defaultFetchTimeoutMs;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const { controller, timer } = withTimeout(timeoutMs);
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
  throw new Error(`Failed to fetch ${url} after ${attempts} attempts within ${timeoutMs}ms each: ${errorMessage(lastError)}`);
}

async function fetchJson(url: string) {
  const { text } = await fetchText(url);
  return JSON.parse(text) as unknown;
}

async function fetchStatus(url: string, options: FetchTextOptions = {}) {
  const { controller, timer } = withTimeout(options.timeoutMs || defaultFetchTimeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        "user-agent": "seeFactory-deployed-smoke/1.0",
        ...(options.headers || {})
      }
    });
    const text = await response.text();
    return { response, text };
  } finally {
    clearTimeout(timer);
  }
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
    if (!chunkId) continue;
    const namedChunkPattern = new RegExp(`\\b${chunkId}===([A-Za-z_$][\\w$]*)\\?["']([^"']+)["']:\\1\\b`);
    const assetName = text.match(namedChunkPattern)?.[2] || chunkId;
    urls.add(new URL(`/chunk/${assetName}.js${chunkVersion}`, origin).toString());
  }
  return [...urls];
}

function isLargeStaticSite(origin: string) {
  return origin.includes("app.seefactory.xyz") || origin.includes("tma.seefactory.xyz")
}

function siteAssetBudgetFor(origin: string) {
  return isLargeStaticSite(origin) ? largeSiteAssetBudgetMs : defaultSiteAssetBudgetMs;
}

function siteAssetFetchTimeoutFor(origin: string) {
  return isLargeStaticSite(origin) ? largeSiteAssetFetchTimeoutMs : assetFetchTimeoutMs;
}

async function fetchSiteBundle(origin: string): Promise<SiteBundle> {
  const startedAt = Date.now();
  const siteAssetBudgetMs = siteAssetBudgetFor(origin);
  const siteAssetTimeoutMs = siteAssetFetchTimeoutFor(origin);
  const { text: html } = await fetchText(`${origin}/`, { timeoutMs: siteAssetTimeoutMs });
  const pending = assetUrls(html, origin);
  const visited = new Set<string>();
  const fetchedAssets: SiteBundle["assets"] = [];
  let index = 0;
  while (index < pending.length) {
    assert.ok(Date.now() - startedAt <= siteAssetBudgetMs, `${origin} asset fetch exceeded ${siteAssetBudgetMs}ms budget.`);
    const batch: string[] = [];
    while (index < pending.length && batch.length < siteAssetFetchConcurrency) {
      const url = pending[index];
      index += 1;
      if (!url || visited.has(url)) continue;
      visited.add(url);
      batch.push(url);
    }
    if (!batch.length) continue;
    const assets = await Promise.all(batch.map(async (url) => {
      try {
        const { text } = await fetchText(url, { attempts: 2, timeoutMs: siteAssetTimeoutMs });
        return { url, text };
      } catch (error) {
        throw new Error(`Failed while fetching ${origin} asset ${url}: ${errorMessage(error)}`);
      }
    }));
    for (const asset of assets) {
      fetchedAssets.push(asset);
      for (const nextUrl of assetUrlsFromText(asset.text, origin)) {
        if (!visited.has(nextUrl) && !pending.includes(nextUrl)) pending.push(nextUrl);
      }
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

async function withTaskTimeout<T>(label: string, promise: Promise<T>, timeoutMs: number) {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function assertNoForbiddenRuntimeMarkers(label: string, text: string) {
  for (const pattern of forbiddenRuntimeMarkers) {
    assert.ok(!pattern.test(text), `${label} must not contain forbidden runtime marker ${pattern}.`);
  }
}

function assertNoBareProcessGlobal(label: string, text: string) {
  const bareProcessPattern = /(^|[^\w$.])process(?:\.|\[|\s)/;
  const match = text.match(bareProcessPattern);
  assert.ok(!match, `${label} must not contain bare process global references that break browsers.`);
}

function assertNoPreviewLogin(label: string, text: string) {
  for (const marker of previewLoginMarkers) {
    assert.ok(!text.includes(marker), `${label} must not contain preview login marker ${marker}.`);
  }
}

function assertNoTelegramMiniAppRuntime(label: string, text: string) {
  for (const marker of telegramMiniAppMarkers) {
    assert.ok(!text.includes(marker), `${label} must not contain Telegram Mini App runtime marker ${marker}.`);
  }
}

function assertDashboardSeoShell(html: string) {
  for (const pattern of [
    "seeFactory Studio",
    "Workflow",
    'rel="canonical" href="https://seefactory.xyz/"',
    'rel="icon" type="image/png" href="/logo.png"',
    'property="og:type" content="website"',
    'property="og:site_name" content="seeFactory"',
    'property="og:image" content="https://seefactory.xyz/home-bg-poster.jpg"',
    'name="twitter:card" content="summary_large_image"',
    'type="application/ld+json"',
    '"@type": "WebApplication"',
    '"applicationCategory": "MultimediaApplication"',
    '"priceCurrency": "CNY"',
    "Crypto"
  ]) {
    assert.ok(html.includes(pattern), `Dashboard deployed HTML must expose public website SEO/share metadata: ${pattern}.`);
  }
}

async function assertDashboardSpaRoutes() {
  for (const path of [
    "/dashboard/workflow-purchases",
    "/dashboard/wallet",
    "/dashboard/workflow-runs",
    "/dashboard/models",
    "/dashboard/pricing",
    "/dashboard/tool/factory-painter",
    "/dashboard/works/example-work-id",
    "/dashboard/workflows/example-workflow/editor",
    "/dashboard/workflows/example-workflow/run",
    "/models",
    "/pricing"
  ]) {
    const { text } = await fetchText(`https://seefactory.xyz${path}`);
    assertDashboardSeoShell(text);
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

function dataFromEnvelope<T>(payload: unknown, path: string) {
  const envelope = payload as ApiEnvelope;
  assert.equal(envelope.success, true, `${path} must return success=true.`);
  assert.ok(envelope.data && typeof envelope.data === "object", `${path} must return an object data payload.`);
  return envelope.data as T;
}

function assertPublicWorkDetail(work: PublicWork, path: string) {
  assert.ok(typeof work.id === "string" && work.id.length > 0, `${path} must expose work id.`);
  assert.ok(typeof work.title === "string" && work.title.length > 0, `${path} must expose visible title.`);
  assert.ok(typeof work.prompt === "string" && work.prompt.trim().length > 0, `${path} must expose full prompt.`);
  assert.ok(work.params && typeof work.params === "object", `${path} must expose parameter snapshot.`);
  assert.ok(Array.isArray(work.resultUrls), `${path} must expose resultUrls array.`);
  assert.ok(work.resultUrls.length > 0 || typeof work.coverUrl === "string", `${path} must expose preview media.`);
}

async function verifyPublicGalleryDownload(firstWork: PublicWork) {
  assert.ok(typeof firstWork.id === "string" && firstWork.id.length > 0, "Public gallery list must expose work id.");
  const detailPath = `/gallery/works/${firstWork.id}`;
  const detail = dataFromEnvelope<PublicWork>(await fetchJson(`${apiBase}${detailPath}`), detailPath);
  assertPublicWorkDetail(detail, detailPath);

  const downloadEnabled = detail.downloadEnabled !== false;
  if (!downloadEnabled) {
    return {
      checkedUnauthenticatedDownloadGuard: false,
      downloadEnabled,
      workId: detail.id
    };
  }

  const downloadPath = `/works/${firstWork.id}/download-url`;
  const { response, text } = await fetchStatus(`${apiBase}${downloadPath}`);
  assert.ok(
    response.status === 401 || response.status === 403,
    `${downloadPath} must reject anonymous download requests, got ${response.status}: ${text.slice(0, 200)}`
  );
  return {
    checkedUnauthenticatedDownloadGuard: true,
    downloadEnabled,
    workId: detail.id
  };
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
    ["/case-contents?pageSize=12", "unified public case contents"],
    ["/workflow-cases?pageSize=12", "workflow marketplace cases"],
    ["/gallery/works?pageSize=12", "public gallery works"]
  ];
  const counts: Record<string, number> = {};
  let firstGalleryWork: PublicWork | null = null;
  const caseContentTypes = new Set<string>();
  for (const [path, label] of publicLists) {
    const payload = await fetchJson(`${apiBase}${path}`);
    const list = listFromEnvelope(payload, path);
    if (path.startsWith("/gallery/works") && allowEmptyGallery && list.length === 0) {
      counts[path] = 0;
      continue;
    }
    assert.ok(list.length > 0, `${label} must not be empty on the current deployment.`);
    counts[path] = list.length;
    if (path.startsWith("/case-contents")) {
      for (const item of list as Array<{ caseType?: unknown }>) {
        if (item.caseType) caseContentTypes.add(String(item.caseType));
      }
    }
    if (path.startsWith("/gallery/works")) {
      firstGalleryWork = list[0] as PublicWork;
    }
  }
  const requiredCaseContentTypes = allowEmptyGallery ? ["prompt", "workflow"] : ["prompt", "work", "workflow"];
  for (const type of requiredCaseContentTypes) {
    assert.ok(caseContentTypes.has(type), `/case-contents must include ${type} case content on the current deployment.`);
  }
  assert.ok(firstGalleryWork || allowEmptyGallery, "Public gallery works must include at least one item.");
  const galleryDownload = firstGalleryWork
    ? await verifyPublicGalleryDownload(firstGalleryWork)
    : {
        checkedUnauthenticatedDownloadGuard: false,
        downloadEnabled: false,
        workId: null,
        skippedReason: "empty recovery database"
      };
  return { counts, galleryDownload, caseContentTypes: Array.from(caseContentTypes).sort() };
}

async function verifyStaticSites() {
  const admin = await fetchSiteBundle("https://admin.seefactory.xyz");
  assert.ok(admin.combined.includes(`${apiBase}/admin`), "Admin bundle must embed production admin API base.");
  assertNoForbiddenRuntimeMarkers("Admin bundle", admin.combined);

  const app = await fetchSiteBundle("https://app.seefactory.xyz");
  assert.ok(app.combined.includes(apiBase), "App H5 bundle must embed production API base.");
  assertNoBareProcessGlobal("App H5 bundle", app.combined);
  assertNoForbiddenRuntimeMarkers("App H5 bundle", app.combined);
  assertNoTelegramMiniAppRuntime("App H5 bundle", app.combined);

  const tma = await fetchSiteBundle("https://tma.seefactory.xyz");
  assert.ok(tma.combined.includes(apiBase), "TMA bundle must embed production API base.");
  assert.ok(tma.combined.includes("seeFactoryTgLaunchParams"), "TMA bundle must preserve Telegram launch parameter bridge.");
  assert.ok(tma.combined.includes("#/pages/index/index?tgLaunch="), "TMA bundle must preserve launch redirect route.");
  assertNoBareProcessGlobal("TMA bundle", tma.combined);
  assertNoForbiddenRuntimeMarkers("TMA bundle", tma.combined);

  const dashboard = await fetchSiteBundle("https://seefactory.xyz");
  assertDashboardSeoShell(dashboard.html);
  await assertDashboardSpaRoutes();
  assert.ok(dashboard.combined.includes(apiBase), "Dashboard bundle must embed production API base.");
  for (const marker of [
    "/dashboard/workflow-purchases",
    "/dashboard/wallet",
    "/dashboard/workflow-runs",
    "/dashboard/models",
    "/dashboard/pricing",
    '"/models":"models"',
    '"/pricing":"pricing"',
    "popstate"
  ]) {
    assert.ok(dashboard.combined.includes(marker), `Dashboard deployed bundle must include workspace routing marker ${marker}.`);
  }
  assert.ok(dashboard.combined.includes("grid-template-columns:1fr"), "Dashboard deployed CSS must include mobile single-column model row layout.");
  assert.ok(dashboard.combined.includes(".model-row.header{display:none}"), "Dashboard deployed CSS must hide model table header on mobile.");
  assert.ok(!dashboard.combined.includes("min-width:620px"), "Dashboard deployed CSS must not regress to fixed-width mobile model rows.");
  assertNoPreviewLogin("Dashboard bundle", dashboard.combined);
  assertNoBareProcessGlobal("Dashboard bundle", dashboard.combined);
  assertNoForbiddenRuntimeMarkers("Dashboard bundle", dashboard.combined);

  return {
    adminAssets: admin.assets.length,
    appAssets: app.assets.length,
    tmaAssets: tma.assets.length,
    dashboardAssets: dashboard.assets.length
  };
}

const [apiResult, siteAssets] = await Promise.all([
  withTaskTimeout("Public API deployed smoke", verifyPublicApi(), apiTaskTimeoutMs),
  withTaskTimeout("Static site deployed smoke", verifyStaticSites(), staticSiteTaskTimeoutMs)
]);

console.log(JSON.stringify({
  checked: [
    "deployed-site smoke uses bounded request, asset and task timeouts",
    "API health endpoint is reachable",
    "public AppConfig exposes seeFactory brand",
    allowEmptyGallery
      ? "public tools, models, unified case contents and workflow cases are non-empty; gallery empty state is accepted explicitly"
      : "public tools, models, unified case contents, workflow cases and gallery works are non-empty",
    allowEmptyGallery
      ? "unified CaseContent contains prompt and workflow cases; work cases follow recovered gallery data"
      : "unified CaseContent contains prompt, work and workflow cases",
    "Admin/App/TMA/Dashboard static sites return production assets",
    "browser static bundles exclude bare process global references",
    "static bundles exclude local/origin API markers",
    "App H5 production bundle excludes Telegram Mini App SDK and launch markers",
    "TMA production bundle keeps Telegram launch bridge",
    "Dashboard production bundle excludes preview login bypass",
    "Dashboard production SPA serves deep-linked workspace routes",
    "Dashboard production HTML exposes public website SEO and share metadata",
    "Dashboard production CSS keeps mobile model rows as card layout",
    allowEmptyGallery
      ? "public gallery endpoint exposes a valid empty recovery state"
      : "public gallery detail exposes prompt, params and preview media",
    allowEmptyGallery
      ? "public gallery download guard is deferred until recovered works exist"
      : "public gallery download URL rejects anonymous requests"
  ],
  apiCounts: apiResult.counts,
  caseContentTypes: apiResult.caseContentTypes,
  galleryDownload: apiResult.galleryDownload,
  siteAssets
}, null, 2));
