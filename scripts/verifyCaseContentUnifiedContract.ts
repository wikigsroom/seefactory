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

function sliceBetween(source: string, start: string, end: string) {
  const startIndex = source.indexOf(start);
  const endIndex = source.indexOf(end, startIndex + start.length);
  assert.ok(startIndex >= 0, `Missing slice start: ${start}`);
  assert.ok(endIndex > startIndex, `Missing slice end: ${end}`);
  return source.slice(startIndex, endIndex);
}

const packageSource = readBackend("package.json");
const modelSource = readBackend("src/models/index.ts");
const serviceSource = readBackend("src/services/case-content.service.ts");
const seedSource = readBackend("src/services/seed.service.ts");
const userRoutesSource = readBackend("src/routes/user.routes.ts");
const adminRoutesSource = readBackend("src/routes/admin.routes.ts");
const syncScriptSource = readBackend("scripts/syncCaseContents.ts");
const dashboardSource = readWorkspace("dashboard/src/main.tsx");
const dashboardVerifySource = readWorkspace("dashboard/scripts/verify-dashboard-contract.mjs");

for (const pattern of [
  "\"case-contents:sync\": \"tsx scripts/syncCaseContents.ts\"",
  "\"verify:case-content-unified\": \"tsx scripts/verifyCaseContentUnifiedContract.ts\"",
  "pnpm verify:case-content-unified"
]) {
  assertIncludes(packageSource, pattern, `Backend package CaseContent unified contract must include ${pattern}.`);
}

for (const pattern of [
  "caseType: { type: String, enum: [\"prompt\", \"work\", \"workflow\"]",
  ".index({ caseType: 1, sourceId: 1 }, { unique: true, sparse: true })",
  "const caseFavoriteSchema = withBase",
  "export const CaseFavoriteModel = modelOf(\"CaseFavorite\", caseFavoriteSchema)"
]) {
  assertIncludes(modelSource, pattern, `CaseContent model must support unified source indexing: ${pattern}.`);
}

for (const pattern of [
  "export function promptCaseToCaseContentPayload",
  "caseType: \"prompt\" as const",
  "export function workToCaseContentPayload",
  "caseType: \"work\" as const",
  "export async function syncPromptCaseContent",
  "export async function syncWorkCaseContent",
  "export async function syncCaseContentSourceState",
  "export async function syncUnifiedCaseContents",
  "PromptCaseModel.find({ deletedAt: null })",
  "galleryStatus: { $in: [\"published\", \"hidden\"] }"
]) {
  assertIncludes(serviceSource, pattern, `CaseContent service must map prompt/work sources: ${pattern}.`);
}

for (const pattern of [
  "import { syncPromptCaseContent } from \"./case-content.service.js\"",
  "promptCaseContents: seedDiff",
  "await syncPromptCaseContent(savedPromptCase)"
]) {
  assertIncludes(seedSource, pattern, `Seed import must backfill prompt CaseContent: ${pattern}.`);
}

for (const pattern of [
  "import { syncPromptCaseContent, syncWorkCaseContent } from \"../services/case-content.service.js\"",
  "prompt: caseContent.prompt || \"\"",
  "params: caseContent.params || {}",
  "favorited: Boolean(options.favorited)",
  "{ title: keyword }, { summary: keyword }, { tags: keyword }, { prompt: keyword }",
  "CaseFavoriteModel.find({",
  "userRouter.post(\"/case-contents/:id/favorite\"",
  "userRouter.delete(\"/case-contents/:id/favorite\"",
  "await syncPromptCaseContent(promptCase)",
  "await syncPromptCaseContent(updatedPromptCase)",
  "await syncWorkCaseContent(work)"
]) {
  assertIncludes(userRoutesSource, pattern, `User routes must expose and sync unified CaseContent: ${pattern}.`);
}

const caseContentsRoute = sliceBetween(userRoutesSource, "userRouter.get(\"/case-contents\"", "userRouter.get(\"/case-contents/:id\"");
assert.ok(!caseContentsRoute.includes("caseType: \"workflow\""), "Public /case-contents must not be hard-coded to workflow cases.");

const governanceSource = sliceBetween(adminRoutesSource, "async function updateWorkflowCaseGovernance", "adminRouter.post(");
assert.ok(!governanceSource.includes("caseType: \"workflow\""), "Admin CaseContent governance must support prompt, work and workflow cases.");

for (const pattern of [
  "syncCaseContentSourceState",
  "syncPromptCaseContent",
  "syncWorkCaseContent",
  "await syncCaseContentSourceState(caseContent)",
  "await syncWorkCaseContent(work)",
  "resource === \"prompt-cases\"",
  "resource === \"case-contents\""
]) {
  assertIncludes(adminRoutesSource, pattern, `Admin routes must sync unified CaseContent governance: ${pattern}.`);
}

for (const pattern of [
  "connectMongo",
  "syncUnifiedCaseContents",
  "case-contents:sync"
]) {
  assertIncludes(`${syncScriptSource}\n${packageSource}`, pattern, `CaseContent backfill script must include ${pattern}.`);
}

for (const pattern of [
  'caseType?: "prompt" | "work" | "workflow"',
  'apiGet<PageData<CaseContent>>("/case-contents?pageSize=12")',
  "function caseContentTypeLabel",
  'return "提示词案例"',
  'return "作品案例"',
  'return "Workflow 案例"',
  "公开案例广场"
]) {
  assertIncludes(dashboardSource, pattern, `Dashboard must consume mixed CaseContent cases: ${pattern}.`);
  assertIncludes(dashboardVerifySource, pattern, `Dashboard verifier must lock mixed CaseContent cases: ${pattern}.`);
}

console.log("Unified CaseContent contract verified.");
