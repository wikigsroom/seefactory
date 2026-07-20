import assert from "node:assert/strict";
import {
  filterProviderModelsByChannelPrefix,
  normalizeModelChannelPrefixes
} from "../src/utils/providerModelChannels.js";

const prefixes = normalizeModelChannelPrefixes([
  " camel ",
  "sidcloud",
  "sub2api",
  "tuzi",
  "weai",
  "xiaoji",
  "camel",
  "invalid.prefix",
  ""
]);

assert.deepEqual(prefixes, ["camel", "sidcloud", "sub2api", "tuzi", "weai", "xiaoji"]);

const models = [
  { id: "camel.gpt-5.5" },
  { id: "sidcloud.seedance-2.0" },
  { id: "sub2api.claude-sonnet" },
  { id: "tuzi.gpt-image-1" },
  { id: "weai.veo-3" },
  { id: "xiaoji.sora-2" },
  { id: "gpt-5.5" },
  { id: "seedance-2.0" },
  { id: "unknown.model" },
  { id: "camel" }
];

assert.deepEqual(
  filterProviderModelsByChannelPrefix(models, prefixes).map((model) => model.id),
  [
    "camel.gpt-5.5",
    "sidcloud.seedance-2.0",
    "sub2api.claude-sonnet",
    "tuzi.gpt-image-1",
    "weai.veo-3",
    "xiaoji.sora-2"
  ]
);
assert.equal(filterProviderModelsByChannelPrefix(models, []).length, models.length);

console.log(JSON.stringify({ checkedPrefixes: prefixes, retained: 6, rejected: 4 }, null, 2));
