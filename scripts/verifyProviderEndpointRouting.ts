import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  extractProviderEndpointTypes,
  normalizeProviderEndpointTypes,
  providerModelCatalog,
  providerEndpointMetadataPresent,
  selectProviderEndpointRoute
} from "../src/config/providerChannelCatalog.js";
import { testProvider } from "../src/services/provider.service.js";

assert.deepEqual(
  normalizeProviderEndpointTypes(["openai", "image_generation", "OPENAI-VIDEO", "unknown", "openai"]),
  ["openai", "image-generation", "openai-video"]
);
assert.equal(providerEndpointMetadataPresent({ supported_endpoint_types: [] }), true);
assert.equal(providerEndpointMetadataPresent({ id: "tuzi.nano-banana-2" }), false);
assert.deepEqual(
  extractProviderEndpointTypes({ supported_endpoint_types: ["openai"] }),
  ["openai"]
);

const nanoBananaRoute = selectProviderEndpointRoute({
  modality: "image",
  endpointTypes: ["openai"]
});
assert.deepEqual(nanoBananaRoute, {
  endpointType: "openai",
  endpoint: "/v1/chat/completions",
  adapter: "openai-chat-image",
  protocolRoute: "openai_chat_media",
  mediaChatAdapter: true,
  generationMode: "sync_result",
  manualOverride: false
});

const openAiVideoRoute = selectProviderEndpointRoute({
  modality: "video",
  endpointTypes: ["openai"]
});
assert.equal(openAiVideoRoute?.endpoint, "/v1/chat/completions");
assert.equal(openAiVideoRoute?.protocolRoute, "openai_chat_media");
assert.equal(openAiVideoRoute?.mediaChatAdapter, true);

assert.equal(selectProviderEndpointRoute({
  modality: "image",
  endpointTypes: ["openai", "image-generation"]
})?.endpointType, "image-generation");
assert.equal(selectProviderEndpointRoute({
  modality: "video",
  endpointTypes: ["openai", "openai-video"]
})?.endpointType, "openai-video");
assert.equal(selectProviderEndpointRoute({
  modality: "text",
  endpointTypes: ["gemini", "openai"]
})?.endpointType, "openai");

assert.equal(selectProviderEndpointRoute({ modality: "image", endpointTypes: [] }), null);
assert.equal(selectProviderEndpointRoute({ modality: "video", endpointTypes: ["image-generation"] }), null);
assert.equal(selectProviderEndpointRoute({ modality: "video", endpointTypes: ["gemini"] }), null);

const manualRoute = selectProviderEndpointRoute({
  modality: "image",
  endpointTypes: [],
  schema: {
    endpointRoutingOverride: {
      endpointType: "openai",
      endpoint: "/custom/chat/completions"
    }
  }
});
assert.equal(manualRoute?.manualOverride, true);
assert.equal(manualRoute?.endpoint, "/custom/chat/completions");
assert.equal(manualRoute?.mediaChatAdapter, true);

const originalFetch = globalThis.fetch;
let modelListUrl = "";
globalThis.fetch = async (input) => {
  modelListUrl = String(input);
  return new Response(JSON.stringify({ data: [] }), {
    status: 200,
    headers: { "content-type": "application/json" }
  });
};
try {
  const providerHealth = await testProvider({
    endpointBaseUrl: "https://provider.invalid/v1",
    apiKeyEncrypted: "offline-test-key",
    settings: { modelsEndpoint: "/v1/models" }
  });
  assert.equal(providerHealth.ok, true);
  assert.equal(modelListUrl, "https://provider.invalid/v1/models");
} finally {
  globalThis.fetch = originalFetch;
}

const legacyManualRoute = selectProviderEndpointRoute({
  modality: "image",
  endpointTypes: [],
  schema: { newApi: { endpoint: "/legacy/v1/images/generations" } }
});
assert.equal(legacyManualRoute?.endpointType, "image-generation");
assert.equal(legacyManualRoute?.endpoint, "/legacy/v1/images/generations");
assert.equal(legacyManualRoute?.manualOverride, true);

const catalogRoutes = providerModelCatalog.map((item) => ({
  item,
  route: selectProviderEndpointRoute({
    modality: item.modality,
    endpointTypes: ["openai"],
    schema: { endpointRoutingOverride: item.endpointPolicy }
  })
}));
assert.ok(catalogRoutes.every(({ route }) => route?.manualOverride), "every curated model must use an explicit endpoint policy");
assert.equal(catalogRoutes.filter(({ route }) => route?.endpointType === "openai").length, 39);
assert.equal(catalogRoutes.filter(({ route }) => route?.endpointType === "image-generation").length, 10);
assert.equal(catalogRoutes.filter(({ route }) => route?.endpointType === "openai-video").length, 0);
const sub2apiImage = catalogRoutes.find(({ item }) => item.upstreamModelName === "sub2api.gpt-image-2")!;
assert.equal(sub2apiImage.route?.endpoint, "/v1/images/generations");
assert.equal(sub2apiImage.item.endpointPolicy.confidence, "observed");
const tuziImage = catalogRoutes.find(({ item }) => item.upstreamModelName === "tuzi.gpt-image-2")!;
assert.equal(tuziImage.route?.endpoint, "/v1/chat/completions");
assert.equal(tuziImage.item.endpointPolicy.confidence, "observed");
for (const item of providerModelCatalog.filter((entry) => entry.familyKey === "nano-banana" || entry.familyKey === "gemini-image")) {
  assert.equal(item.endpointPolicy.endpoint, "/v1/chat/completions", `${item.upstreamModelName} must keep chat media compatibility`);
}

const syncSource = readFileSync(resolve("scripts/syncProviderChannelCatalog.ts"), "utf8");
for (const token of [
  "testProvider(provider)",
  "syncProviderModels(provider)",
  "curated per-model policy",
  "providerEndpointMetadataPresent",
  "selectProviderEndpointRoute",
  "endpointRoutingOverride: item.endpointPolicy",
  "endpointTypes,",
  "selectedEndpoint: selectedRoute?.endpoint || null",
  'disabledReason: "上游接口协议暂不支持"',
  'endpointRoutingError: selectedRoute ? null : "upstream_endpoint_not_supported"',
  "publicEnabled: false"
]) {
  assert.ok(syncSource.includes(token), `provider catalog sync must include ${token}`);
}

const providerServiceSource = readFileSync(resolve("src/services/provider.service.ts"), "utf8");
for (const token of [
  "protocolRoute: selectedRoute.protocolRoute",
  "mediaChatAdapter: selectedRoute.mediaChatAdapter",
  '"PROVIDER_ENDPOINT_UNROUTABLE"',
  "endpointRoutingOverride"
]) {
  const source = token === "endpointRoutingOverride"
    ? readFileSync(resolve("src/config/providerChannelCatalog.ts"), "utf8")
    : providerServiceSource;
  assert.ok(source.includes(token), `runtime endpoint routing must include ${token}`);
}

console.log(JSON.stringify({
  nanoBananaRoute,
  openAiVideoRoute,
  nativeImagePreferred: true,
  nativeVideoWhenDeclared: true,
  emptyEndpointMetadataBlocked: true,
  manualOverridePreserved: true,
  catalogRouteCounts: {
    openai: 39,
    imageGeneration: 10,
    openaiVideo: 0
  },
  sub2apiImageEndpoint: sub2apiImage.route?.endpoint,
  tuziImageEndpoint: tuziImage.route?.endpoint,
  baseUrlV1Deduplicated: modelListUrl === "https://provider.invalid/v1/models"
}, null, 2));
