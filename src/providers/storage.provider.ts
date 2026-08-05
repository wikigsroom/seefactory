import crypto from "node:crypto";
import { mkdir, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { nanoid } from "nanoid";
import { env, isProduction } from "../config/env.js";
import { ApiError } from "../utils/apiError.js";

export type UploadPolicyInput = {
  userId: string;
  contentType: "image" | "video" | "audio" | "file";
  filename?: string;
  mimeType?: string;
  size?: number;
  objectPrefix?: string;
  clientRuntime?: string;
  uploadMode?: "signed-post" | "signed-put";
};

export type PutObjectResult = {
  provider: "aliyun-oss" | "local";
  configured: boolean;
  ossKey: string;
  publicUrl: string;
  etag?: string | null;
};

export type UploadedAssetRecordInput = UploadPolicyInput & {
  url: string;
  ossKey?: string;
};

export type ResolveDownloadUrlInput = {
  url?: string;
  ossKey?: string | null;
  expiresIn?: number;
};

const uploadLimits: Record<UploadPolicyInput["contentType"], {
  maxSize: number;
  extensions: string[];
  mimePrefixes: string[];
}> = {
  image: {
    maxSize: 20 * 1024 * 1024,
    extensions: ["jpg", "jpeg", "png", "webp", "gif"],
    mimePrefixes: ["image/"]
  },
  video: {
    maxSize: 500 * 1024 * 1024,
    extensions: ["mp4", "mov", "webm", "m4v"],
    mimePrefixes: ["video/"]
  },
  audio: {
    maxSize: 100 * 1024 * 1024,
    extensions: ["mp3", "wav", "m4a", "aac"],
    mimePrefixes: ["audio/"]
  },
  file: {
    maxSize: 20 * 1024 * 1024,
    extensions: ["jpg", "jpeg", "png", "webp", "gif", "mp4", "mov", "webm", "m4v", "mp3", "wav", "m4a", "aac"],
    mimePrefixes: ["image/", "video/", "audio/", "application/octet-stream"]
  }
};

const miniappClientRuntimes = new Set([
  "wechat-miniapp",
  "alipay-miniapp",
  "douyin-miniapp",
  "qq-miniapp"
]);

const mimeTypeByExtension: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  m4v: "video/x-m4v",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  m4a: "audio/mp4",
  aac: "audio/aac",
  bin: "application/octet-stream"
};

function isOssConfigured() {
  return Boolean(env.ALIYUN_OSS_BUCKET && env.ALIYUN_OSS_ACCESS_KEY_ID && env.ALIYUN_OSS_ACCESS_KEY_SECRET);
}

function isLocalStorageActive() {
  return !isOssConfigured();
}

function publicBaseUrl() {
  return (env.ALIYUN_OSS_PUBLIC_BASE_URL || env.ALIYUN_OSS_CDN_BASE_URL || "https://cdn.seefactory.ai").replace(/\/$/, "");
}

function uploadUrl() {
  if (env.ALIYUN_OSS_UPLOAD_URL) return env.ALIYUN_OSS_UPLOAD_URL;
  const bucket = env.ALIYUN_OSS_BUCKET || "seefactory";
  return `https://${bucket}.${env.ALIYUN_OSS_REGION}.aliyuncs.com`;
}

function isMiniappClientRuntime(value?: string) {
  return miniappClientRuntimes.has(String(value || "").trim().toLowerCase());
}

function signedPostUploadUrl(input: UploadPolicyInput) {
  // Mini program uploadFile domain allow-lists are separate from download lists.
  return isMiniappClientRuntime(input.clientRuntime) ? publicBaseUrl() : uploadUrl();
}

function downloadBaseUrl() {
  // Mini programs must download through an approved public/CNAME domain.
  return publicBaseUrl().replace(/\/$/, "");
}

const localStorageRoot = path.resolve(env.LOCAL_STORAGE_ROOT || path.resolve(process.cwd(), "runtime", "storage"));
const localUploadTempRoot = path.join(localStorageRoot, ".incoming");

