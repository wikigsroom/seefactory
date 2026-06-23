import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));

function read(relativePath) {
  return readFileSync(join(workspaceRoot, relativePath), "utf8");
}

function existsDir(relativePath) {
  try {
    return statSync(join(workspaceRoot, relativePath)).isDirectory();
  } catch {
    return false;
  }
}

function existsFile(relativePath) {
  try {
    return statSync(join(workspaceRoot, relativePath)).isFile();
  } catch {
    return false;
  }
}

function git(args) {
  return execFileSync("git", args, {
    cwd: workspaceRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"]
  }).trim();
}

function walk(relativePath, files = []) {
  const absolute = join(workspaceRoot, relativePath);
  for (const entry of readdirSync(absolute, { withFileTypes: true })) {
    const nextRelative = join(relativePath, entry.name);
    if (entry.isDirectory()) {
      if ([".git", "node_modules", "dist", ".swc", ".deploy", "deploy-build"].includes(entry.name) || entry.name.startsWith("deploy-")) continue;
      walk(nextRelative, files);
    } else if (entry.isFile()) {
      files.push(nextRelative);
    }
  }
  return files;
}

function scanTextFiles() {
  const textExtensions = new Set([
    ".cjs",
    ".css",
    ".env",
    ".example",
    ".html",
    ".js",
    ".json",
    ".jsx",
    ".md",
    ".mjs",
    ".ts",
    ".tsx",
    ".txt",
    ".yaml",
    ".yml"
  ]);
  return walk(".").filter((file) => {
    const extension = extname(file).toLowerCase();
    const name = basename(file).toLowerCase();
    return textExtensions.has(extension) || name.includes(".env");
  });
}

function assertScriptIncludes(packageJson, scriptName, patterns) {
  const script = packageJson.scripts?.[scriptName] || "";
  assert.ok(script, `${packageJson.name} must define ${scriptName}.`);
  for (const pattern of patterns) {
    assert.ok(script.includes(pattern), `${packageJson.name} ${scriptName} must include ${pattern}.`);
  }
}

function assertDocPrefix(prefix) {
  const docs = walk("docs").map((file) => basename(file));
  assert.ok(
    docs.some((file) => file.startsWith(prefix) && file.toLowerCase().endsWith(".md")),
    `docs/ must include a markdown file prefixed with ${prefix}.`
  );
}

assert.equal(basename(workspaceRoot), "seeFactoryMiniApp", "Workspace must be seeFactoryMiniApp.");

for (const directory of ["app", "backend", "admin", "dashboard", "docs"]) {
  assert.ok(existsDir(directory), `${directory}/ must exist.`);
}

for (const forbidden of ["src", "server", "client"]) {
  assert.ok(!existsDir(forbidden), `Root-level ${forbidden}/ is not allowed; use app/, backend/, admin/ or dashboard/.`);
}

const ignoredRootEntries = new Set([".git", "node_modules", "pnpm-lock.yaml"]);
const allowedRootEntries = new Set([
  ".deploy",
  ".gitattributes",
  ".gitignore",
  ".last-admin-deploy-dir",
  ".last-deploy-dir",
  ".visual-smoke",
  "_reference",
  "admin",
  "app",
  "backend",
  "dashboard",
  "docs",
  "deploy-build",
  "frontend",
  "package.json",
  "pnpm-workspace.yaml",
  "scripts"
]);
const rootEntries = readdirSync(workspaceRoot, { withFileTypes: true })
  .map((entry) => entry.name)
  .filter((entry) => !ignoredRootEntries.has(entry));
for (const entry of rootEntries) {
  assert.ok(
    allowedRootEntries.has(entry) || entry.startsWith("deploy-") || entry.endsWith(".png"),
    `Unexpected root entry: ${entry}`
  );
}

const workspaceYaml = read("pnpm-workspace.yaml");
for (const packageName of ["app", "backend", "admin", "dashboard"]) {
  assert.ok(workspaceYaml.includes(`  - ${packageName}`), `pnpm-workspace.yaml must include ${packageName}.`);
}

const rootGitignore = read(".gitignore");
for (const pattern of [
  "app/",
  "backend/",
  "admin/",
  "dashboard/",
  "frontend/",
  "_reference/",
  "deploy-build/",
  "deploy-*/",
  ".last-deploy-dir",
  ".last-admin-deploy-dir",
  "__pycache__/",
  "*.pyc",
  ".deploy/*",
  "!.deploy/apply-*.sh",
  "!.deploy/inspect-seefactory-nginx.sh",
  "!.deploy/update-dashboard-home-config.mjs"
]) {
  assert.ok(rootGitignore.includes(pattern), `Root .gitignore must keep workspace ownership boundary: ${pattern}`);
}

