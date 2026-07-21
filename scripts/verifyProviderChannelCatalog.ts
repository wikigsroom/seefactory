import assert from "node:assert/strict";
import {
  providerChannelDefinitions,
  providerChannelForModel,
  providerModelCatalog,
  providerModelFamilyCatalog,
  providerModelKey
} from "../src/config/providerChannelCatalog.js";

assert.equal(providerModelCatalog.length, 49);
assert.equal(new Set(providerModelCatalog.map((item) => item.upstreamModelName)).size, 49);
assert.equal(new Set(providerModelCatalog.map((item) => providerModelKey(item.upstreamModelName))).size, 49);
assert.equal(providerModelFamilyCatalog().length, 21);

const channelCounts: Record<string, number> = Object.fromEntries(
  providerChannelDefinitions.map((channel) => [channel.prefix, 0])
);
const typeCounts = { discount: 0, stable: 0 };
const endpointTypeCounts: Record<string, number> = {};
const endpointConfidenceCounts: Record<string, number> = {};
for (const item of providerModelCatalog) {
  const channel = providerChannelForModel(item.upstreamModelName);
  assert.ok(channel, `channel missing for ${item.upstreamModelName}`);
  channelCounts[channel.prefix] += 1;
  typeCounts[channel.type] += 1;
  endpointTypeCounts[item.endpointPolicy.endpointType] = (endpointTypeCounts[item.endpointPolicy.endpointType] || 0) + 1;
  endpointConfidenceCounts[item.endpointPolicy.confidence] = (endpointConfidenceCounts[item.endpointPolicy.confidence] || 0) + 1;
}

assert.deepEqual(channelCounts, {
  camel: 12,
  sidcloud: 19,
  sub2api: 2,
  tuzi: 7,
  weai: 6,
  xiaoji: 3
});
assert.deepEqual(typeCounts, { discount: 21, stable: 28 });
assert.deepEqual(endpointTypeCounts, { openai: 39, "image-generation": 10 });
assert.deepEqual(endpointConfidenceCounts, { declared: 21, contract: 26, observed: 2 });

const seedance = providerModelCatalog.filter((item) => item.familyKey === "seedance-2-0");
assert.equal(seedance.length, 8);
assert.ok(seedance.some((item) => item.upstreamModelName === "sidcloud.seedance-2.0-fast"));
assert.ok(seedance.some((item) => item.upstreamModelName === "sidcloud.seedance-2.0-mini"));

console.log(JSON.stringify({
  modelCount: providerModelCatalog.length,
  familyCount: providerModelFamilyCatalog().length,
  channelCounts,
  typeCounts,
  endpointTypeCounts,
  endpointConfidenceCounts,
  seedanceCount: seedance.length
}, null, 2));