export const MAX_LOCAL_UPLOAD_BYTES = Math.max(...Object.values(uploadLimits).map((limit) => limit.maxSize));

function publicApiBaseUrl() {
  return (env.PUBLIC_API_BASE_URL || "https://api.seefactory.xyz/api/v1").replace(/\/$/, "");
}

function localPublicBaseUrl() {
  return `${publicApiBaseUrl()}/files`;
}

export function localUploadEndpoint() {
  return `${publicApiBaseUrl()}/assets/local-upload`;
}

export function localUploadTempDirectory() {
  return localUploadTempRoot;
}

function localStoredObjectPath(ossKey: string) {
  const normalized = normalizeOssKey(ossKey);
  const filePath = path.resolve(localStorageRoot, ...normalized.split("/"));
  if (!filePath.startsWith(`${localStorageRoot}${path.sep}`)) {
    throw new ApiError(403, "LOCAL_STORAGE_KEY_FORBIDDEN", "文件路径不允许访问");
  }
  return filePath;
}

function contentTypeFromOssKey(ossKey: string) {
  const ext = path.extname(ossKey).replace(".", "").toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  if (ext === "mp4") return "video/mp4";
  if (ext === "webm") return "video/webm";
  if (ext === "csv") return "text/csv; charset=utf-8";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return "application/octet-stream";
}

async function writeLocalStoredObject(ossKey: string, body: string | Buffer | Uint8Array) {
  const filePath = localStoredObjectPath(ossKey);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, Buffer.isBuffer(body) ? body : Buffer.from(body));
  return filePath;
}

export async function storeLocalUploadedFile(input: {
  ossKey: string;
  tempFilePath: string;
  contentType: UploadPolicyInput["contentType"];
  mimeType: string;
  size: number;
  declaredSize?: number;
  maxSize: number;
}) {
  const ossKey = normalizeOssKey(input.ossKey);
  const tempFilePath = path.resolve(input.tempFilePath);
  if (!tempFilePath.startsWith(`${localUploadTempRoot}${path.sep}`)) {
    throw new ApiError(403, "LOCAL_UPLOAD_TEMP_FILE_FORBIDDEN", "上传临时文件路径不合法");
  }
  validateUploadInput({
    userId: "local-upload",
    contentType: input.contentType,
    filename: ossKey,
    mimeType: input.mimeType,
    size: input.size
  });
  if (input.size < 1 || input.size > input.maxSize) {
    throw new ApiError(413, "UPLOAD_FILE_TOO_LARGE", "文件大小超过上传令牌限制");
  }
  if (input.declaredSize && input.declaredSize !== input.size) {
    throw new ApiError(422, "UPLOAD_FILE_SIZE_MISMATCH", "实际文件大小与上传申请不一致");
  }
  const destination = localStoredObjectPath(ossKey);
  await mkdir(path.dirname(destination), { recursive: true });
  await rm(destination, { force: true });
  await rename(tempFilePath, destination);
  return {
    provider: "local" as const,
    configured: true,
    ossKey,
    publicUrl: ossPublicUrl(ossKey)
  };
}

export async function getLocalStoredObject(ossKey: string) {
  if (!isLocalStorageActive()) return null;
  const filePath = localStoredObjectPath(ossKey);
  try {
    const info = await stat(filePath);
    if (!info.isFile()) return null;
    return {
      filePath,
      contentType: contentTypeFromOssKey(ossKey),
      size: info.size
    };
  } catch {
    return null;
  }
}

function safeUrlOrigin(value: string) {
  try {
    return new URL(value).origin;
  } catch {
    return "invalid_url";
  }
}