const rootPackage = JSON.parse(read("package.json"));
assert.equal(rootPackage.packageManager, "pnpm@10.13.1", "Root package manager must remain pnpm@10.13.1.");
for (const scriptName of ["verify:workspace-policy", "verify:backend", "verify:admin", "verify:dashboard", "verify:app", "verify:deployed"]) {
  assert.ok(rootPackage.scripts?.[scriptName], `Root package.json must define ${scriptName}.`);
}
assert.equal(
  rootPackage.scripts["verify:deployed"],
  "pnpm --dir backend verify:deployed-sites",
  "Root verify:deployed must delegate to backend deployed-site smoke checks."
);
assert.ok(existsFile("scripts/verify-deployed-sites.mjs"), "scripts/verify-deployed-sites.mjs must exist.");
assert.ok(
  rootPackage.scripts.verify.startsWith("pnpm verify:workspace-policy &&"),
  "Root verify must run workspace policy before package verifies."
);
assertScriptIncludes(rootPackage, "verify", [
  "pnpm verify:workspace-policy",
  "pnpm verify:backend",
  "pnpm verify:admin",
  "pnpm verify:dashboard",
  "pnpm verify:app"
]);

const dashboardPackage = JSON.parse(read("dashboard/package.json"));
assertScriptIncludes(dashboardPackage, "verify", [
  "node scripts/build-production.mjs",
  "node scripts/verify-dashboard-contract.mjs",
  "node scripts/verify-env-example.mjs",
  "node scripts/verify-production-api-base.mjs"
]);
const dashboardContractVerifier = read("dashboard/scripts/verify-dashboard-contract.mjs");
for (const pattern of [
  "Dashboard mobile model rows collapse into card layout instead of fixed-width horizontal table",
  "Dashboard mobile model rows must not regress to fixed-width horizontal table.",
  "overflow-x: visible",
  "grid-template-columns: 1fr"
]) {
  assert.ok(
    dashboardContractVerifier.includes(pattern),
    `Dashboard contract verifier must keep checking mobile model table responsiveness: ${pattern}.`
  );
}

const appPackage = JSON.parse(read("app/package.json"));
assertScriptIncludes(appPackage, "verify", [
  "pnpm verify:runtime-contract",
  "pnpm verify:env-example",
  "pnpm verify:feedback-system",
  "pnpm verify:branch-diff",
  "pnpm build:all"
]);
assert.ok(existsFile("app/scripts/verify-runtime-contract.mjs"), "app runtime contract verifier must exist.");
assert.ok(existsFile("app/scripts/verify-env-example.mjs"), "app env example verifier must exist.");
assert.ok(existsFile("app/scripts/verify-feedback-system.mjs"), "app feedback system verifier must exist.");

