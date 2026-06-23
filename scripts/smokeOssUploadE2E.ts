import { Types } from "mongoose";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import {
  AssetModel,
  AuthIdentityModel,
  AuthSessionModel,
  UserModel
} from "../src/models/index.js";
import { loginByProvider } from "../src/services/auth.service.js";
import {
  createUploadPolicy,
  getOssRuntimeStatus,
  resolveDownloadUrl,
  validateUploadedAssetRecord
} from "../src/providers/storage.provider.js";

const liveMode = process.env.OSS_E2E_LIVE === "1";
const keepRecords = process.env.OSS_E2E_KEEP_RECORDS === "1";
const expectedHost = String(process.env.OSS_E2E_EXPECT_PUBLIC_HOST || "sf-oss.sidcloud.cn").trim();
const smokeId = `oss-e2e-${Date.now()}`;
const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);

async function fetchSmall(url: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { range: "bytes=0-2047" },
      signal: controller.signal
    });
    return {
      ok: response.ok || response.status === 206,
      status: response.status,
      contentType: response.headers.get("content-type") || "",
      length: Number(response.headers.get("content-length") || 0)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function cleanup(userId?: Types.ObjectId, assetId?: Types.ObjectId) {
  if (keepRecords || !userId) return;
  const now = new Date();
  if (assetId) await AssetModel.updateOne({ _id: assetId }, { deletedAt: now });
  await AuthSessionModel.updateMany({ userId }, { revokedAt: now, deletedAt: now });
  await AuthIdentityModel.updateMany({ userId, provider: "oss-e2e" }, { deletedAt: now });
  await UserModel.updateOne({ _id: userId }, { status: "deleted", deletedAt: now });
}

async function postToOss(uploadUrl: string, fields: Record<string, string>) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) {
    form.append(key, String(value));
  }
  form.append("file", new Blob([onePixelPng], { type: "image/png" }), "seefactory-oss-smoke.png");
  const response = await fetch(uploadUrl, {
    method: "POST",
    body: form
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new Error(`OSS signed-post failed: ${response.status} ${detail.slice(0, 500)}`);
  }
  return {
    status: response.status,
    etag: response.headers.get("etag")
  };
}

async function main() {
  await connectMongo();
  const login = await loginByProvider({
    provider: "oss-e2e",
    providerUserId: smokeId,
    appId: "backend-smoke",
    nickname: "OSS E2E Smoke"
  });
  const user = login.user as any;
  let assetId: Types.ObjectId | undefined;

  try {
    const status = getOssRuntimeStatus();
    const policy = createUploadPolicy({
      userId: user._id.toString(),
      contentType: "image",
      filename: "seefactory-oss-smoke.png",
      mimeType: "image/png",
      size: onePixelPng.byteLength
    });
    const publicUrl = new URL(policy.publicUrl);
    if (expectedHost && publicUrl.host !== expectedHost) {
      throw new Error(`OSS public host mismatch: expected ${expectedHost}, actual ${publicUrl.host}.`);
    }

    if (!liveMode) {
      console.log(JSON.stringify({
        mode: "dry-run",
        liveHint: "Set OSS_E2E_LIVE=1 to upload a real 1x1 PNG through signed POST.",
        checked: [
          "OSS runtime status readable",
          "upload policy can be generated",
          "public URL host matches expected OSS domain",
          "asset creation and network upload are intentionally skipped in dry-run"
        ],
        ossStatus: {
          provider: status.provider,
          status: status.status,
          configured: status.configured,
          publicBaseUrlOrigin: status.publicBaseUrlOrigin,
          uploadEndpointOrigin: status.uploadEndpointOrigin
        },
        policy: {
          uploadMode: policy.uploadMode,
          uploadUrl: policy.uploadUrl,
          publicUrl: policy.publicUrl,
          maxSize: policy.maxSize,
          configured: policy.configured
        }
      }, null, 2));
      return;
    }

    if (!policy.configured) {
      throw new Error("OSS credentials are not configured; live upload smoke cannot run.");
    }

    const postResult = await postToOss(policy.uploadUrl, policy.fields);
    const assetInput = validateUploadedAssetRecord({
      userId: user._id.toString(),
      contentType: "image",
      filename: policy.ossKey,
      mimeType: "image/png",
      size: onePixelPng.byteLength,
      url: policy.publicUrl,
      ossKey: policy.ossKey
    });
    const asset = await AssetModel.create({
      userId: user._id,
      type: "image",
      url: assetInput.url,
      ossKey: assetInput.ossKey,
      mimeType: "image/png",
      size: onePixelPng.byteLength
    });
    assetId = asset._id;
    const publicFetch = await fetchSmall(asset.url);
    const download = resolveDownloadUrl({ url: asset.url, ossKey: asset.ossKey });
    if (!download.url) {
      throw new Error("OSS signed download URL is empty.");
    }
    const downloadFetch = await fetchSmall(download.url);
    if (!publicFetch.ok) {
      throw new Error(`OSS public object is not reachable: ${publicFetch.status}.`);
    }
    if (!downloadFetch.ok) {
      throw new Error(`OSS signed download URL is not reachable: ${downloadFetch.status}.`);
    }
    console.log(JSON.stringify({
      mode: "live",
      cleanupMode: keepRecords ? "keep" : "cleanup",
      checked: [
        "signed upload policy generated",
        "1x1 PNG uploaded through OSS signed POST",
        "Asset record created with validated OSS key and URL",
        "public OSS URL is reachable",
        "signed download URL is reachable"
      ],
      assetId: asset._id.toString(),
      ossKey: asset.ossKey,
      publicUrl: asset.url,
      uploadStatus: postResult.status,
      uploadEtag: postResult.etag,
      publicFetch,
      download: {
        signed: download.signed,
        source: download.source,
        expiresAt: download.expiresAt
      },
      downloadFetch
    }, null, 2));
  } finally {
    await cleanup(user._id, assetId);
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo().catch(() => undefined));
