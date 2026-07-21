import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { providerChannelForModel, providerModelCatalog } from "../src/config/providerChannelCatalog.js";
import {
  callablePublicationState,
  releaseStateDuringCatalogSync
} from "../src/config/providerChannelRelease.js";

const meteredModels = new Set([
  "sidcloud.doubao",
  "sidcloud.tongyi-qwen3-max-model",
  "sidcloud.tongyi-qwen3-max-thinking",
  "sub2api.gpt-5.5",
  "tuzi.gemini-3-pro-preview"
]);

const releaseRows = providerModelCatalog.map((item) => {
  const channel = providerChannelForModel(item.upstreamModelName);
  assert.ok(channel, `channel missing for ${item.upstreamModelName}`);
  return {
    item,
    state: callablePublicationState({
      channelPrefix: channel.prefix,
      pricingPending: meteredModels.has(item.upstreamModelName)
    })
  };
});
const callable = releaseRows.filter((row) => row.state.publicEnabled);
assert.equal(callable.length, 28);
assert.equal(callable.filter((row) => row.item.modality === "image").length, 16);
assert.equal(callable.filter((row) => row.item.modality === "video").length, 11);
assert.equal(callable.filter((row) => row.item.modality === "text").length, 1);
assert.ok(callable.every((row) => row.state.status === "online"));

const unavailable = releaseRows.filter((row) => !row.state.publicEnabled);
assert.equal(unavailable.length, 21);
assert.ok(unavailable.every((row) => row.state.status === "testing"));
assert.equal(unavailable.filter((row) => row.item.upstreamModelName.startsWith("sidcloud.")).length, 19);
assert.equal(unavailable.filter((row) => meteredModels.has(row.item.upstreamModelName)).length, 5);

assert.deepEqual(releaseStateDuringCatalogSync({
  channelPrefix: "camel",
  pricingPending: false,
  existing: {
    status: "online",
    publicEnabled: true,
    schema: { capabilityVerified: false, callableConfigured: true }
  }
}), {
  status: "online",
  publicEnabled: true,
  capabilityVerified: false,
  callableConfigured: true,
  disabledReason: ""
});
assert.equal(releaseStateDuringCatalogSync({
  channelPrefix: "sidcloud",
  pricingPending: false,
  existing: { status: "online", publicEnabled: true }
}).publicEnabled, false);
assert.equal(callablePublicationState({
  channelPrefix: "tuzi",
  pricingPending: false,
  endpointRoutable: false
}).publicEnabled, false);
assert.equal(callablePublicationState({
  channelPrefix: "tuzi",
  pricingPending: false,
  endpointRoutable: false
}).disabledReason, "上游接口协议暂不支持");
assert.equal(releaseStateDuringCatalogSync({
  channelPrefix: "tuzi",
  pricingPending: true,
  existing: { status: "online", publicEnabled: true }
}).disabledReason, "按量计费暂未开放");

const syncSource = readFileSync(resolve("scripts/syncProviderChannelCatalog.ts"), "utf8");
const publicationSource = readFileSync(resolve("scripts/publishProviderCallableChannels.ts"), "utf8");
for (const token of [
  "releaseStateDuringCatalogSync",
  "publicEnabled: releaseState.publicEnabled",
  "status: releaseState.status",
  "callableConfigured: releaseState.callableConfigured"
]) {
  assert.ok(syncSource.includes(token), `catalog sync must preserve release state through ${token}`);
}
for (const token of [
  "provider_model_listing_only",
  "generationSubmitted: false",
  "callablePublicationState",
  "endpointRoutable: schema.endpointRoutable === true",
  "testProvider(provider)"
]) {
  assert.ok(publicationSource.includes(token), `callable publication must include ${token}`);
}
for (const forbidden of ["runNewApiGeneration", "/v1/images/generations", "/v1/video/generations"]) {
  assert.ok(!publicationSource.includes(forbidden), `callable publication must not submit generation through ${forbidden}`);
}

console.log(JSON.stringify({
  callableCount: callable.length,
  callableByModality: {
    image: callable.filter((row) => row.item.modality === "image").length,
    video: callable.filter((row) => row.item.modality === "video").length,
    text: callable.filter((row) => row.item.modality === "text").length
  },
  unavailableCount: unavailable.length,
  sidcloudUnavailableCount: 19,
  pricingPendingUnavailableCount: 5,
  catalogSyncPreservesCallableState: true
}, null, 2));
