import assert from "node:assert/strict";
import {
  inspectNewApiMediaResponse,
  runNewApiGenerationWithProvider,
  testNewApiProviderConfig
} from "../src/providers/newapi.provider.js";

function provider(config: Record<string, unknown>) {
  return {
    key: "newapi-media-adapter-test",
    name: "NewAPI media adapter test",
    configEncrypted: {
      apiKey: "offline-test-key",
      baseUrl: "https://provider.invalid/v1",
      ...config
    }
  };
}

async function preview(config: Record<string, unknown>, options: Record<string, unknown> = {}) {
  const result = await testNewApiProviderConfig(provider(config), {
    dryRun: true,
    prompt: "Create the requested media",
    ...options
  });
  assert.equal(result.ok, true);
  return result;
}

const nano = await preview({
  endpointType: "openai",
  endpointTypes: ["openai"],
  protocolRoute: "openai_chat_media",
  mediaChatAdapter: true,
  endpoint: "/v1/images/generations",
  modality: "image",
  model: "tuzi.nano-banana-2"
}, {
  params: { ratio: "16:9", resolution: "2048x1152" }
});
assert.equal(nano.endpoint, "/v1/chat/completions");
assert.deepEqual(nano.requestPreview, {
  model: "tuzi.nano-banana-2",
  messages: [{ role: "user", content: "Create the requested media" }],
  stream: false,
  extra_body: {
    google: {
      image_config: { aspect_ratio: "16:9", image_size: "2K" }
    }
  }
});

const multiReference = await testNewApiProviderConfig(provider({
  endpointType: "openai",
  modality: "image",
  model: "tuzi.nano-banana-2"
}), {
  dryRun: true,
  prompt: "Fuse both references",
  params: { ratio: "1:1" },
  toolKey: "multi-reference-test",
  inputAssets: [{ url: "https://assets.example.com/reference-a.png", type: "image" }],
  inputAssetSlots: {
    references: [
      { url: "https://assets.example.com/reference-a.png", type: "image" },
      { url: "https://assets.example.com/reference-b.jpg", type: "image" }
    ]
  }
});
assert.equal(multiReference.ok, true);
assert.deepEqual((multiReference.requestPreview as any).messages[0].content, [
  { type: "text", text: "Fuse both references" },
  { type: "image_url", image_url: { url: "https://assets.example.com/reference-a.png" } },
  { type: "image_url", image_url: { url: "https://assets.example.com/reference-b.jpg" } }
]);
const openAiVideo = await preview({
  endpointType: "openai",
  modality: "video",
  generationMode: "sync_result",
  model: "tuzi.video-chat-model"
});
assert.equal(openAiVideo.endpoint, "/v1/chat/completions");
assert.deepEqual(openAiVideo.requestPreview, {
  model: "tuzi.video-chat-model",
  messages: [{ role: "user", content: "Create the requested media" }],
  stream: false
});

const legacyImage = await preview({
  endpointType: "image-generation",
  modality: "image",
  endpoint: "/v1/images/generations",
  model: "tuzi.gpt-image-2"
});
assert.equal(legacyImage.endpoint, "/v1/images/generations");
assert.equal((legacyImage.requestPreview as any).prompt, "Create the requested media");
assert.equal(Array.isArray((legacyImage.requestPreview as any).messages), false);

const legacyVideo = await preview({
  endpointType: "openai-video",
  modality: "video",
  generationMode: "async_polling",
  createEndpoint: "/v1/video/generations",
  model: "tuzi.seedance-2.0"
});
assert.equal(legacyVideo.endpoint, "/v1/video/generations");
assert.equal((legacyVideo.requestPreview as any).prompt, "Create the requested media");

const gemini = await preview({
  endpointType: "gemini",
  protocolRoute: "gemini",
  modality: "image",
  endpoint: "/v1beta/models/{{model}}:generateContent",
  model: "tuzi.gemini-image"
});
assert.equal(gemini.endpoint, "/v1beta/models/tuzi.gemini-image:generateContent");
assert.equal((gemini.requestPreview as any).contents[0].parts[0].text, "Create the requested media");
assert.deepEqual((gemini.requestPreview as any).generationConfig.responseModalities, ["TEXT", "IMAGE"]);

const markdownHttp = inspectNewApiMediaResponse({
  choices: [{ message: { content: "Done: ![result](https://cdn.example.com/generated/image.png?token=abc)" } }]
});
assert.equal(markdownHttp.resultUrl, "https://cdn.example.com/generated/image.png?token=abc");

const imageDataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB";
const markdownData = inspectNewApiMediaResponse({
  choices: [{ message: { content: `Generated image:\n![image](${imageDataUrl})` } }]
});
assert.equal(markdownData.base64, imageDataUrl);

const videoDataUrl = "data:video/mp4;base64,AAAAHGZ0eXBpc29tAAACAGlzb20";
const nakedVideoData = inspectNewApiMediaResponse({
  choices: [{ message: { content: videoDataUrl } }]
});
assert.equal(nakedVideoData.base64, videoDataUrl);

const structuredImage = inspectNewApiMediaResponse({
  choices: [{ message: { content: [{ type: "image_url", image_url: { url: "https://cdn.example.com/a.webp" } }] } }]
});
assert.equal(structuredImage.resultUrl, "https://cdn.example.com/a.webp");