export function getOssRuntimeStatus() {
  const configured = isOssConfigured();
  const localActive = isLocalStorageActive();
  const publicBaseConfigured = Boolean(env.ALIYUN_OSS_PUBLIC_BASE_URL || env.ALIYUN_OSS_CDN_BASE_URL);
  const checks = localActive ? [
    {
      key: "localStorage",
      label: "本地对象存储",
      ok: true,
      required: true
    },
    {
      key: "publicApiBaseUrl",
      label: "公开 API 文件域名",
      ok: /^https:\/\//.test(publicApiBaseUrl()),
      required: true,
      message: publicApiBaseUrl()
    },
    {
      key: "aliyunOss",
      label: "阿里云 OSS",
      ok: false,
      required: false,
      message: "OSS 凭据缺失，当前使用服务器本地对象存储灾备链路"
    }
  ] : [
    {
      key: "bucket",
      label: "OSS Bucket",
      ok: Boolean(env.ALIYUN_OSS_BUCKET),
      required: true
    },
    {
      key: "accessKeyId",
      label: "OSS AccessKey ID",
      ok: Boolean(env.ALIYUN_OSS_ACCESS_KEY_ID),
      required: true
    },
    {
      key: "accessKeySecret",
      label: "OSS AccessKey Secret",
      ok: Boolean(env.ALIYUN_OSS_ACCESS_KEY_SECRET),
      required: true
    },
    {
      key: "publicBaseUrl",
      label: "OSS 公开访问域名",
      ok: publicBaseConfigured,
      required: isProduction
    },
    {
      key: "providerPolicy",
      label: "对象存储供应商策略",
      ok: true,
      required: true,
      message: "仅允许阿里云 OSS"
    }
  ];

  return {
    provider: localActive ? "local" : "aliyun-oss",
    status: localActive || (configured && (!isProduction || publicBaseConfigured)) ? "ok" : "degraded",
    configured: localActive || configured,
    mode: localActive ? "recovery-local" : "aliyun-oss",
    requiredInProduction: true,
    region: env.ALIYUN_OSS_REGION,
    publicBaseUrlOrigin: safeUrlOrigin(localActive ? localPublicBaseUrl() : publicBaseUrl()),
    uploadEndpointOrigin: safeUrlOrigin(localActive ? localUploadEndpoint() : uploadUrl()),
    miniappUploadEndpointOrigin: safeUrlOrigin(localActive ? localUploadEndpoint() : publicBaseUrl()),
    checks
  };
}

function normalizeExt(input: UploadPolicyInput) {
  const raw = path.extname(input.filename || "").replace(".", "").toLowerCase();
  const limit = uploadLimits[input.contentType];
  if (raw && limit.extensions.includes(raw)) {
    return raw;
  }
  if (input.contentType === "image") return "png";
  if (input.contentType === "video") return "mp4";
  if (input.contentType === "audio") return "mp3";
  return "bin";
}

function normalizedUploadMimeType(input: UploadPolicyInput, ossKey: string) {
  const provided = String(input.mimeType || "").split(";", 1)[0].trim().toLowerCase();
  if (provided) return provided;
  const ext = path.extname(ossKey).replace(".", "").toLowerCase();
  return mimeTypeByExtension[ext] || "application/octet-stream";
}

export function validateUploadInput(input: UploadPolicyInput) {
  const limit = uploadLimits[input.contentType];
  if (input.size && input.size > limit.maxSize) {
    throw new ApiError(422, "UPLOAD_FILE_TOO_LARGE", "文件大小超过限制", {
      fieldErrors: { size: `当前类型最大允许 ${Math.floor(limit.maxSize / 1024 / 1024)} MB` },
      action: "fix_form"
    });
  }
  if (input.mimeType && !limit.mimePrefixes.some((prefix) => input.mimeType!.startsWith(prefix))) {
    throw new ApiError(422, "UPLOAD_MIME_INVALID", "文件类型不支持", {
      fieldErrors: { mimeType: "请上传当前工具允许的图片、视频或音频文件" },
      action: "fix_form"
    });
  }
}

