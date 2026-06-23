import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const routesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");
const workflowIncomeServiceSource = readFileSync(resolve(backendRoot, "src/services/workflow-income.service.ts"), "utf8");

function assertIncludes(pattern: string, message: string) {
  if (!routesSource.includes(pattern)) {
    throw new Error(message);
  }
}

function assertNotIncludes(source: string, pattern: string, message: string) {
  if (source.includes(pattern)) {
    throw new Error(message);
  }
}

function sliceBetween(start: string, end: string) {
  const startIndex = routesSource.indexOf(start);
  const endIndex = routesSource.indexOf(end, startIndex + start.length);
  if (startIndex === -1 || endIndex === -1) {
    throw new Error(`Unable to locate workflow contract slice: ${start} -> ${end}.`);
  }
  return routesSource.slice(startIndex, endIndex);
}

for (const pattern of [
  "function workflowCaseAccessState",
  "canRun",
  "runBlockedReason",
  "hasReplacementModel",
  "purchaseId",
  "workflowVisibilityOf",
  "versionStatus",
  "versionChecked",
  "publiclyListed",
  "purchaseRecord = caseContent.workflowVersionId",
  "access.runBlockedReason",
  "versionAccess",
  "toWorkflowPurchasePayload(purchase",
  "workflowCaseAccessState(caseContent, purchase, version, { versionChecked: true })",
  "case: caseContent ? toCaseContentPayload(caseContent, { version, purchase }) : undefined"
]) {
  assertIncludes(pattern, `Workflow access contract must include ${pattern}.`);
}

for (const pattern of [
  "runnable: access.runnable",
  "disabled: access.disabled",
  "disabledReason: access.disabledReason",
  "replacementAvailable: access.replacementAvailable",
  "creator: options.creator ?",
  "versionLabel: version ?",
  "purchasedVersion: version ?",
  "lastRun: options.lastRun ?",
  "lastRunAt: options.lastRun?.createdAt",
  "lastRunStatus: options.lastRun?.status",
  "trialRemaining: Math.max(0",
  "public: caseContent.public !== false",
  "listingStatus: caseContent.listingStatus || access.visibility || visibility",
  "deletedByAuthorAt: caseContent.deletedByAuthorAt",
  "userRouter.get(\"/workflow-cases/mine\"",
  "creatorUserId: req.auth!.objectId",
  "userRouter.get(\"/workflow-purchases\"",
  "userRouter.get(\"/workflow-cases/:id/purchase-status\"",
  "{ versionChecked: true }"
]) {
  assertIncludes(pattern, `Workflow purchase status payload must include ${pattern}.`);
}

const casePayloadSource = sliceBetween("function toCaseContentPayload", "function toWorkflowPurchasePayload");
const purchasePayloadSource = sliceBetween("function toWorkflowPurchasePayload", "function toPublicModelCapabilityPayload");
const workflowCaseDetailRoute = sliceBetween("userRouter.get(\"/workflow-cases/:id\"", "userRouter.get(\"/workflow-cases/:id/purchase-status\"");
const workflowPurchaseStatusRoute = sliceBetween("userRouter.get(\"/workflow-cases/:id/purchase-status\"", "userRouter.get(\"/workflows\"");
const workflowPurchasesRoute = sliceBetween("userRouter.get(\"/workflow-purchases\"", "userRouter.get(\"/workflow-creator-income\"");
const workflowCreatorIncomeSummaryRoute = sliceBetween("userRouter.get(\"/workflow-creator-income/summary\"", "userRouter.get(\"/workflow-creator-income\"");
const workflowCaseCloneRoute = sliceBetween("userRouter.post(\"/workflow-cases/:id/clone\"", "userRouter.get(\"/workflow-cases/:id/export\"");
const workflowOwnExportRoute = sliceBetween("userRouter.get(\"/workflows/:id/export\"", "userRouter.post(\"/workflows/import\"");
const workflowImportRoute = sliceBetween("userRouter.post(\"/workflows/import\"", "userRouter.post(\"/workflow-cases/:id/clone\"");
const workflowCaseExportRoute = sliceBetween("userRouter.get(\"/workflow-cases/:id/export\"", "userRouter.post(\"/workflow-cases/:id/delete\"");
const workflowPublishRoute = sliceBetween("userRouter.post(\"/workflows/:id/publish-case\"", "userRouter.get(\"/workflows/:id/export\"");

for (const pattern of [
  "const canExposeGraph = includeGraph && caseContent.licenseMode === \"open_free\"",
  "graph: canExposeGraph && version ? normalizedWorkflowGraph(version.graph) : undefined"
]) {
  if (!casePayloadSource.includes(pattern)) {
    throw new Error(`CaseContent payload must gate workflow graph with open_free license: ${pattern}.`);
  }
}

for (const pattern of [
  "case: caseContent ? toCaseContentPayload(caseContent, { version, purchase }) : undefined",
  "version: version ? toWorkflowVersionPayload(version, { includeGraph: false }) : undefined",
  "creator: options.creator ?",
  "lastRun: options.lastRun ?"
]) {
  if (!purchasePayloadSource.includes(pattern)) {
    throw new Error(`Workflow purchase payload must keep purchased templates graphless: ${pattern}.`);
  }
}