const backendPackage = JSON.parse(read("backend/package.json"));
assert.equal(
  backendPackage.scripts?.["verify:deployed-sites"],
  "tsx scripts/verifyDeployedSites.ts",
  "Backend package must expose verify:deployed-sites."
);
assert.ok(existsFile("backend/scripts/verifyDeployedSites.ts"), "backend/scripts/verifyDeployedSites.ts must exist.");
assertScriptIncludes(backendPackage, "verify", [
  "pnpm build",
  "pnpm verify:openapi",
  "pnpm verify:client-api",
  "pnpm verify:asset-security",
  "pnpm verify:generation-assets",
  "pnpm verify:payment-skill",
  "pnpm verify:auth-security",
  "pnpm verify:production-env",
  "pnpm verify:env-example",
  "pnpm verify:runtime-contract",
  "pnpm verify:model-indexes",
  "pnpm verify:admin-mutation-boundaries",
  "pnpm verify:export-task-async",
  "pnpm verify:generation-retry",
  "pnpm verify:system-health",
  "pnpm verify:deployment-readiness",
  "pnpm verify:agreement-publish",
  "pnpm verify:agent-relations",
  "pnpm verify:agent-commissions",
  "pnpm verify:signed-download-url",
  "pnpm verify:public-view-throttle",
  "pnpm verify:admin-sensitive-output",
  "pnpm verify:app-feature-gates"
]);
for (const verifier of [
  "backend/scripts/verifyOpenApiRoutes.ts",
  "backend/scripts/verifyClientApiUsage.ts",
  "backend/scripts/verifyAssetRecordSecurity.ts",
  "backend/scripts/verifyGenerationResultAssets.ts",
  "backend/scripts/verifyPaymentSkillAlignment.ts",
  "backend/scripts/verifyAuthMiddlewareSecurity.ts",
  "backend/scripts/verifyProductionEnvGuards.ts",
  "backend/scripts/verifyEnvExample.ts",
  "backend/scripts/verifyRuntimeContract.ts",
  "backend/scripts/verifyModelIndexContract.ts",
  "backend/scripts/verifyAdminMutationBoundaries.ts",
  "backend/scripts/verifyExportTaskAsyncContract.ts",
  "backend/scripts/verifyGenerationRetryContract.ts",
  "backend/scripts/verifySystemHealthDependencyContract.ts",
  "backend/scripts/verifyDeploymentReadinessContract.ts",
  "backend/scripts/verifyAgreementPublishContract.ts",
  "backend/scripts/verifyAgentRelationAdminContract.ts",
  "backend/scripts/verifyAgentCommissionSettlementContract.ts",
  "backend/scripts/verifySignedDownloadUrlContract.ts",
  "backend/scripts/verifyPublicViewThrottle.ts",
  "backend/scripts/verifyAdminSensitiveOutput.ts",
  "backend/scripts/verifyAppFeatureGateContract.ts"
]) {
  assert.ok(existsFile(verifier), `${verifier} must exist.`);
}

const adminPackage = JSON.parse(read("admin/package.json"));
assertScriptIncludes(adminPackage, "verify", [
  "pnpm build",
  "pnpm verify:admin-contract",
  "pnpm verify:env-example",
  "pnpm verify:payment-admin-workflow",
  "pnpm verify:feedback-system"
]);
assert.ok(existsFile("admin/.env.example"), "admin/.env.example must exist.");
assert.ok(existsFile("admin/scripts/verify-admin-contract.mjs"), "admin contract verifier must exist.");
assert.ok(existsFile("admin/scripts/verify-env-example.mjs"), "admin env example verifier must exist.");
assert.ok(existsFile("admin/scripts/verify-payment-admin-workflow.mjs"), "admin payment workflow verifier must exist.");
assert.ok(existsFile("admin/scripts/verify-feedback-system.mjs"), "admin feedback verifier must exist.");

for (const requiredFile of [
  "docs/logo.png",
  "docs/api/openapi.yaml",
  "docs/小程序需求文档.md",
  "docs/后端需求文档.md",
  "docs/管理后台需求文档.md",
  "docs/2026062056管理后台反馈体系防回归校验说明.md",
  "docs/2026062057根工作区策略校验说明.md",
  "docs/20260623根仓库与文档归属说明.md"
]) {
  assert.ok(existsFile(requiredFile), `${requiredFile} must exist.`);
}

for (const prefix of [
  "2026062057",
  "2026062058",
  "2026062059",
  "2026062060",
  "2026062061",
  "2026062062",
  "2026062063",
  "2026062064",
  "2026062065",
  "2026062066",
  "2026062067",
  "2026062068",
  "2026062069",
  "2026062070",
  "2026062071",
  "2026062072",
  "2026062073",
  "2026062074",
  "2026062075",
  "2026062076",
  "2026062077",
  "2026062078",
  "2026062079",
  "2026062080",
  "2026062081",
  "2026062082",
  "2026062083",
  "2026062084",
  "2026062085",
  "2026062086",
  "2026062087",
  "2026062088",
  "2026062089",
  "2026062090",
  "2026062091",
  "2026062092",
  "2026062093",
  "2026062094",
  "2026062095",
  "2026062096",
  "2026062097",
  "2026062098",
  "2026062099",
  "20260620-100",
  "20260620-101",
  "20260620-102",
  "20260620-103",
  "20260620-104",
  "20260620-105",
  "20260620-106",
  "20260620-107",
  "20260620-108",
  "20260620-109",
  "20260620-110",
  "20260620-111"
]) {
  assertDocPrefix(prefix);
}

