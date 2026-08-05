import { randomBytes } from "node:crypto";
import { rm } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { AssetModel, AuthSessionModel, UserModel } from "../src/models/index.js";
import { env } from "../src/config/env.js";
import { signAccessToken } from "../src/utils/tokens.js";

const fixture = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=",
  "base64"
);
const baseUrl = String(process.env.UPLOAD_E2E_BASE_URL || env.PUBLIC_API_BASE_URL).replace(/\/+$/, "");
const expectedHost = String(process.env.UPLOAD_E2E_EXPECT_HOST || "seefactory-api.sidcloud.cn").trim();

type JsonEnvelope<T> = {
  success: boolean;
  code: number;
  message: string;
  data: T;
};

async function readEnvelope<T>(response: Response, action: string) {
  const body = await response.text();
  let envelope: JsonEnvelope<T>;
  try {
    envelope = JSON.parse(body) as JsonEnvelope<T>;
  } catch {
    throw new Error(`${action} returned non-JSON response: ${response.status} ${body.slice(0, 300)}`);
  }
  if (!response.ok || !envelope.success) {
    throw new Error(`${action} failed: ${response.status} ${envelope.message || body.slice(0, 300)}`);
  }
  return envelope.data;
}

async function removeStoredFixture(ossKey?: string) {
  if (!ossKey) return;
  const root = resolve(env.LOCAL_STORAGE_ROOT || resolve(process.cwd(), "runtime", "storage"));
  const target = resolve(root, ossKey.replaceAll("/", sep));
  if (!target.startsWith(`${root}${sep}`)) {
    throw new Error(`Refusing to clean upload outside local storage root: ${target}`);
  }
  await rm(target, { force: true });
}

async function main() {
  await connectMongo();
  const user = await UserModel.create({
    role: "user",
    nickname: `Upload recovery smoke ${Date.now()}`,
    status: "active"
  });
  const session = await AuthSessionModel.create({
    userId: user._id,
    role: "user",
    refreshTokenId: randomBytes(24).toString("hex"),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    lastUsedAt: new Date()
  });
  const accessToken = signAccessToken({
    sub: user._id.toString(),
    role: "user",
    sid: session._id.toString()
  });

  let assetId: string | undefined;
  let ossKey: string | undefined;
  try {
    const policyResponse = await fetch(`${baseUrl}/assets/upload-token`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        "x-client-runtime": "wechat-miniapp"
      },
      body: JSON.stringify({
        type: "image",
        filename: "seefactory-upload-recovery.png",
        mimeType: "image/png",
        size: fixture.byteLength
      })
    });
    const policy = await readEnvelope<{
      provider: string;
      configured: boolean;
      uploadMode: string;
      httpMethod: string;
      uploadUrl: string;
      publicUrl: string;
      ossKey: string;
      mimeType: string;
      fields?: Record<string, string>;
      headers?: Record<string, string>;
    }>(policyResponse, "request upload policy");
    ossKey = policy.ossKey;

    const uploadHost = new URL(policy.uploadUrl).host;
    const publicHost = new URL(policy.publicUrl).host;
    if (policy.provider !== "local" || !policy.configured || policy.uploadMode !== "signed-post") {
      throw new Error(`Unexpected recovery upload policy: ${JSON.stringify({
        provider: policy.provider,
        configured: policy.configured,
        uploadMode: policy.uploadMode
      })}`);
    }
    if (policy.httpMethod !== "POST" || uploadHost !== expectedHost || publicHost !== expectedHost) {
      throw new Error(`Recovery upload contract mismatch: ${JSON.stringify({
        expectedHost,
        httpMethod: policy.httpMethod,
        uploadHost,
        publicHost
      })}`);
    }

    const form = new FormData();
    for (const [key, value] of Object.entries(policy.fields || {})) {
      form.append(key, value);
    }
    form.append("file", new Blob([fixture], { type: policy.mimeType }), "seefactory-upload-recovery.png");
    const uploadResponse = await fetch(policy.uploadUrl, {
      method: "POST",
      body: form
    });
    await readEnvelope(uploadResponse, "upload fixture");

    const assetResponse = await fetch(`${baseUrl}/assets`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${accessToken}`,
        "content-type": "application/json",
        "x-client-runtime": "wechat-miniapp"
      },
      body: JSON.stringify({
        type: "image",
        url: policy.publicUrl,
        ossKey: policy.ossKey,
        mimeType: policy.mimeType,
        size: fixture.byteLength,
        width: 1,
        height: 1
      })
    });
    const asset = await readEnvelope<{ id: string; url: string }>(assetResponse, "create asset record");
    assetId = asset.id;

    const downloadResponse = await fetch(asset.url);
    const downloaded = Buffer.from(await downloadResponse.arrayBuffer());
    if (!downloadResponse.ok || !downloaded.equals(fixture)) {
      throw new Error(`Uploaded fixture download mismatch: ${downloadResponse.status}.`);
    }

    console.log(JSON.stringify({
      status: "ok",
      provider: policy.provider,
      uploadHost,
      publicHost,
      uploadStatus: uploadResponse.status,
      assetStatus: assetResponse.status,
      downloadStatus: downloadResponse.status,
      bytes: downloaded.byteLength,
      cleanup: "physical file and temporary database records",
      tokenTransport: "signed multipart field (legacy miniapp compatible)",
      generationSubmitted: false
    }, null, 2));
  } finally {
    await removeStoredFixture(ossKey).catch(() => undefined);
    if (assetId) await AssetModel.deleteOne({ _id: assetId });
    await AuthSessionModel.deleteMany({ userId: user._id });
    await UserModel.deleteOne({ _id: user._id });
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo().catch(() => undefined));