function normalizeOssKey(ossKey?: string) {
  const normalized = String(ossKey || "").trim().replace(/^\/+/, "");
  if (
    !normalized ||
    normalized.includes("\\") ||
    normalized.split("/").some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new ApiError(422, "UPLOAD_OSS_KEY_INVALID", "素材 OSS 路径不合法", {
      fieldErrors: { ossKey: "请使用后端签发的上传路径创建素材" },
      action: "fix_form"
    });
  }
  return normalized;
}

function normalizeObjectPrefix(input: UploadPolicyInput) {
  const normalized = String(input.objectPrefix || `uploads/${input.userId}`).trim().replace(/^\/+|\/+$/g, "");
  if (
    !normalized ||
    normalized.includes("\\") ||
    normalized.split("/").some((segment) => !segment || segment === "." || segment === "..")
  ) {
    throw new ApiError(422, "UPLOAD_PREFIX_INVALID", "上传路径前缀不合法", {
      fieldErrors: { objectPrefix: "请使用安全的 OSS 对象路径前缀" },
      action: "fix_form"
    });
  }
  return normalized;
}

function safeNormalizeOssKey(ossKey?: string | null) {
  if (!ossKey) return undefined;
  try {
    return normalizeOssKey(ossKey);
  } catch {
    return undefined;
  }
}

function assertUrlMatchesOssKey(url: string, ossKey: string) {
  let parsed: URL;
  let expected: URL;
  try {
    parsed = new URL(url);
    expected = new URL(ossPublicUrl(ossKey));
  } catch {
    throw new ApiError(422, "UPLOAD_URL_INVALID", "素材 URL 不合法", {
      fieldErrors: { url: "请提交后端签发的素材访问地址" },
      action: "fix_form"
    });
  }
  if (parsed.protocol !== "https:") {
    throw new ApiError(422, "UPLOAD_URL_INVALID", "素材 URL 必须使用 HTTPS", {
      fieldErrors: { url: "素材访问地址必须使用 HTTPS" },
      action: "fix_form"
    });
  }
  const normalizedPath = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  const expectedPath = decodeURIComponent(expected.pathname.replace(/^\/+/, ""));
  if (
    parsed.origin !== expected.origin ||
    normalizedPath !== expectedPath ||
    parsed.search ||
    parsed.hash
  ) {
    throw new ApiError(422, "UPLOAD_URL_OSS_KEY_MISMATCH", "素材 URL 与 OSS 路径不匹配", {
      fieldErrors: { url: "素材 URL 必须对应本次上传的 OSS 对象路径" },
      action: "fix_form"
    });
  }
}

export function validateUploadedAssetRecord(input: UploadedAssetRecordInput) {
  validateUploadInput(input);
  const ossKey = normalizeOssKey(input.ossKey);
  const expectedPrefix = `uploads/${input.userId}/`;
  if (!ossKey.startsWith(expectedPrefix)) {
    throw new ApiError(403, "UPLOAD_OSS_KEY_FORBIDDEN", "不能创建其他用户的素材记录", {
      fieldErrors: { ossKey: "素材路径必须来自当前登录用户的上传策略" },
      action: "fix_form"
    });
  }
  assertUrlMatchesOssKey(input.url, ossKey);
  return {
    ...input,
    ossKey,
    url: ossPublicUrl(ossKey)
  };
}

export function createOssObjectKey(input: UploadPolicyInput) {
  validateUploadInput(input);
  const now = new Date();
  const yyyy = String(now.getUTCFullYear());
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const assetId = nanoid(18);
  const ext = normalizeExt(input);
  return `${normalizeObjectPrefix(input)}/${yyyy}/${mm}/${assetId}.${ext}`;
}

export function createGenerationObjectKey(taskId: string, index = 0, ext = "jpg") {
  const safeExt = ext.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "jpg";
  return `generations/${taskId}/${index}.${safeExt}`;
}

export function createExportObjectKey(exportTaskId: string, ext = "csv") {
  const safeExt = ext.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() || "csv";
  return `exports/${exportTaskId}.${safeExt}`;
}

