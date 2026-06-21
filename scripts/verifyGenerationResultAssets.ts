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
const userRoutesSource = readFileSync(resolve(backendRoot, "src/routes/user.routes.ts"), "utf8");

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
  generationServiceSource.includes("cost: mode.costPoints ?? mode.cost ?? tool.cost"),
  "generation mode costPoints must override legacy mode cost and tool cost"
);
assert.ok(
  generationServiceSource.includes("function normalizedCostPoints"),
  "generation cost points must be normalized to integer points"
);
assert.ok(
  generationServiceSource.includes("当前模式不支持按槽位提交素材"),
  "mode validation must reject inputAssets when the selected mode has no asset slots"
);
assert.ok(
  generationServiceSource.includes("当前模式不支持该素材槽位"),
  "mode validation must reject inputAssets entries whose slotKey is not configured for the mode"
);
assert.ok(
  generationServiceSource.includes("allowedSlotKeys"),
  "mode validation must validate submitted slot keys against configured assetSlots"
);
assert.ok(
  generationServiceSource.includes("maxAttempts: 5"),
  "generation task creation must persist the first-version maxAttempts contract"
);
assert.ok(
  userRoutesSource.includes("function normalizeGenerationInputAssetsPayload"),
  "user generation route must normalize inputAssets payloads"
);
assert.ok(
  userRoutesSource.includes("z.array(generationInputAssetEntrySchema)"),
  "user generation route must accept array-form inputAssets entries"
);
assert.ok(
  generationServiceSource.includes("async function resolveGenerationQuote"),
  "generation service must expose a shared quote resolver"
);
assert.ok(
  generationServiceSource.includes("export async function quoteGenerationCost"),
  "generation direct payment order must be able to reuse validated generation pricing"
);
assert.ok(
  userRoutesSource.includes("typeof body.prompt === \"string\""),
  "generation direct payment order must switch to full generation quote when prompt is provided"
);
assert.ok(
  userRoutesSource.includes("quoteGenerationCost({"),
  "generation direct payment order must call quoteGenerationCost"
);
assert.ok(
  userRoutesSource.includes("modelKey: body.modelKey") &&
    userRoutesSource.includes("params: body.params") &&
    userRoutesSource.includes("inputAssets: normalizeGenerationInputAssetsPayload(body.inputAssets)"),
  "generation direct payment order must pass model, params and inputAssets into quoteGenerationCost"
);
assert.ok(
  userRoutesSource.includes("costPointsForMode(tool, selectedMode)"),
  "generation direct payment order must keep legacy mode costPoints fallback"
);

console.log(JSON.stringify({
  checked: [
    "generation task resultAssetIds schema path",
    "work resultAssetIds schema path",
    "NewAPI hard max-attempt cap",
    "NewAPI configured maxAttempts normalization",
    "NewAPI strictest enabled-provider attempt limit",
    "generation result count fixed to 1",
    "mode costPoints pricing contract",
    "mode inputAssets rejected without configured slots",
    "unknown mode asset slot rejection",
    "array-form inputAssets route normalization",
    "generation direct payment full generation quote pricing",
    "generation direct payment legacy mode pricing fallback",
    "generation task maxAttempts persisted"
  ]
}, null, 2));
