import assert from "node:assert/strict";
import {
  providerChannelForModel,
  providerModelCatalog,
  providerModelKey
} from "../src/config/providerChannelCatalog.js";
import { providerGenerationToolCatalog } from "../src/config/providerGenerationToolCatalog.js";

const definitions = providerGenerationToolCatalog();
const imageTools = definitions.filter((definition) => definition.category === "image");
const videoTools = definitions.filter((definition) => definition.category === "video");
const recommendedTools = definitions.filter((definition) => definition.homeRecommended);
const generationModels = providerModelCatalog.filter((item) => item.modality === "image" || item.modality === "video");
const textModels = providerModelCatalog.filter((item) => item.modality === "text");
const assignedModelKeys = definitions.flatMap((definition) => definition.modelKeys);

assert.equal(definitions.length, 18);
assert.equal(imageTools.length, 9);
assert.equal(videoTools.length, 9);
assert.equal(recommendedTools.length, 6);
assert.deepEqual(
  recommendedTools.map((definition) => definition.toolKey),
  [
    "provider-gpt-image-2-image",
    "provider-nano-banana-image",
    "provider-grok-imagine-image-pro-image",
    "provider-seedance-2-0-video",
    "provider-sora-2-video",
    "provider-kling-video-video"
  ]
);
assert.equal(generationModels.length, 43);
assert.equal(textModels.length, 6);
assert.equal(assignedModelKeys.length, 43);
assert.equal(new Set(assignedModelKeys).size, 43, "each generation model must be assigned exactly once");
assert.deepEqual(
  [...assignedModelKeys].sort(),
  generationModels.map((item) => providerModelKey(item.upstreamModelName)).sort()
);

for (const definition of definitions) {
  const defaultItem = definition.modelItems.find(
    (item) => providerModelKey(item.upstreamModelName) === definition.defaultModelKey
  );
  assert.ok(defaultItem, `default model missing in ${definition.toolKey}`);
  if (!defaultItem) continue;
  const hasNonSidcloud = definition.modelItems.some(
    (item) => providerChannelForModel(item.upstreamModelName)?.prefix !== "sidcloud"
  );
  if (hasNonSidcloud) {
    assert.notEqual(
      providerChannelForModel(defaultItem.upstreamModelName)?.prefix,
      "sidcloud",
      `${definition.toolKey} must not default to the disabled sidcloud channel`
    );
  }
}

const sidcloudOnlyTools = definitions
  .filter((definition) => definition.modelItems.every(
    (item) => providerChannelForModel(item.upstreamModelName)?.prefix === "sidcloud"
  ))
  .map((definition) => definition.toolKey)
  .sort();
assert.deepEqual(sidcloudOnlyTools, [
  "provider-doubao-image-image",
  "provider-doubao-video-video",
  "provider-jimeng-image-image",
  "provider-qwen-image-image",
  "provider-veo-3-1-video"
]);

const happyHorse = definitions.find((definition) => definition.toolKey === "provider-happyhorse-video");
assert.equal(happyHorse?.modes.length, 2);
assert.equal(happyHorse?.defaultModelKey, providerModelKey("camel.happyhorse-1.1-i2v"));

console.log(JSON.stringify({
  toolCount: definitions.length,
  imageToolCount: imageTools.length,
  videoToolCount: videoTools.length,
  recommendedToolCount: recommendedTools.length,
  generationModelCount: generationModels.length,
  retainedTextModelCount: textModels.length,
  sidcloudOnlyTools
}, null, 2));