const structuredVideo = inspectNewApiMediaResponse({
  choices: [{ message: { videos: [{ video_url: "https://cdn.example.com/a.mp4" }] } }]
});
assert.equal(structuredVideo.resultUrl, "https://cdn.example.com/a.mp4");

const structuredVideoBase64 = inspectNewApiMediaResponse({
  candidates: [{ content: { parts: [{ inlineData: { mimeType: "video/mp4", data: "AAAAHGZ0eXA" } }] } }]
});
assert.equal(structuredVideoBase64.base64, "data:video/mp4;base64,AAAAHGZ0eXA");

const asyncChat = inspectNewApiMediaResponse({
  choices: [{
    message: {
      content: "```json\n{\"task_id\":\"job-123\",\"status\":\"processing\",\"poll_url\":\"/v1/jobs/job-123\"}\n```"
    }
  }]
});
assert.equal(asyncChat.taskId, "job-123");
assert.equal(asyncChat.status, "processing");
assert.equal(asyncChat.pollingEndpoint, "/v1/jobs/job-123");

const originalFetch = globalThis.fetch;
let requestedUrl = "";
let requestedBody: any;
globalThis.fetch = async (input, init) => {
  requestedUrl = String(input);
  requestedBody = JSON.parse(String(init?.body || "{}"));
  return new Response(JSON.stringify({
    choices: [{
      message: {
        content: "```json\n{\"task_id\":\"job-live-shape\",\"status\":\"processing\",\"poll_url\":\"/v1/jobs/job-live-shape\"}\n```"
      }
    }]
  }), { status: 200, headers: { "content-type": "application/json" } });
};
try {
  const asyncDispatch = await runNewApiGenerationWithProvider({
    taskId: "offline-dispatch",
    toolKey: "offline-video-chat",
    prompt: "Animate both references",
    params: { ratio: "16:9", model: "tuzi.video-chat-model" },
    inputAssets: [{ url: "https://assets.example.com/reference-a.png", type: "image" }],
    inputAssetSlots: {
      additional_references: [{ url: "https://assets.example.com/reference-b.jpg", type: "image" }]
    },
    resultCount: 1
  }, provider({
    endpointType: "openai",
    endpointTypes: ["openai"],
    protocolRoute: "openai_chat_media",
    mediaChatAdapter: true,
    modality: "video",
    generationMode: "sync_result"
  }));
  assert.equal(requestedUrl, "https://provider.invalid/v1/chat/completions");
  assert.equal(requestedBody.messages[0].content.length, 3);
  assert.equal(asyncDispatch.pending, true);
  assert.equal(asyncDispatch.providerMode, "async");
  assert.equal(asyncDispatch.upstreamJobId, "job-live-shape");
  assert.equal(asyncDispatch.pollingUrl, "https://provider.invalid/v1/jobs/job-live-shape");

  await runNewApiGenerationWithProvider({
    taskId: "offline-gemini-dispatch",
    toolKey: "offline-gemini-image",
    prompt: "Generate an image",
    params: { ratio: "1:1", model: "tuzi.gemini-image" },
    resultCount: 1
  }, provider({
    endpointType: "gemini",
    protocolRoute: "gemini",
    modality: "image",
    endpoint: "/v1beta/models/{{model}}:generateContent"
  }));
  assert.equal(requestedUrl, "https://provider.invalid/v1beta/models/tuzi.gemini-image:generateContent");
} finally {
  globalThis.fetch = originalFetch;
}

globalThis.fetch = async () => new Response(JSON.stringify({ message: "Upstream request failed" }), {
  status: 502,
  headers: {
    "content-type": "application/json",
    "x-request-id": "offline-upstream-502"
  }
});
try {
  const upstreamFailure = await runNewApiGenerationWithProvider({
    taskId: "offline-upstream-failure",
    toolKey: "offline-native-image",
    prompt: "Do not execute a real request",
    params: { model: "sub2api.gpt-image-2" },
    resultCount: 1
  }, provider({
    endpointType: "image-generation",
    modality: "image",
    endpoint: "/v1/images/generations",
    model: "sub2api.gpt-image-2"
  }));
  assert.equal(upstreamFailure.ok, false);
  assert.equal(upstreamFailure.requestId, "offline-upstream-502");
  assert.equal(upstreamFailure.upstreamHttpStatus, 502);
  assert.equal(upstreamFailure.error, "NewAPI HTTP 502: Upstream request failed");
  assert.deepEqual(upstreamFailure.responsePayload, { message: "Upstream request failed" });
} finally {
  globalThis.fetch = originalFetch;
}

console.log(JSON.stringify({
  ok: true,
  routes: {
    openaiImage: nano.endpoint,
    openaiVideo: openAiVideo.endpoint,
    imageGeneration: legacyImage.endpoint,
    openaiVideoGeneration: legacyVideo.endpoint,
    gemini: gemini.endpoint
  },
  responseFormats: [
    "markdown-http",
    "markdown-data-url",
    "naked-data-url",
    "structured-image",
    "structured-video",
    "structured-video-base64",
    "async-chat-json",
    "dynamic-chat-async-dispatch",
    "structured-upstream-http-error"
  ],
  liveGenerationRequests: 0
}, null, 2));
