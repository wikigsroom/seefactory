import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const seedSource = readFileSync(resolve(backendRoot, "src/services/seed.service.ts"), "utf8");
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");
const toolCatalogSource = readFileSync(resolve(backendRoot, "src/config/generationToolCatalog.ts"), "utf8");

function assertIncludes(source: string, pattern: string, message: string) {
  if (!source.includes(pattern)) {
    throw new Error(message);
  }
}

for (const pattern of [
  "CaseContentModel",
  "UserModel",
  "WorkflowModel",
  "WorkflowVersionModel",
  "workflowSeedAuthor",
  "seefactory-workflow-seed",
  "initialWorkflowCaseSeeds",
  "licenseMode: \"open_free\"",
  "licenseMode: \"closed_paid\"",
  "allowClone: true",
  "allowExport: true",
  "purchaseRequired: true",
  "trialEnabled: true",
  "trialLimitPerUser: 2",
  "schemaVersion: \"seeFactory.workflow.v1\"",
  "toolKey: \"image-gpt-image-2\"",
  "toolKey: \"video-jimeng-video-3-0-fast\"",
  "model: \"newapi.gpt-image-2\"",
  "model: \"newapi.jimeng-video-3.0-fast\"",
  "style: \"冷调商业摄影\"",
  "style: \"深空电影感\"",
  "style: \"产品广告\"",
  "runForm",
  "workflowCases: seedDiff",
  "async function importWorkflowCaseSeeds",
  "WorkflowModel.create",
  "WorkflowVersionModel.create",
  "CaseContentModel.create",
  "CaseContentModel.updateOne",
  "estimateSeedWorkflowPoints",
  "await importWorkflowCaseSeeds();"
]) {
  assertIncludes(seedSource, pattern, `Workflow seed contract must include ${pattern}.`);
}

for (const pattern of [
  "userRouter.post(\"/workflow-cases/:id/purchase\"",
  "await adjustCredits({",
  "reason: \"workflow_purchase\"",
  "const frozenUntil = new Date(Date.now() + 72 * 60 * 60 * 1000);",
  "WorkflowCreatorIncomeModel.create",
  "status: \"frozen\"",
  "await WorkModel.updateMany(",
  "lockedUntilPurchase: false",
  "userRouter.post(\"/workflow-cases/:id/trial-run\"",
  "trialUsed >= Number(caseContent.trialLimitPerUser || 0)",
  "userRouter.post(\"/workflow-cases/:id/run\"",
  "WORKFLOW_PURCHASE_REQUIRED",
  "sanitizeWorkflowRunInputByRunForm(body, version.runForm)"
]) {
  assertIncludes(userRoutesSource, pattern, `Workflow purchase/run end-to-end contract must include ${pattern}.`);
}

for (const pattern of [
  "styles: [\"深空电影感\", \"冷调商业摄影\", \"品牌漫画\", \"赛博霓虹\"]",
  "styles: [\"电影运镜\", \"产品广告\", \"赛博霓虹\", \"真实记录\"]"
]) {
  assertIncludes(toolCatalogSource, pattern, `Workflow seed enum contract must include ${pattern}.`);
}

console.log("Workflow seed and end-to-end purchase/run contract verified.");
