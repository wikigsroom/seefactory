import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GenerationTaskModel } from "../src/models/index.js";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");

function readSource(relativePath: string) {
  return readFileSync(resolve(backendRoot, relativePath), "utf8");
}

function assertIncludes(source: string, pattern: string, message: string) {
  assert.ok(source.includes(pattern), message);
}

function assertNotIncludes(source: string, pattern: string, message: string) {
  assert.ok(!source.includes(pattern), message);
}

function routeBlock(source: string, startPattern: string, endPattern: string) {
  const start = source.indexOf(startPattern);
  assert.ok(start >= 0, `Missing route block start: ${startPattern}`);
  const end = source.indexOf(endPattern, start + startPattern.length);
  assert.ok(end > start, `Missing route block end: ${endPattern}`);
  return source.slice(start, end);
}

const modelSource = readSource("src/models/index.ts");
const generationServiceSource = readSource("src/services/generation.service.ts");
const userRoutesSource = readSource("src/routes/user.routes.ts");
const adminRoutesSource = readSource("src/routes/admin.routes.ts");

assert.ok(GenerationTaskModel.schema.path("retryFromTaskId"), "GenerationTask.retryFromTaskId schema path is required.");
assertIncludes(modelSource, "retryFromTaskId", "GenerationTask model must persist retry source task id.");

assertIncludes(generationServiceSource, "UserModel", "Generation retry must load the original task owner.");
assertIncludes(generationServiceSource, "export async function retryGenerationTask", "Generation retry must be centralized in the service layer.");
assertIncludes(generationServiceSource, 'status: "failed"', "Generation retry must only accept failed source tasks.");
assertIncludes(generationServiceSource, "return createGenerationTask({", "Generation retry must reuse createGenerationTask.");
assertIncludes(generationServiceSource, "retryFromTaskId: task._id", "Retried tasks must keep retryFromTaskId.");
assertIncludes(generationServiceSource, 'status: { $in: ["queued", "processing"] }', "Retry must inherit active task limit through createGenerationTask.");
assertIncludes(generationServiceSource, 'type: "consume"', "Retry must inherit point consumption through createGenerationTask.");
assertIncludes(generationServiceSource, "generation_consume", "Retry consumption must use the standard generation idempotency pattern.");

assertIncludes(userRoutesSource, "retryGenerationTask", "User retry route must call the shared retry service.");
assertIncludes(userRoutesSource, 'userRouter.post("/generation-tasks/:id/retry"', "User retry route must exist.");

const adminRetryBlock = routeBlock(
  adminRoutesSource,
  'adminRouter.post("/generation-tasks/:id/retry"',
  'adminRouter.post("/generation-tasks/:id/sync"'
);
assertIncludes(adminRetryBlock, "retryGenerationTask(task._id)", "Admin retry route must call the shared retry service.");
assertIncludes(adminRetryBlock, 'await writeAudit(req, "retry", "generation-tasks"', "Admin retry must keep audit logging.");
assertNotIncludes(adminRetryBlock, 'task.status = "queued"', "Admin retry must not revive the failed task in place.");
assertNotIncludes(adminRetryBlock, "task.resultAssetIds = []", "Admin retry must not clear the failed task result fields in place.");
assertNotIncludes(adminRetryBlock, "WorkModel.updateOne(", "Admin retry must not mutate the failed work in place.");

console.log(JSON.stringify({
  checked: [
    "generation retry source schema field",
    "shared retry service",
    "failed-only retry source",
    "retry inherits active task limit",
    "retry inherits point consumption",
    "retry source task traceability",
    "user retry service usage",
    "admin retry service usage",
    "admin retry audit",
    "no in-place failed task revival"
  ]
}, null, 2));
