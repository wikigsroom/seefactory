import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const workspaceRoot = resolve(backendRoot, "..");

function readBackend(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function readWorkspace(relativePath: string) {
  return readFileSync(resolve(workspaceRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

const packageSource = readBackend("package.json");
const readinessServiceSource = readBackend("src/services/readiness.service.ts");
const deployedSitesVerifierSource = readBackend("scripts/verifyDeployedSites.ts");
const adminRoutesSource = readBackend("src/routes/admin.routes.ts");
const openApiSource = readWorkspace("docs/api/openapi.yaml");
const settingsPageSource = readWorkspace("admin/src/pages/SettingsPage.tsx");
const workspacePolicySource = readWorkspace("scripts/verify-workspace-policy.mjs");

for (const pattern of [
  "\"verify:deployment-readiness\"",
  "pnpm verify:deployment-readiness",
  "\"verify:deployed-sites\"",
  "tsx scripts/verifyDeployedSites.ts"
]) {
  assertIncludes(packageSource, pattern, `Backend package verification chain must include ${pattern}.`);
}

for (const pattern of [
  "getDeploymentReadiness",
  "paymentRuntimeRequirements",
  "requiredAppConfigKeys",
  "manualAcceptanceRequired",
  "hasValidBridgeApiKeys",
  "testPaymentProviderConfig(provider, { dryRun: true })",
  "testNewApiProviderConfig(provider, { dryRun: true })",
  "getOssRuntimeStatus()",
  "AgreementModel.countDocuments",
  "ProviderModel.countDocuments",
  "ModelCapabilityModel.countDocuments",
  "ProviderModelRawModel.countDocuments",
  "ProviderJobModel.countDocuments",
  "model_providers",
  "online_models",
  "unmapped_provider_models",
  "provider_jobs",
  "activeCryptoRoutes.length === 1",
  "CRYPTO_PAYMENT_POLLER_ENABLED",
  "NEWAPI_BASE_URL",
  "ALIYUN_OSS_PUBLIC_BASE_URL",
  "BRIDGE_API_KEYS"
]) {
  assertIncludes(readinessServiceSource, pattern, `Deployment readiness service must check ${pattern}.`);
}

for (const pattern of [
  "import { getDeploymentReadiness }",
  "adminRouter.get(\"/system/readiness\"",
  "ok(res, await getDeploymentReadiness())"
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin readiness route must include ${pattern}.`);
}

for (const pattern of [
  "/admin/system/readiness:",
  "DeploymentReadinessResponse:",
  "DeploymentReadiness:",
  "ReadinessSection:",
  "ReadinessItem:",
  "manualAcceptanceRequired:",
  "assertDeploymentReadinessOpenApiContract"
]) {
  assertIncludes(openApiSource + readBackend("scripts/verifyOpenApiRoutes.ts"), pattern, `OpenAPI readiness contract must include ${pattern}.`);
}

for (const pattern of [
  "type DeploymentReadiness",
  "queryKey: [\"system-readiness\"]",
  "apiRequest<DeploymentReadiness>(\"/system/readiness\")",
  "上线 Readiness",
  "readinessTone",
  "manualAcceptanceRequired"
]) {
  assertIncludes(settingsPageSource, pattern, `Admin settings page must render readiness contract: ${pattern}.`);
}

for (const pattern of [
  "20260620-109",
  "verify:deployment-readiness",
  "DeploymentReadinessResponse",
  "getDeploymentReadiness",
  "上线 Readiness"
]) {
  assertIncludes(workspacePolicySource, pattern, `Workspace policy must keep deployment readiness guard: ${pattern}.`);
}

for (const pattern of [
  "verify:deployed-sites",
  "backend/scripts/verifyDeployedSites.ts"
]) {
  assertIncludes(workspacePolicySource, pattern, `Workspace policy must keep deployed-site smoke guard: ${pattern}.`);
}

for (const pattern of [
  "https://api.seefactory.xyz/api/v1",
  "https://admin.seefactory.xyz",
  "https://app.seefactory.xyz",
  "https://tma.seefactory.xyz",
  "https://seefactory.xyz",
  "public tools",
  "unified public case contents",
  "unified CaseContent contains prompt, work and workflow cases",
  "workflow marketplace cases",
  "seeFactoryTgLaunchParams",
  "assertNoBareProcessGlobal",
  "bare process global references that break browsers",
  "browser static bundles exclude bare process global references",
  "telegramMiniAppMarkers",
  "assertNoTelegramMiniAppRuntime",
  "App H5 production bundle excludes Telegram Mini App SDK and launch markers",
  "App H5 bundle",
  "TMA bundle",
  "verifyPublicGalleryDownload",
  "public gallery detail exposes prompt, params and preview media",
  "public gallery download URL rejects anonymous requests",
  "assertDashboardSeoShell",
  "assertDashboardSpaRoutes",
  "/dashboard/workflow-purchases",
  "/dashboard/wallet",
  "/dashboard/workflow-runs",
  "/dashboard/models",
  "/dashboard/pricing",
  "/dashboard/tool/factory-painter",
  "/dashboard/works/example-work-id",
  "/dashboard/workflows/example-workflow/editor",
  "/dashboard/workflows/example-workflow/run",
  '"/models":"models"',
  '"/pricing":"pricing"',
  "Dashboard production SPA serves deep-linked workspace routes",
  "Dashboard deployed HTML must expose public website SEO/share metadata",
  "property=\"og:image\" content=\"https://seefactory.xyz/home-bg-poster.jpg\"",
  "name=\"twitter:card\" content=\"summary_large_image\"",
  "\"@type\": \"WebApplication\"",
  "Dashboard production bundle excludes preview login bypass",
  "Dashboard production HTML exposes public website SEO and share metadata",
  "Dashboard production CSS keeps mobile model rows as card layout",
  "forbiddenRuntimeMarkers",
  "deployed-site smoke uses bounded request, asset and task timeouts",
  "withTaskTimeout",
  "assetFetchTimeoutMs",
  "largeSiteAssetFetchTimeoutMs",
  "largeSiteAssetBudgetMs",
  "isLargeStaticSite",
  "siteAssetBudgetFor",
  "siteAssetFetchTimeoutFor",
  "siteAssetBudgetMs",
  "siteAssetTimeoutMs",
  "Failed while fetching"
]) {
  assertIncludes(deployedSitesVerifierSource, pattern, `Deployed-site smoke verifier must keep checking ${pattern}.`);
}

console.log(JSON.stringify({
  checked: [
    "backend deployment readiness verify script registration",
    "deployment readiness service launch blockers",
    "admin readiness API route",
    "OpenAPI typed readiness response",
    "Admin settings readiness panel",
    "workspace policy readiness guard",
    "deployed-site smoke verifier registration and coverage"
  ]
}, null, 2));