for (const pattern of [
  "UserModel.find({ _id: { $in: creatorIds }, deletedAt: null }).select(\"nickname avatarUrl\").lean()",
  "WorkflowRunModel.aggregate",
  "{ $group: { _id: \"$workflowVersionId\", doc: { $first: \"$$ROOT\" } } }",
  "creator: creatorMap.get(String(purchase.creatorUserId))",
  "lastRun: lastRunMap.get(String(purchase.workflowVersionId))"
]) {
  if (!workflowPurchasesRoute.includes(pattern)) {
    throw new Error(`Workflow purchases route must include display enrichment ${pattern}.`);
  }
}

for (const [label, source] of [
  ["CaseContent payload", casePayloadSource],
  ["WorkflowPurchase payload", purchasePayloadSource],
  ["workflow purchase status route", workflowPurchaseStatusRoute],
  ["workflow purchases route", workflowPurchasesRoute],
  ["workflow creator income summary route", workflowCreatorIncomeSummaryRoute]
] as const) {
  for (const forbidden of ["apiKey", "configEncrypted", "providerConfig", "internalCost", "upstreamRequestTemplate"]) {
    assertNotIncludes(source, forbidden, `${label} must not expose sensitive provider field ${forbidden}.`);
  }
}

for (const pattern of [
  "getWorkflowCreatorIncomeSummary(req.auth!.objectId)",
  "settleExpiredWorkflowCreatorIncomes({ creatorUserId: req.auth!.objectId, limit: 100 })"
]) {
  if (!workflowCreatorIncomeSummaryRoute.includes(pattern)) {
    throw new Error(`Workflow creator income summary route must include ${pattern}.`);
  }
}

for (const forbidden of ["run.input", "run.params", "node.output", "uploadedAsset", "inputAsset"]) {
  assertNotIncludes(workflowCreatorIncomeSummaryRoute, forbidden, `Workflow creator summary route must not expose ${forbidden}.`);
}

for (const pattern of [
  "export async function getWorkflowCreatorIncomeSummary",
  "WorkflowPurchaseModel.distinct(\"buyerUserId\"",
  "WorkflowRunModel.distinct(\"userId\"",
  "templateCreatorUserId: creatorUserId",
  "uniqueBuyerCount",
  "uniqueRunnerCount",
  "totalPurchaseCount",
  "totalRunCount",
  "privacy",
  "runnerInput",
  "uploadedAssets",
  "nodeOutputs",
  "privateWorks"
]) {
  if (!workflowIncomeServiceSource.includes(pattern)) {
    throw new Error(`Workflow creator summary service must include ${pattern}.`);
  }
}

for (const pattern of [
  "const seeflowBlockedKeyFragments",
  "const seeflowBlockedExactKeys",
  "function sanitizeSeeflowValue",
  "function sanitizeSeeflowGraph",
  "function sanitizeSeeflowManifest",
  "function buildSeeflowExportManifest",
  "isBinaryLikeSeeflowString",
  "providerconfig",
  "providerkey",
  "newapimodel",
  "upstreamrequesttemplate",
  "requesttemplate",
  "internalcost",
  "baseurl",
  "endpoint",
  "rawcreateresponse",
  "rawstatusresponse",
  "costpoints",
  "pricepoints"
]) {
  assertIncludes(pattern, `Workflow .seeflow sanitizer contract must include ${pattern}.`);
}

for (const pattern of [
  "buildSeeflowExportManifest",
  "WorkflowManifestModel.create"
]) {
  if (!workflowOwnExportRoute.includes(pattern)) {
    throw new Error(`Own workflow .seeflow export must sanitize and audit manifest: ${pattern}.`);
  }
  if (!workflowCaseExportRoute.includes(pattern)) {
    throw new Error(`Open workflow case .seeflow export must sanitize and audit manifest: ${pattern}.`);
  }
}

for (const pattern of [
  "sanitizeSeeflowManifest(body.manifest)",
  "const graph = manifest.graph",
  "isImportedFromSeeflow: true",
  "WorkflowManifestModel.create"
]) {
  if (!workflowImportRoute.includes(pattern)) {
    throw new Error(`Workflow .seeflow import must sanitize private draft and audit manifest: ${pattern}.`);
  }
}

for (const pattern of [
  "includeGraph: caseContent.licenseMode === \"open_free\"",
  "purchase",
  "trialUsed"
]) {
  if (!workflowCaseDetailRoute.includes(pattern)) {
    throw new Error(`Workflow case detail must only expose graph for open_free and include user access context: ${pattern}.`);
  }
}

for (const [label, source] of [
  ["workflow case clone", workflowCaseCloneRoute],
  ["workflow case export", workflowCaseExportRoute]
] as const) {
  if (!source.includes("licenseMode: \"open_free\"")) {
    throw new Error(`${label} route must only allow open_free workflow cases.`);
  }
  if (source.includes("licenseMode: \"closed_paid\"")) {
    throw new Error(`${label} route must never allow closed_paid workflow cases.`);
  }
}

for (const pattern of [
  "version: toWorkflowVersionPayload(version, { includeGraph: licenseMode === \"open_free\" })",
  "case: toCaseContentPayload(caseContent, { includeGraph: licenseMode === \"open_free\", version })",
  "allowClone: licenseMode === \"open_free\"",
  "allowExport: licenseMode === \"open_free\"",
  "purchaseRequired: licenseMode === \"closed_paid\""
]) {
  if (!workflowPublishRoute.includes(pattern)) {
    throw new Error(`Workflow publish response must preserve license-specific exposure and commercial flags: ${pattern}.`);
  }
}

console.log("Workflow access contract verified.");
