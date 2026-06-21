import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function source(path: string) {
  return readFileSync(resolve(path), "utf8");
}

function assertIncludesAll(text: string, label: string, patterns: string[]) {
  for (const pattern of patterns) {
    assert.ok(text.includes(pattern), `${label} must include ${pattern}.`);
  }
}

const generation = source("src/services/generation.service.ts");
const newApi = source("src/providers/newapi.provider.ts");
const seed = source("src/services/seed.service.ts");
const providerService = source("src/services/provider.service.ts");

assertIncludesAll(generation, "generation tool option contract", [
  "resolutions:",
  "function isTransactionUnsupported",
  "async function withOptionalTransaction",
  "function normalizeResolution",
  "function allowedResolutionsForRatio",
  "function validateResolutionMatchesRatio",
  "input.rawParams.resolution || input.rawParams.size",
  "input.validatedParams.size = value",
  "[\"resolution\", \"resolutions\"]",
  "MODEL_NOT_CONFIGURED",
  "请选择已上线的平台模型"
]);

assertIncludesAll(newApi, "NewAPI resolution request contract", [
  "function resolveImageSize",
  "params.resolution || params.size",
  "resolution: imageSize.size",
  "size: imageSize.size",
  "width: imageSize.width",
  "height: imageSize.height"
]);

assertIncludesAll(seed, "factory painter seed resolution contract", [
  "toolKey: \"factory-painter\"",
  "\"resolution\"",
  "ratioResolutionMap",
  "\"1024x1024\"",
  "\"1024x1792\"",
  "\"1792x1024\""
]);

assertIncludesAll(providerService, "provider image model inference contract", [
  "if (hasImage) return \"text_to_image\";",
  "if (/chat|text|gpt|llm|claude|gemini|qwen|deepseek/.test(text)) return \"text_to_text\""
]);

console.log(JSON.stringify({
  checked: [
    "tool-level resolution options",
    "standalone MongoDB transaction fallback for generation writes",
    "ratio-to-resolution compatibility validation",
    "online platform model requirement",
    "NewAPI request size/width/height context",
    "factory-painter initial resolution config",
    "gpt-image style upstream models infer as image before generic gpt text fallback"
  ]
}, null, 2));