const paymentSkillVerifier = read("backend/scripts/verifyPaymentSkillAlignment.ts");
for (const pattern of [
  "pickBridgeKeysForAttempt",
  "Math.min(keys.length, 5)",
  "signPayload",
  "applyCryptoPaymentCredit",
  "createWalletWithdrawal",
  "cancelWalletWithdrawal",
  "bridge_receive_address_missing",
  "unsupported_crypto_route",
  "adminRouter.patch(\"/wallet-withdrawals/:id\"",
  "payoutRef.trim()",
  "PAYMENT_PROVIDER",
  "env.PAYMENT_PROVIDER !== \"crypto_bridge\"",
  "env.CRYPTO_PAYMENT_PROVIDER !== \"crypto_bridge\"",
  "CRYPTO_PAYMENT_POLLER_ENABLED",
  "rechargeTitle:",
  "payoutRefRequired:",
  "CRYPTO_BRIDGE_ADMIN_KEY_FORBIDDEN",
  "readString({}, [], env.BRIDGE_API_KEYS)",
  "paymentSkillBaselineDoc",
  "scanPaymentSecretLeaks"
]) {
  assert.ok(
    paymentSkillVerifier.includes(pattern),
    `payment skill verifier must keep checking ${pattern}.`
  );
}

const openApiVerifier = read("backend/scripts/verifyOpenApiRoutes.ts");
const runtimeContractVerifier = read("backend/scripts/verifyRuntimeContract.ts");
for (const pattern of [
  "PromptCaseListResponse",
  "PromptCaseResponse",
  "assertPromptCasesOpenApiContract",
  "toPublicPromptCasePayload",
  "public prompt case payload fields"
]) {
  assert.ok(
    openApiVerifier.includes(pattern) || runtimeContractVerifier.includes(pattern),
    `public prompt case contract verifier must keep checking ${pattern}.`
  );
}

for (const pattern of [
  "WorkListResponse",
  "WorkResponse",
  "GalleryWorkListResponse",
  "GalleryWorkResponse",
  "AuthorSummary",
  "assertWorksOpenApiContract",
  "toPublicWorkPayload",
  "toPublicGalleryWorkPayload",
  "public work and gallery payload fields"
]) {
  assert.ok(
    openApiVerifier.includes(pattern) || runtimeContractVerifier.includes(pattern),
    `public work/gallery contract verifier must keep checking ${pattern}.`
  );
}

for (const pattern of [
  "UploadPolicyResponse",
  "AssetResponse",
  "GenerationTaskResponse",
  "GenerationTaskSubmitResponse",
  "assertAssetsAndGenerationTasksOpenApiContract",
  "toPublicAssetPayload",
  "toPublicGenerationTaskPayload",
  "toPublicGenerationTaskSubmitPayload",
  "public asset and generation payload fields"
]) {
  assert.ok(
    openApiVerifier.includes(pattern) || runtimeContractVerifier.includes(pattern),
    `public asset/generation contract verifier must keep checking ${pattern}.`
  );
}

for (const pattern of [
  "PaymentProviderListResponse",
  "PaymentProvider",
  "assertPaymentProvidersOpenApiContract",
  "toPublicPaymentProviderPayload",
  "public payment provider payload fields"
]) {
  assert.ok(
    openApiVerifier.includes(pattern) || runtimeContractVerifier.includes(pattern),
    `public payment provider contract verifier must keep checking ${pattern}.`
  );
}

for (const pattern of [
  "PaymentOrderResponse",
  "GenerationPaymentOrderResponse",
  "CryptoPaymentResponse",
  "PlatformPaymentResponse",
  "TelegramStarsPaymentResponse",
  "assertPaymentOrdersOpenApiContract",
  "toPublicPaymentOrderPayload",
  "toPublicCryptoPaymentPayload",
  "toPublicTelegramStarsPaymentPayload",
  "toPublicPlatformPaymentPayload",
  "public payment order payload fields"
]) {
  assert.ok(
    openApiVerifier.includes(pattern) || runtimeContractVerifier.includes(pattern),
    `public payment order contract verifier must keep checking ${pattern}.`
  );
}

const deploymentReadinessVerifier = read("backend/scripts/verifyDeploymentReadinessContract.ts");
const deploymentReadinessSources = [
  deploymentReadinessVerifier,
  openApiVerifier,
  read("backend/src/routes/admin.routes.ts"),
  read("backend/src/services/readiness.service.ts"),
  read("admin/src/pages/SettingsPage.tsx")
];
for (const pattern of [
  "verify:deployment-readiness",
  "DeploymentReadinessResponse",
  "assertDeploymentReadinessOpenApiContract",
  "getDeploymentReadiness",
  "adminRouter.get(\"/system/readiness\"",
  "queryKey: [\"system-readiness\"]",
  "上线 Readiness",
  "manualAcceptanceRequired"
]) {
  assert.ok(
    deploymentReadinessSources.some((source) => source.includes(pattern)),
    `deployment readiness contract verifier must keep checking ${pattern}.`
  );
}

