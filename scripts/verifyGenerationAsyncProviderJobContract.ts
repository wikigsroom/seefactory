import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  GENERATION_PROCESSING_STALE_TIMEOUT_MS,
  GENERATION_PROVIDER_REQUEST_TIMEOUT_MS
} from "../src/config/generationTimeouts.js";

const root = resolve(import.meta.dirname, "..");

function source(path: string) {
  return readFileSync(resolve(root, path), "utf8");
}

function assertIncludes(haystack: string, needle: string, label: string) {
  assert.ok(haystack.includes(needle), `${label} must include ${needle}`);
}

const newApiProvider = source("src/providers/newapi.provider.ts");
const generationService = source("src/services/generation.service.ts");
const providerService = source("src/services/provider.service.ts");
const generationWorker = source("src/workers/generation.worker.ts");
const catalog = source("src/config/generationToolCatalog.ts");
const generationTimeouts = source("src/config/generationTimeouts.ts");
const envSource = source("src/config/env.ts");

assertIncludes(newApiProvider, 'generationMode?: "sync_result" | "async_polling"', "NewAPI provider mode contract");
assertIncludes(newApiProvider, '"/v1/video/generations"', "NewAPI video create/poll endpoints");
assertIncludes(newApiProvider, "pending: true", "NewAPI async pending result");
assertIncludes(newApiProvider, "pollNewApiGenerationJob", "NewAPI async polling function");
assertIncludes(newApiProvider, "video_url", "video result url extraction");
assertIncludes(newApiProvider, "directResultUrlKeys", "direct media url priority list");
assertIncludes(newApiProvider, "scoreResultUrl", "result url scoring must avoid proxy content urls");
assertIncludes(newApiProvider, "\\/v1\\/videos\\/", "NewAPI proxy content url de-prioritization");
assertIncludes(newApiProvider, "isLikelyNonResultUrlKey", "NewAPI result URL extraction must ignore chat and polling URLs");
assertIncludes(newApiProvider, "expectedAssetTypeFromConfig", "NewAPI result downloads must validate expected media type");
assertIncludes(newApiProvider, "NEWAPI_RESULT_CONTENT_TYPE_MISMATCH", "NewAPI result downloads must reject HTML or wrong media types");
assertIncludes(newApiProvider, "extractPollingEndpoint", "NewAPI async jobs must honor provider returned poll_url");
assertIncludes(newApiProvider, "resolvePollingUrlForJob", "NewAPI async jobs must normalize polling endpoint selection");
assertIncludes(newApiProvider, "pollingEndpointMatchesJob(providerEndpoint", "NewAPI async jobs must reject mismatched provider poll_url when task endpoint exists");
assertIncludes(newApiProvider, "fallbackEndpoint", "NewAPI async jobs must fall back to configured task polling endpoint");
assertIncludes(newApiProvider, "pendingStatuses(config).includes(upstreamStatus)", "NewAPI async jobs must keep pending tasks polling before result download");
assertIncludes(newApiProvider, "resultDownloadFailed", "NewAPI result download failure contract");
assertIncludes(newApiProvider, "resultSourceUrl", "NewAPI result source URL persistence");
assertIncludes(newApiProvider, "fetchGeneratedUrlForUpload", "NewAPI result download retry helper");
assertIncludes(newApiProvider, "GENERATION_PROVIDER_REQUEST_TIMEOUT_MS", "NewAPI generation request timeout policy");
assertIncludes(newApiProvider, "NewAPI generation request timed out after", "NewAPI generation timeout error detail");
assertIncludes(newApiProvider, "upstreamHttpStatus", "NewAPI upstream HTTP status diagnostics");
assertIncludes(newApiProvider, "responsePayload: json", "NewAPI upstream error response persistence");

assertIncludes(providerService, "generationRuntimeDefaults", "platform model runtime defaults");
assertIncludes(providerService, 'selectedRoute.generationMode === "async_polling"', "native video endpoint async runtime selection");
assertIncludes(providerService, "protocolRoute: selectedRoute.protocolRoute", "metadata-driven media protocol routing");
assertIncludes(providerService, "pollGenerationProviderJob", "provider job polling bridge");
assertIncludes(providerService, "settings.generationTimeoutMs", "provider generation timeout must not reuse model health timeout");

assertIncludes(generationService, "ProviderJobModel", "generation service provider job persistence");
assertIncludes(generationService, "attachPendingProviderJob", "pending provider job attachment");
assertIncludes(generationService, "completeProcessingTask", "shared completion lifecycle");
assertIncludes(generationService, "pollPendingGenerationProviderJobs", "provider job poller");
assertIncludes(generationService, "{ providerJobId: { $exists: false } }", "async tasks excluded from stale requeue");
assertIncludes(generationService, "RESULT_DOWNLOAD_MAX_ATTEMPTS", "result download retry ceiling");
assertIncludes(generationService, "nextResultDownloadAt", "result download retry scheduling");
assertIncludes(generationService, "job.pollingUrl = result.pollingUrl", "provider returned polling URL must be persisted across poll ticks");
assertIncludes(generationService, "recordFailedProviderAttempt", "synchronous failed provider attempts must be persisted");
assertIncludes(generationService, "providerJobId: failedProviderJob?._id", "failed task must retain its diagnostic ProviderJob");

assertIncludes(generationWorker, "pollPendingGenerationProviderJobs", "generation worker provider job polling");
assertIncludes(catalog, 'generationMode: "async_polling"', "catalog video model runtime schema");
assertIncludes(catalog, 'generationMode: "sync_result"', "catalog image model runtime schema");
assertIncludes(catalog, "GENERATION_PROVIDER_REQUEST_TIMEOUT_MS", "catalog generation timeout policy");
assertIncludes(generationTimeouts, "20 * 60 * 1000", "provider generation timeout must remain 20 minutes");
assertIncludes(generationTimeouts, "25 * 60 * 1000", "stale generation recovery must remain above provider timeout");
assertIncludes(envSource, "GENERATION_PROCESSING_STALE_TIMEOUT_MS", "worker stale timeout default policy");
assert.equal(GENERATION_PROVIDER_REQUEST_TIMEOUT_MS, 1_200_000, "provider generation timeout must be 20 minutes");
assert.equal(GENERATION_PROCESSING_STALE_TIMEOUT_MS, 1_500_000, "stale generation recovery must be 25 minutes");
assert.ok(
  GENERATION_PROCESSING_STALE_TIMEOUT_MS > GENERATION_PROVIDER_REQUEST_TIMEOUT_MS,
  "stale generation recovery must remain above the longest provider request"
);

console.log(JSON.stringify({
  checked: [
    "NewAPI sync/async mode contract",
    "video async create and poll endpoints",
    "ProviderJob persistence and polling",
    "synchronous failure ProviderJob diagnostics",
    "worker polling loop",
    "model catalog runtime schema",
    "20-minute provider request timeout",
    "25-minute stale-task recovery guard"
  ]
}, null, 2));