export type LocalUploadGrant = {
  version: 1;
  ossKey: string;
  contentType: UploadPolicyInput["contentType"];
  mimeType: string;
  maxSize: number;
  declaredSize?: number;
  expiresAt: number;
};

function signLocalUploadGrant(encodedPayload: string) {
  return crypto
    .createHmac("sha256", env.JWT_ACCESS_SECRET)
    .update(encodedPayload)
    .digest("base64url");
}

function createLocalUploadToken(grant: LocalUploadGrant) {
  const encodedPayload = Buffer.from(JSON.stringify(grant)).toString("base64url");
  return `${encodedPayload}.${signLocalUploadGrant(encodedPayload)}`;
}

export function verifyLocalUploadToken(token?: string): LocalUploadGrant {
  if (!isLocalStorageActive()) {
    throw new ApiError(409, "LOCAL_UPLOAD_DISABLED", "本地上传链路当前未启用");
  }
  const [encodedPayload, suppliedSignature, extra] = String(token || "").trim().split(".");
  if (!encodedPayload || !suppliedSignature || extra) {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌无效，请重新选择文件");
  }
  const expectedSignature = signLocalUploadGrant(encodedPayload);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌无效，请重新选择文件");
  }

  let raw: unknown;
  try {
    raw = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌无效，请重新选择文件");
  }
  if (!raw || typeof raw !== "object") {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌无效，请重新选择文件");
  }
  const input = raw as Partial<LocalUploadGrant>;
  const contentType = String(input.contentType || "") as UploadPolicyInput["contentType"];
  const mimeType = String(input.mimeType || "").trim().toLowerCase();
  const maxSize = Number(input.maxSize || 0);
  const expiresAt = Number(input.expiresAt || 0);
  if (
    input.version !== 1
    || !(contentType in uploadLimits)
    || !mimeType
    || !Number.isFinite(maxSize)
    || maxSize < 1
    || maxSize > MAX_LOCAL_UPLOAD_BYTES
    || !Number.isFinite(expiresAt)
  ) {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌无效，请重新选择文件");
  }
  if (expiresAt <= Date.now()) {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_EXPIRED", "上传令牌已过期，请重新选择文件");
  }
  if (!uploadLimits[contentType].mimePrefixes.some((prefix) => mimeType.startsWith(prefix))) {
    throw new ApiError(401, "LOCAL_UPLOAD_TOKEN_INVALID", "上传令牌中的文件类型无效");
  }
  return {
    version: 1,
    ossKey: normalizeOssKey(input.ossKey),
    contentType,
    mimeType,
    maxSize,
    declaredSize: input.declaredSize ? Number(input.declaredSize) : undefined,
    expiresAt
  };
}

export function ossPublicUrl(ossKey: string) {
  const baseUrl = isLocalStorageActive() ? localPublicBaseUrl() : publicBaseUrl();
  return `${baseUrl}/${ossKey.replace(/^\/+/, "")}`;
}

function signPolicy(policyBase64: string) {
  return crypto
    .createHmac("sha1", env.ALIYUN_OSS_ACCESS_KEY_SECRET || "")
    .update(policyBase64)
    .digest("base64");
}

function encodeOssKey(ossKey: string) {
  return ossKey.split("/").map((part) => encodeURIComponent(part)).join("/");
}

function decodeObjectKeyFromKnownBase(url: string | undefined, base: string | undefined) {
  if (!url || !base) return undefined;
  try {
    const parsed = new URL(url);
    const baseUrl = new URL(base);
    if (parsed.origin !== baseUrl.origin) return undefined;
    const basePath = baseUrl.pathname.replace(/\/+$/, "");
    const parsedPath = parsed.pathname;
    const rawRelativePath = basePath && basePath !== "/"
      ? parsedPath.startsWith(`${basePath}/`)
        ? parsedPath.slice(basePath.length + 1)
        : ""
      : parsedPath.replace(/^\/+/, "");
    if (!rawRelativePath) return undefined;
    return safeNormalizeOssKey(decodeURIComponent(rawRelativePath));
  } catch {
    return undefined;
  }
}