const markdownOutsideDocs = walk(".")
  .filter((file) => extname(file).toLowerCase() === ".md")
  .filter((file) => !file.startsWith(`docs\\`) && !file.startsWith("docs/"))
  .filter((file) => basename(file).toLowerCase() !== "readme.md");
assert.deepEqual(markdownOutsideDocs, [], "Only README.md files may be markdown outside docs/.");

assert.ok(existsDir("app/.git"), "app/ must remain the user app git repository.");
assert.equal(git(["-C", "app", "remote", "get-url", "origin"]), "git@github.com:seeFactory/userapp.git");
assert.ok(existsDir("dashboard/.git"), "dashboard/ must remain the Dashboard git repository.");
assert.equal(git(["-C", "dashboard", "remote", "get-url", "origin"]), "git@github.com:seeFactory/dashboard.git");
assert.ok(existsFile("dashboard/pnpm-lock.yaml"), "dashboard/pnpm-lock.yaml must exist for reproducible Dashboard installs.");
assert.ok(
  git(["-C", "dashboard", "ls-files", "--error-unmatch", "pnpm-lock.yaml"]),
  "dashboard/pnpm-lock.yaml must be tracked by git."
);

const forbiddenPatterns = [
  { pattern: /BRIDGE_API_KEYS\s*[:=]\s*["']?[A-Za-z0-9_-]{20,}:[A-Za-z0-9_-]{20,}/, label: "real-looking BRIDGE_API_KEYS pair" }
];

const mojibakePatterns = [
  { pattern: /\uFFFD/, label: "replacement character" },
  { pattern: /瀵煎嚭|鏂囦欢|涓嬭浇|鍦板潃|涓虹┖/, label: "export/download mojibake" },
  { pattern: /骞冲彴|杩愯惀|搴旂敤|澶辫触/, label: "platform/configuration mojibake" },
  { pattern: /闇€姹|绠＄悊|灏忕▼|鏍￠獙|鍙嶉|浣撶郴/, label: "documentation title mojibake" },
  { pattern: /鍒涗綔|鍚庡彴|鐢熸垚|浣滃搧|宸插叧闂/, label: "product copy mojibake" },
  { pattern: /卞拰|硶寰|涓|鍏呭€|娣€|枃妗/, label: "Chinese copy mojibake" }
];

const sensitiveHits = [];
const mojibakeHits = [];
for (const file of scanTextFiles()) {
  const absolute = join(workspaceRoot, file);
  if (statSync(absolute).size > 2 * 1024 * 1024) continue;
  const source = readFileSync(absolute, "utf8");
  const normalizedFile = file.replaceAll("\\", "/");
  for (const { pattern, label } of forbiddenPatterns) {
    if (pattern.test(source)) {
      sensitiveHits.push(`${relative(workspaceRoot, absolute)}: ${label}`);
    }
  }
  if (normalizedFile === "scripts/verify-workspace-policy.mjs") continue;
  for (const { pattern, label } of mojibakePatterns) {
    if (pattern.test(source)) {
      mojibakeHits.push(`${relative(workspaceRoot, absolute)}: ${label}`);
    }
  }
}
assert.deepEqual(sensitiveHits, [], "Sensitive payment credentials must not be committed.");
assert.deepEqual(mojibakeHits, [], "Text files must not contain common UTF-8 mojibake fragments.");

console.log(JSON.stringify({
  checked: [
    "workspace root name",
    "required app/backend/admin/docs directories",
    "unexpected root entries",
    "pnpm workspace packages",
    "root gitignore workspace ownership boundaries",
    "root verify script order",
    "root verify package orchestration",
    "app verification chain",
    "backend verification chain",
    "admin verification chain",
    "contract documentation prefixes",
    "complete payment skill lock verifier patterns",
    "required core docs and openapi files",
    "markdown placement policy",
    "app git repository and remote",
    "dashboard git repository, remote and lockfile",
    "payment credential leak scan",
    "common UTF-8 mojibake scan"
  ]
}, null, 2));
