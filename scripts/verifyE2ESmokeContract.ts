import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function includesAll(text: string, label: string, patterns: string[]) {
  for (const pattern of patterns) {
    assert.ok(text.includes(pattern), `${label} must include ${pattern}.`);
  }
}

const packageSource = source("package.json");
const generationSmoke = source("scripts/smokeGenerationE2E.ts");
const ossSmoke = source("scripts/smokeOssUploadE2E.ts");
const readinessExport = source("scripts/exportReadiness.ts");

includesAll(packageSource, "backend package smoke scripts", [
  "\"smoke:generation-e2e\"",
  "\"smoke:oss-upload\"",
  "\"readiness:export\"",
  "\"verify:e2e-smoke-contract\"",
  "pnpm verify:e2e-smoke-contract"
]);

includesAll(generationSmoke, "generation E2E smoke", [
  "GENERATION_E2E_LIVE",
  "GENERATION_E2E_INCLUDE_VIDEO",
  "GENERATION_E2E_SKIP_IMAGE",
  "createGenerationTask",
  "processGenerationTask",
  "pollPendingGenerationProviderJobs",
  "resolveDownloadUrl",
  "download URL resolves and result is reachable",
  "task creation is intentionally skipped in dry-run"
]);

includesAll(ossSmoke, "OSS upload E2E smoke", [
  "OSS_E2E_LIVE",
  "OSS_E2E_CLIENT_RUNTIME",
  "sf-oss.sidcloud.cn",
  "createUploadPolicy",
  "validateUploadedAssetRecord",
  "resolveDownloadUrl",
  "signed POST",
  "miniapp signed POST uses the allowlisted public origin",
  "missing client MIME is inferred and signed",
  "public OSS URL is reachable",
  "public URL host matches expected OSS domain"
]);

includesAll(readinessExport, "readiness export", [
  "getDeploymentReadiness",
  "READINESS_EXPORT_PATH",
  "READINESS_EXPORT_FAIL_ON_BLOCKED",
  "--out"
]);

console.log(JSON.stringify({
  checked: [
    "generation E2E smoke script exists and defaults to dry-run",
    "OSS upload E2E smoke script exists and defaults to dry-run",
    "deployment readiness export script exists",
    "backend verify chain keeps the smoke contract guard"
  ]
}, null, 2));
