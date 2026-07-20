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
for (const item of providerModelCatalog) {
  const channel = providerChannelForModel(item.upstreamModelName);
  assert.ok(channel, `channel missing for ${item.upstreamModelName}`);
  channelCounts[channel.prefix] += 1;
  typeCounts[channel.type] += 1;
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

const seedance = providerModelCatalog.filter((item) => item.familyKey === "seedance-2-0");
assert.equal(seedance.length, 8);
assert.ok(seedance.some((item) => item.upstreamModelName === "sidcloud.seedance-2.0-fast"));
assert.ok(seedance.some((item) => item.upstreamModelName === "sidcloud.seedance-2.0-mini"));

console.log(JSON.stringify({
  modelCount: providerModelCatalog.length,
  familyCount: providerModelFamilyCatalog().length,
  channelCounts,
  typeCounts,
  seedanceCount: seedance.length
}, null, 2));
