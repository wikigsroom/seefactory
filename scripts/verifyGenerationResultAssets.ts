import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { GenerationTaskModel, WorkModel } from "../src/models/index.js";

const taskPath = GenerationTaskModel.schema.path("resultAssetIds");
const workPath = WorkModel.schema.path("resultAssetIds");

assert.ok(taskPath, "GenerationTask.resultAssetIds is required");
assert.ok(workPath, "Work.resultAssetIds is required");

const scriptDir = dirname(fileURLToPath(import.meta.url));
const backendRoot = resolve(scriptDir, "..");
const newApiProviderSource = readFileSync(resolve(backendRoot, "src/providers/newapi.provider.ts"), "utf8");
const generationServiceSource = readFileSync(resolve(backendRoot, "src/services/generation.service.ts"), "utf8");

assert.ok(
  newApiProviderSource.includes("const MAX_NEWAPI_ATTEMPTS = 5"),
  "NewAPI generation must keep a hard max-attempt constant of 5"
);
assert.ok(
  newApiProviderSource.includes("function configuredMaxAttempts"),
  "NewAPI generation must normalize provider maxAttempts"
);
assert.ok(
  newApiProviderSource.includes("function resolveMaxAttempts"),
  "NewAPI generation must resolve configured maxAttempts before execution"
);
assert.ok(
  newApiProviderSource.includes("const maxAttempts = resolveMaxAttempts(providers as any[])"),
  "runNewApiGeneration must use resolved maxAttempts"
);
assert.ok(
  newApiProviderSource.includes("Math.min(...providers.map((provider) => configuredMaxAttempts(provider)))"),
  "runNewApiGeneration must use the strictest enabled provider maxAttempts configuration"
);
assert.ok(
  !newApiProviderSource.includes("Math.max(...providers.map((provider: any) => Number(provider.maxAttempts || 5)), 5)"),
  "runNewApiGeneration must not force every task to attempt 5 times when Admin configured fewer"
);
assert.ok(
  generationServiceSource.includes("resultCount: 1"),
  "generation task processing must request exactly one result"
);
assert.ok(
  generationServiceSource.includes("maxAttempts: 5"),
  "generation task creation must persist the first-version maxAttempts contract"
);

console.log(JSON.stringify({
  checked: [
    "generation task resultAssetIds schema path",
    "work resultAssetIds schema path",
    "NewAPI hard max-attempt cap",
    "NewAPI configured maxAttempts normalization",
    "NewAPI strictest enabled-provider attempt limit",
    "generation result count fixed to 1",
    "generation task maxAttempts persisted"
  ]
}, null, 2));
