import assert from "node:assert/strict";
import { ossPublicUrl, validateUploadedAssetRecord } from "../src/providers/storage.provider.js";

function expectApiError(code: string, run: () => unknown) {
  try {
    run();
  } catch (error) {
    assert.equal((error as { code?: string }).code, code);
    return;
  }
  throw new Error(`Expected ${code}`);
}

const userId = "user-asset-security";
const ossKey = `uploads/${userId}/2026/06/sample.png`;
const publicUrl = ossPublicUrl(ossKey);

const normalized = validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 1024,
  url: publicUrl,
  ossKey
});

assert.equal(normalized.ossKey, ossKey);
assert.equal(normalized.url, publicUrl);

expectApiError("UPLOAD_OSS_KEY_INVALID", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 1024,
  url: publicUrl,
  ossKey: `uploads/${userId}/../other/sample.png`
}));

expectApiError("UPLOAD_OSS_KEY_FORBIDDEN", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 1024,
  url: ossPublicUrl("uploads/other-user/2026/06/sample.png"),
  ossKey: "uploads/other-user/2026/06/sample.png"
}));

expectApiError("UPLOAD_URL_INVALID", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 1024,
  url: publicUrl.replace(/^https:/, "http:"),
  ossKey
}));

expectApiError("UPLOAD_URL_OSS_KEY_MISMATCH", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 1024,
  url: ossPublicUrl(`uploads/${userId}/2026/06/other.png`),
  ossKey
}));

expectApiError("UPLOAD_FILE_TOO_LARGE", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "image/png",
  size: 21 * 1024 * 1024,
  url: publicUrl,
  ossKey
}));

expectApiError("UPLOAD_MIME_INVALID", () => validateUploadedAssetRecord({
  userId,
  contentType: "image",
  filename: "sample.png",
  mimeType: "video/mp4",
  size: 1024,
  url: publicUrl,
  ossKey
}));

console.log(JSON.stringify({
  checked: [
    "valid upload policy record",
    "invalid oss key",
    "cross-user oss key",
    "non-https url",
    "url and oss key mismatch",
    "oversized file",
    "invalid mime type"
  ]
}, null, 2));
