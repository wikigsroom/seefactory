import assert from "node:assert/strict";
import {
  providerChannelForModel,
  providerModelCatalog,
  providerModelKey
} from "../src/config/providerChannelCatalog.js";
import {
  providerGenerationToolCatalog,
  providerReferenceAssetSlots,
  providerReferenceUploadOptions
} from "../src/config/providerGenerationToolCatalog.js";
import { initialTools } from "../src/services/seed.service.js";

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
assert.deepEqual(
  initialTools.filter((tool) => tool.homeRecommended || tool.homeTabs.includes("recommended")),
  [],
  "base seed tools must not re-enter the Provider-only home recommendations"
);
assert.equal(generationModels.length, 43);
assert.equal(textModels.length, 6);
assert.equal(assignedModelKeys.length, 43);
assert.equal(new Set(assignedModelKeys).size, 43, "each generation model must be assigned exactly once");
assert.deepEqual(
  [...assignedModelKeys].sort(),
  generationModels.map((item) => providerModelKey(item.upstreamModelName)).sort()
);

const generationModes = definitions.flatMap((definition) => definition.modes);
const modesByType = (modeKey: string) => generationModes.filter((mode) => mode.modeKey === modeKey);
assert.equal(modesByType("text_image_to_image").length, 9);
assert.equal(modesByType("text_image_to_video").length, 7);
assert.equal(modesByType("image_to_video").length, 1);
assert.equal(modesByType("text_to_video").length, 2);
for (const mode of modesByType("text_image_to_image")) {
  assert.deepEqual(mode.referenceImages, { minCount: 0, maxCount: 6, required: false });
  assert.deepEqual(providerReferenceUploadOptions(mode), {
    uploadMin: 0,
    uploadMax: 6,
    acceptAssetTypes: ["image"],
    referenceAcceptAssetTypes: ["image"],
    referenceUploadMin: 0,
    referenceUploadMax: 6,
    allowReferenceUpload: true
  });
  assert.deepEqual(providerReferenceAssetSlots(mode), [{
    slotKey: "reference_images",
    label: "参考图片",
    type: "image",
    acceptTypes: ["image"],
    minCount: 0,
    maxCount: 6,
    multiple: true,
    required: false
  }]);
}
for (const mode of modesByType("text_image_to_video")) {
  assert.deepEqual(mode.referenceImages, { minCount: 0, maxCount: 1, required: false });
  assert.equal(providerReferenceAssetSlots(mode)[0]?.maxCount, 1);
}
for (const mode of modesByType("image_to_video")) {
  assert.deepEqual(mode.referenceImages, { minCount: 1, maxCount: 1, required: true });
  assert.equal(providerReferenceAssetSlots(mode)[0]?.required, true);
}
for (const mode of modesByType("text_to_video")) {
  assert.deepEqual(mode.referenceImages, { minCount: 0, maxCount: 0, required: false });
  assert.deepEqual(providerReferenceAssetSlots(mode), []);
  assert.equal(providerReferenceUploadOptions(mode).allowReferenceUpload, false);
}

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
  multiReferenceImageModeCount: modesByType("text_image_to_image").length,
  sidcloudOnlyTools
}, null, 2));