function ossKeyFromKnownUrl(url?: string) {
  const bases = Array.from(new Set([
    publicBaseUrl(),
    uploadUrl(),
    env.ALIYUN_OSS_PUBLIC_BASE_URL,
    env.ALIYUN_OSS_CDN_BASE_URL,
    env.ALIYUN_OSS_UPLOAD_URL
  ].filter(Boolean) as string[]));
  for (const base of bases) {
    const ossKey = decodeObjectKeyFromKnownBase(url, base);
    if (ossKey) return ossKey;
  }
  return undefined;
}

function canonicalizedOssHeaders(headers: Record<string, string>) {
  return Object.entries(headers)
    .filter(([key]) => key.toLowerCase().startsWith("x-oss-"))
    .map(([key, value]) => [key.toLowerCase(), String(value).trim()] as const)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}:${value}\n`)
    .join("");
}

function signPutObject(input: {
  ossKey: string;
  contentMd5: string;
  contentType: string;
  date: string;
  ossHeaders: Record<string, string>;
}) {
  const bucket = env.ALIYUN_OSS_BUCKET || "";
  const canonicalResource = `/${bucket}/${input.ossKey}`;
  const stringToSign = [
    "PUT",
    input.contentMd5,
    input.contentType,
    input.date,
    `${canonicalizedOssHeaders(input.ossHeaders)}${canonicalResource}`
  ].join("\n");
  return crypto
    .createHmac("sha1", env.ALIYUN_OSS_ACCESS_KEY_SECRET || "")
    .update(stringToSign)
    .digest("base64");
}

function signedPutUpload(input: UploadPolicyInput, ossKey: string, expiresIn = 900) {
  const expires = Math.floor(Date.now() / 1000) + expiresIn;
  const contentType = input.mimeType || "application/octet-stream";
  const ossHeaders = {
    ...(env.ALIYUN_OSS_SECURITY_TOKEN ? { "x-oss-security-token": env.ALIYUN_OSS_SECURITY_TOKEN } : {})
  };
  const signature = signPutObject({
    ossKey,
    contentMd5: "",
    contentType,
    date: String(expires),
    ossHeaders
  });
  const url = new URL(`${uploadUrl().replace(/\/$/, "")}/${encodeOssKey(ossKey)}`);
  url.searchParams.set("OSSAccessKeyId", env.ALIYUN_OSS_ACCESS_KEY_ID || "");
  url.searchParams.set("Expires", String(expires));
  url.searchParams.set("Signature", signature);
  return {
    uploadUrl: url.toString(),
    httpMethod: "PUT",
    headers: {
      "Content-Type": contentType,
      ...ossHeaders
    }
  };
}

function uploadModeFor(input: UploadPolicyInput) {
  if (input.uploadMode) return input.uploadMode;
  const runtime = String(input.clientRuntime || "").trim().toLowerCase();
  if (isMiniappClientRuntime(runtime)) {
    return "signed-post";
  }
  return ["h5-google", "h5-x", "telegram-tma", "android-apk", "admin-web", "dashboard-web"].includes(runtime)
    ? "signed-put"
    : "signed-post";
}

export async function putObjectToOss(ossKey: string, body: string | Buffer | Uint8Array, contentType: string): Promise<PutObjectResult> {
  const configured = isOssConfigured();
  const publicUrl = ossPublicUrl(ossKey);
  if (!configured) {
    if (isProduction) {
      throw new ApiError(500, "OSS_NOT_CONFIGURED", "阿里云 OSS 尚未配置，无法写入导出文件");
    }
    await writeLocalStoredObject(ossKey, body);
    return {
      provider: "local",
      configured: true,
      ossKey,
      publicUrl
    };
  }

  const bytes = Buffer.isBuffer(body) ? body : Buffer.from(body);
  const date = new Date().toUTCString();
  const contentMd5 = crypto.createHash("md5").update(bytes).digest("base64");
  const ossHeaders = {
    ...(env.ALIYUN_OSS_SECURITY_TOKEN ? { "x-oss-security-token": env.ALIYUN_OSS_SECURITY_TOKEN } : {})
  };
  const signature = signPutObject({
    ossKey,
    contentMd5,
    contentType,
    date,
    ossHeaders
  });
  const headers: Record<string, string> = {
    date,
    "content-md5": contentMd5,
    "content-type": contentType,
    authorization: `OSS ${env.ALIYUN_OSS_ACCESS_KEY_ID}:${signature}`,
    ...ossHeaders
  };
  const endpoint = `${uploadUrl().replace(/\/$/, "")}/${encodeOssKey(ossKey)}`;
  const response = await fetch(endpoint, {
    method: "PUT",
    headers,
    body: bytes
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    throw new ApiError(502, "OSS_PUT_OBJECT_FAILED", "导出文件写入阿里云 OSS 失败", {
      action: "retry",
      retryable: true,
      fieldErrors: detail ? { oss: detail.slice(0, 500) } : undefined
    });
  }
  return {
    provider: "aliyun-oss",
    configured,
    ossKey,
    publicUrl,
    etag: response.headers.get("etag")
  };
}

export function createUploadPolicy(input: UploadPolicyInput) {
  const configured = isOssConfigured();
  if (isProduction && !configured) {
    throw new ApiError(500, "OSS_NOT_CONFIGURED", "阿里云 OSS 尚未配置，无法上传文件");
  }

  const ossKey = createOssObjectKey(input);
  const objectPrefix = normalizeObjectPrefix(input);
  const limit = uploadLimits[input.contentType];
  const mimeType = normalizedUploadMimeType(input, ossKey);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  const selectedUploadMode = uploadModeFor(input);

  if (!configured) {
    const grant: LocalUploadGrant = {
      version: 1,
      ossKey,
      contentType: input.contentType,
      mimeType,
      maxSize: limit.maxSize,
      declaredSize: input.size,
      expiresAt: new Date(expiresAt).getTime()
    };
    const uploadToken = createLocalUploadToken(grant);
    return {
      provider: "local",
      configured: true,
      uploadMode: "signed-post",
      uploadUrl: localUploadEndpoint(),
      httpMethod: "POST",
      headers: {
        "x-upload-token": uploadToken
      },
      fields: {
        key: ossKey,
        "Content-Type": mimeType,
        "x-upload-token": uploadToken
      },
      ossKey,
      publicUrl: ossPublicUrl(ossKey),
      expiresAt,
      expiresIn: 900,
      maxSize: limit.maxSize,
      allowedExtensions: limit.extensions,
      mimeType,
      note: "OSS 凭据不可用，当前通过公开 API 域名上传到服务器本地对象存储。"
    };
  }

  const policy = {
    expiration: expiresAt,
    conditions: [
      ["content-length-range", 1, limit.maxSize],
      ["starts-with", "$key", `${objectPrefix}/`],
      ["starts-with", "$Content-Type", mimeType]
    ]
  };
  const policyBase64 = Buffer.from(JSON.stringify(policy)).toString("base64");
  const signature = signPolicy(policyBase64);

  if (selectedUploadMode === "signed-put" && configured) {
    const put = signedPutUpload({ ...input, mimeType }, ossKey);
    return {
      provider: "aliyun-oss",
      configured,
      uploadMode: "signed-put",
      ...put,
      fields: {},
      ossKey,
      publicUrl: ossPublicUrl(ossKey),
      expiresAt,
      expiresIn: 900,
      maxSize: limit.maxSize,
      allowedExtensions: limit.extensions,
      mimeType,
      note: "请使用签名 URL 通过 PUT 直传到阿里云 OSS。"
    };
  }

  return {
    provider: "aliyun-oss",
    configured,
    uploadMode: "signed-post",
    uploadUrl: signedPostUploadUrl(input),
    ossKey,
    publicUrl: ossPublicUrl(ossKey),
    expiresAt,
    expiresIn: 900,
    maxSize: limit.maxSize,
    allowedExtensions: limit.extensions,
    mimeType,
    fields: {
      key: ossKey,
      policy: policyBase64,
      signature,
      OSSAccessKeyId: env.ALIYUN_OSS_ACCESS_KEY_ID || "",
      success_action_status: "200",
      "Content-Type": mimeType,
      ...(env.ALIYUN_OSS_SECURITY_TOKEN ? { "x-oss-security-token": env.ALIYUN_OSS_SECURITY_TOKEN } : {})
    },
    note: configured
      ? "请使用 multipart/form-data 将文件直传到阿里云 OSS。"
      : "开发环境未配置阿里云 OSS 密钥，仅返回对象 key 和预览 URL。生产环境必须配置 OSS。"
  };
}

function downloadExpiresIn(expiresIn?: number) {
  const raw = Number(expiresIn ?? env.ALIYUN_OSS_DOWNLOAD_URL_EXPIRES_SECONDS);
  if (!Number.isFinite(raw)) return 900;
  return Math.max(1, Math.min(86400, Math.floor(raw)));
}

function signDownloadUrl(ossKey: string, expiresIn?: number) {
  const ttl = downloadExpiresIn(expiresIn);
  const expiresAtSeconds = Math.floor(Date.now() / 1000) + ttl;
  const bucket = env.ALIYUN_OSS_BUCKET || "";
  const canonicalResource = `/${bucket}/${ossKey}`;
  const stringToSign = ["GET", "", "", String(expiresAtSeconds), canonicalResource].join("\n");
  const signature = crypto
    .createHmac("sha1", env.ALIYUN_OSS_ACCESS_KEY_SECRET || "")
    .update(stringToSign)
    .digest("base64");
  const signedUrl = new URL(`${downloadBaseUrl()}/${encodeOssKey(ossKey)}`);
  signedUrl.searchParams.set("OSSAccessKeyId", env.ALIYUN_OSS_ACCESS_KEY_ID || "");
  signedUrl.searchParams.set("Expires", String(expiresAtSeconds));
  signedUrl.searchParams.set("Signature", signature);
  if (env.ALIYUN_OSS_SECURITY_TOKEN) {
    signedUrl.searchParams.set("security-token", env.ALIYUN_OSS_SECURITY_TOKEN);
  }
  return {
    url: signedUrl.toString(),
    expiresIn: ttl,
    expiresAt: new Date(expiresAtSeconds * 1000).toISOString()
  };
}

export function resolveDownloadUrl(input?: string | ResolveDownloadUrlInput) {
  const payload: ResolveDownloadUrlInput = typeof input === "string" || input === undefined
    ? { url: input }
    : input;
  const ossKey = safeNormalizeOssKey(payload.ossKey) || ossKeyFromKnownUrl(payload.url);
  const configured = isOssConfigured();
  if (ossKey && configured) {
    const signed = signDownloadUrl(ossKey, payload.expiresIn);
    return {
      ...signed,
      provider: "aliyun-oss",
      permanent: false,
      signed: true,
      configured,
      source: "signed-oss-key",
      env: env.NODE_ENV
    };
  }
  if (ossKey) {
    return {
      url: ossPublicUrl(ossKey),
      expiresIn: null,
      expiresAt: null,
      provider: "local",
      permanent: true,
      signed: false,
      configured: true,
      source: "local-object-key",
      env: env.NODE_ENV
    };
  }
  return {
    url: payload.url,
    expiresIn: null,
    expiresAt: null,
    provider: configured ? "aliyun-oss" : "local",
    permanent: true,
    signed: false,
    configured: configured || isLocalStorageActive(),
    source: payload.url ? "fallback-url" : "empty",
    env: env.NODE_ENV
  };
}
