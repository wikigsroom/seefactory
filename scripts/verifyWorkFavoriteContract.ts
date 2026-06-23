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
const modelSource = readBackend("src/models/index.ts");
const userRoutesSource = readBackend("src/routes/user.routes.ts");
const openApiSource = readWorkspace("docs/api/openapi.yaml");
const dashboardSource = readWorkspace("dashboard/src/main.tsx");
const dashboardVerifySource = readWorkspace("dashboard/scripts/verify-dashboard-contract.mjs");

for (const pattern of [
  "\"verify:work-favorite\": \"tsx scripts/verifyWorkFavoriteContract.ts\"",
  "pnpm verify:work-favorite"
]) {
  assertIncludes(packageSource, pattern, `Backend package must register work favorite verifier: ${pattern}`);
}

for (const pattern of [
  "const workFavoriteSchema = withBase",
  ".index({ userId: 1, workId: 1 }, { unique: true })",
  "export const WorkFavoriteModel = modelOf(\"WorkFavorite\", workFavoriteSchema)"
]) {
  assertIncludes(modelSource, pattern, `WorkFavorite model contract must include ${pattern}`);
}

for (const pattern of [
  "WorkFavoriteModel",
  "function favoriteWorkIdSet",
  "favorited: Boolean(options.favorited)",
  "userRouter.post(\"/works/:id/favorite\"",
  "userRouter.delete(\"/works/:id/favorite\"",
  "workIsPubliclyCollectable(work)",
  "await syncWorkCaseContent(work)",
  "toPublicGalleryWorkPayload(work, { favorited:"
]) {
  assertIncludes(userRoutesSource, pattern, `User work favorite routes must include ${pattern}`);
}

for (const pattern of [
  "/works/{id}/favorite:",
  "summary: 收藏作品",
  "summary: 取消收藏作品",
  "favorited:"
]) {
  assertIncludes(openApiSource, pattern, `OpenAPI must document work favorite contract: ${pattern}`);
}

for (const pattern of [
  "favorited?: boolean",
  "\"gallery-favorite\"",
  "\"share-favorite\"",
  "toggleFavoriteWork",
  "apiPost<Work>(`/works/${work.id}/favorite`",
  "apiDelete<Work>(`/works/${work.id}/favorite`",
  "onRequireAuthAction({ type: \"gallery-favorite\", workId: work.id })",
  "onRequireAuthAction({ type: \"share-favorite\", workId: work.id, ticket })"
]) {
  assertIncludes(dashboardSource, pattern, `Dashboard must expose work favorite behavior: ${pattern}`);
  assertIncludes(dashboardVerifySource, pattern, `Dashboard verifier must lock work favorite behavior: ${pattern}`);
}

console.log("Work favorite contract verified.");
