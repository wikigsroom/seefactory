import crypto from "node:crypto";
import { URLSearchParams } from "node:url";
import { env, isProduction } from "../config/env.js";
import { AuthOAuthStateModel } from "../models/index.js";
import { ApiError } from "../utils/apiError.js";

export type PlatformProvider =
  | "telegram-tma"
  | "h5-telegram"
  | "wechat-miniapp"
  | "alipay-miniapp"
  | "douyin-miniapp"
  | "qq-miniapp"
  | "h5-google"
  | "h5-x";

export type PlatformLoginPayload = {
  providerUserId?: string;
  code?: string;
  authCode?: string;
  initData?: string;
  idToken?: string;
  appId?: string;
  nickname?: string;
  avatarUrl?: string;
  codeVerifier?: string;
  redirectUri?: string;
  state?: string;
  telegramAuth?: Record<string, unknown>;
};

export type VerifiedPlatformIdentity = {
  provider: PlatformProvider;
  providerUserId: string;
  appId?: string;
  unionId?: string;
  nickname?: string;
  avatarUrl?: string;
  email?: string;
};

type OAuthProvider = Extract<PlatformProvider, "h5-google" | "h5-x">;
export type OAuthStatePayload = {
  provider?: string;
  exp?: number;
  redirectUri?: string;
  responseType?: string;
  callbackMode?: "app" | "h5";
  h5ReturnUrl?: string;
};

function requireConfig(value: string | undefined, key: string) {
  if (!value) {
    throw new ApiError(500, "PLATFORM_AUTH_NOT_CONFIGURED", `${key} 尚未配置，无法完成平台登录`);
  }
  return value;
}

function requireCredential(value: string | undefined, message: string) {
  if (!value) {
    throw new ApiError(422, "PLATFORM_CREDENTIAL_REQUIRED", message, { action: "fix_form" });
  }
  return value;
}

async function readJsonResponse<T>(response: Response, provider: PlatformProvider): Promise<T> {
  const text = await response.text();
  let json: any;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new ApiError(502, "PLATFORM_AUTH_RESPONSE_INVALID", "平台登录响应格式异常", {
      fieldErrors: { provider },
      retryable: true
    });
  }
  if (!response.ok) {
    throw new ApiError(502, "PLATFORM_AUTH_REQUEST_FAILED", "平台登录接口请求失败", {
      fieldErrors: { provider, status: String(response.status), detail: text.slice(0, 500) },
      retryable: true
    });
  }
  return json as T;
}

function devFallback(provider: PlatformProvider, payload: PlatformLoginPayload): VerifiedPlatformIdentity | null {
  if (isProduction || !env.ALLOW_DEV_LOGIN) return null;
  const providerUserId = payload.providerUserId || payload.code || payload.authCode;
  if (!providerUserId) return null;
  return {
    provider,
    providerUserId: String(providerUserId),
    appId: payload.appId || "development",
    nickname: payload.nickname || "seeFactory 开发用户",
    avatarUrl: payload.avatarUrl
  };
}

function verifyTelegramInitData(payload: PlatformLoginPayload): VerifiedPlatformIdentity {
  const initData = requireCredential(payload.initData, "请在 Telegram Mini App 内提交 initData");
  const botToken = requireConfig(env.TELEGRAM_BOT_TOKEN, "TELEGRAM_BOT_TOKEN");
  const params = new URLSearchParams(initData);
  const receivedHash = params.get("hash") || "";
  if (!receivedHash) {
    throw new ApiError(401, "TELEGRAM_INIT_DATA_INVALID", "Telegram initData 缺少签名");
  }
  params.delete("hash");
  const dataCheckString = Array.from(params.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
  const secretKey = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  const expectedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const expected = Buffer.from(expectedHash, "hex");
  const received = Buffer.from(receivedHash, "hex");
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    throw new ApiError(401, "TELEGRAM_INIT_DATA_INVALID", "Telegram initData 签名校验失败");
  }
  const authDate = Number(params.get("auth_date") || 0);
  if (!authDate || Date.now() / 1000 - authDate > env.TELEGRAM_AUTH_MAX_AGE_SECONDS) {
    throw new ApiError(401, "TELEGRAM_INIT_DATA_EXPIRED", "Telegram 登录凭证已过期，请重新打开小程序");
  }
  const user = JSON.parse(params.get("user") || "{}") as {
    id?: number | string;
    first_name?: string;
    last_name?: string;
    username?: string;
    photo_url?: string;
  };
  if (!user.id) {
    throw new ApiError(401, "TELEGRAM_USER_MISSING", "Telegram 登录凭证缺少用户信息");
  }
  const nickname = [user.first_name, user.last_name].filter(Boolean).join(" ") || user.username;
  return {
    provider: "telegram-tma",
    providerUserId: String(user.id),
    appId: payload.appId || "telegram",
    nickname,
    avatarUrl: user.photo_url
  };
}

function verifyTelegramLoginWidget(payload: PlatformLoginPayload): VerifiedPlatformIdentity {
  const raw = payload.telegramAuth || payload as Record<string, unknown>;
  const botToken = requireConfig(env.TELEGRAM_BOT_TOKEN, "TELEGRAM_BOT_TOKEN");
  const receivedHash = String(raw.hash || "");
  if (!receivedHash) {
    throw new ApiError(401, "TELEGRAM_LOGIN_WIDGET_INVALID", "Telegram Login Widget 缺少签名");
  }
  const entries = Object.entries(raw)
    .filter(([key, value]) => key !== "hash" && value !== undefined && value !== null && value !== "")
    .map(([key, value]) => [key, String(value)] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join("\n");
  const secretKey = crypto.createHash("sha256").update(botToken).digest();
  const expectedHash = crypto.createHmac("sha256", secretKey).update(dataCheckString).digest("hex");
  const expected = Buffer.from(expectedHash, "hex");
  const received = Buffer.from(receivedHash, "hex");
  if (expected.length !== received.length || !crypto.timingSafeEqual(expected, received)) {
    throw new ApiError(401, "TELEGRAM_LOGIN_WIDGET_INVALID", "Telegram Login Widget 签名校验失败");
  }
  const authDate = Number(raw.auth_date || 0);
  if (!authDate || Date.now() / 1000 - authDate > env.TELEGRAM_AUTH_MAX_AGE_SECONDS) {
    throw new ApiError(401, "TELEGRAM_LOGIN_WIDGET_EXPIRED", "Telegram Web 登录凭证已过期，请重新授权");
  }
  if (!raw.id) {
    throw new ApiError(401, "TELEGRAM_LOGIN_WIDGET_USER_MISSING", "Telegram Web 登录凭证缺少用户 ID");
  }
  const nickname = [raw.first_name, raw.last_name].filter(Boolean).join(" ") || String(raw.username || "");
  return {
    provider: "h5-telegram",
    providerUserId: String(raw.id),
    appId: payload.appId || "telegram",
    nickname,
    avatarUrl: raw.photo_url ? String(raw.photo_url) : undefined
  };
}

async function verifyWechat(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const code = requireCredential(payload.code, "请提交微信小程序登录 code");
  const appId = payload.appId || requireConfig(env.WECHAT_MINIAPP_APP_ID, "WECHAT_MINIAPP_APP_ID");
  const secret = requireConfig(env.WECHAT_MINIAPP_APP_SECRET, "WECHAT_MINIAPP_APP_SECRET");
  const url = new URL("https://api.weixin.qq.com/sns/jscode2session");
  url.searchParams.set("appid", appId);
  url.searchParams.set("secret", secret);
  url.searchParams.set("js_code", code);
  url.searchParams.set("grant_type", "authorization_code");
  const json = await readJsonResponse<{ openid?: string; unionid?: string; errcode?: number; errmsg?: string }>(
    await fetch(url),
    "wechat-miniapp"
  );
  if (json.errcode || !json.openid) {
    throw new ApiError(401, "WECHAT_CODE_INVALID", json.errmsg || "微信登录 code 校验失败");
  }
  return {
    provider: "wechat-miniapp",
    providerUserId: json.openid,
    appId,
    unionId: json.unionid,
    nickname: payload.nickname,
    avatarUrl: payload.avatarUrl
  };
}

function formatPrivateKey(privateKey: string) {
  if (privateKey.includes("BEGIN")) return privateKey;
  const body = privateKey.replace(/\s+/g, "").match(/.{1,64}/g)?.join("\n") || privateKey;
  return `-----BEGIN PRIVATE KEY-----\n${body}\n-----END PRIVATE KEY-----`;
}

function signAlipayParams(params: Record<string, string>) {
  const signContent = Object.keys(params)
    .filter((key) => key !== "sign" && params[key] !== undefined && params[key] !== "")
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join("&");
  return crypto
    .createSign("RSA-SHA256")
    .update(signContent, "utf8")
    .sign(formatPrivateKey(requireConfig(env.ALIPAY_APP_PRIVATE_KEY, "ALIPAY_APP_PRIVATE_KEY")), "base64");
}

async function verifyAlipay(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const authCode = requireCredential(payload.authCode || payload.code, "请提交支付宝小程序 authCode");
  const appId = payload.appId || requireConfig(env.ALIPAY_APP_ID, "ALIPAY_APP_ID");
  const params: Record<string, string> = {
    app_id: appId,
    method: "alipay.system.oauth.token",
    format: "JSON",
    charset: "utf-8",
    sign_type: "RSA2",
    timestamp: new Date().toISOString().replace("T", " ").slice(0, 19),
    version: "1.0",
    grant_type: "authorization_code",
    code: authCode
  };
  params.sign = signAlipayParams(params);
  const response = await fetch(env.ALIPAY_GATEWAY_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams(params)
  });
  const json = await readJsonResponse<{
    alipay_system_oauth_token_response?: {
      code?: string;
      msg?: string;
      sub_code?: string;
      sub_msg?: string;
      user_id?: string;
      open_id?: string;
    };
    error_response?: { code?: string; msg?: string; sub_code?: string; sub_msg?: string };
  }>(response, "alipay-miniapp");
  const result = json.alipay_system_oauth_token_response;
  const errorResult = json.error_response;
  const providerUserId = result?.user_id || result?.open_id;
  const success = Boolean(providerUserId) && (!result?.code || result.code === "10000");
  if (!success) {
    console.warn("[alipay-miniapp-login-failed]", {
      responseKeys: Object.keys(json || {}),
      resultKeys: Object.keys(result || {}),
      hasUserId: Boolean(result?.user_id),
      hasOpenId: Boolean(result?.open_id),
      code: result?.code || errorResult?.code,
      msg: result?.msg || errorResult?.msg,
      subCode: result?.sub_code || errorResult?.sub_code,
      subMsg: result?.sub_msg || errorResult?.sub_msg
    });
    throw new ApiError(401, "ALIPAY_AUTH_CODE_INVALID", result?.sub_msg || errorResult?.sub_msg || result?.msg || errorResult?.msg || "支付宝授权码校验失败");
  }
  return {
    provider: "alipay-miniapp",
    providerUserId: providerUserId!,
    appId,
    nickname: payload.nickname,
    avatarUrl: payload.avatarUrl
  };
}

async function verifyDouyin(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const code = requireCredential(payload.code, "请提交抖音小程序登录 code");
  const appId = payload.appId || requireConfig(env.DOUYIN_MINIAPP_APP_ID, "DOUYIN_MINIAPP_APP_ID");
  const secret = requireConfig(env.DOUYIN_MINIAPP_APP_SECRET, "DOUYIN_MINIAPP_APP_SECRET");
  const response = await fetch(env.DOUYIN_CODE2SESSION_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ appid: appId, secret, code, anonymous_code: "" })
  });
  const json = await readJsonResponse<{
    err_no?: number;
    err_tips?: string;
    data?: { openid?: string; open_id?: string; unionid?: string; union_id?: string };
    openid?: string;
    unionid?: string;
  }>(response, "douyin-miniapp");
  const data = (json.data || json) as Record<string, string | undefined>;
  const openId = data.openid || data.open_id;
  if ((json.err_no && json.err_no !== 0) || !openId) {
    throw new ApiError(401, "DOUYIN_CODE_INVALID", json.err_tips || "抖音登录 code 校验失败");
  }
  return {
    provider: "douyin-miniapp",
    providerUserId: openId,
    appId,
    unionId: data.unionid || data.union_id,
    nickname: payload.nickname,
    avatarUrl: payload.avatarUrl
  };
}

async function verifyQq(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const code = requireCredential(payload.code, "请提交 QQ 小程序登录 code");
  const appId = payload.appId || requireConfig(env.QQ_MINIAPP_APP_ID, "QQ_MINIAPP_APP_ID");
  const secret = requireConfig(env.QQ_MINIAPP_APP_SECRET, "QQ_MINIAPP_APP_SECRET");
  const url = new URL("https://api.q.qq.com/sns/jscode2session");
  url.searchParams.set("appid", appId);
  url.searchParams.set("secret", secret);
  url.searchParams.set("js_code", code);
  url.searchParams.set("grant_type", "authorization_code");
  const json = await readJsonResponse<{ openid?: string; unionid?: string; errcode?: number; errmsg?: string }>(
    await fetch(url),
    "qq-miniapp"
  );
  if (json.errcode || !json.openid) {
    throw new ApiError(401, "QQ_CODE_INVALID", json.errmsg || "QQ 登录 code 校验失败");
  }
  return {
    provider: "qq-miniapp",
    providerUserId: json.openid,
    appId,
    unionId: json.unionid,
    nickname: payload.nickname,
    avatarUrl: payload.avatarUrl
  };
}

async function verifyGoogleIdToken(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const idToken = requireCredential(payload.idToken, "请提交 Google ID Token");
  const url = new URL("https://oauth2.googleapis.com/tokeninfo");
  url.searchParams.set("id_token", idToken);
  const json = await readJsonResponse<{
    sub?: string;
    aud?: string;
    exp?: string;
    email?: string;
    name?: string;
    picture?: string;
    error_description?: string;
  }>(await fetch(url), "h5-google");
  if (json.error_description || !json.sub) {
    throw new ApiError(401, "GOOGLE_ID_TOKEN_INVALID", json.error_description || "Google ID Token 校验失败");
  }
  if (env.GOOGLE_CLIENT_ID && json.aud !== env.GOOGLE_CLIENT_ID) {
    throw new ApiError(401, "GOOGLE_AUDIENCE_INVALID", "Google ID Token audience 与当前应用不匹配");
  }
  if (json.exp && Number(json.exp) * 1000 <= Date.now()) {
    throw new ApiError(401, "GOOGLE_ID_TOKEN_EXPIRED", "Google ID Token 已过期");
  }
  return {
    provider: "h5-google",
    providerUserId: json.sub,
    appId: json.aud || env.GOOGLE_CLIENT_ID || "google",
    nickname: payload.nickname || json.name || json.email,
    avatarUrl: payload.avatarUrl || json.picture,
    email: json.email
  };
}

function hmacState(value: string) {
  return crypto.createHmac("sha256", env.JWT_REFRESH_SECRET).update(value).digest("base64url");
}

function oauthStateHash(value: string) {
  return crypto.createHash("sha256").update(value).digest("base64url");
}

export function createOAuthState(provider: OAuthProvider, extra: Record<string, unknown> = {}) {
  const payload = Buffer.from(JSON.stringify({
    provider,
    exp: Date.now() + 10 * 60 * 1000,
    nonce: crypto.randomBytes(12).toString("hex"),
    ...extra
  })).toString("base64url");
  return `${payload}.${hmacState(payload)}`;
}

function parseOAuthState(provider: OAuthProvider, state?: string) {
  const raw = requireCredential(state, "请提交 OAuth state");
  const [payload, signature] = raw.split(".");
  if (!payload || !signature || hmacState(payload) !== signature) {
    throw new ApiError(401, "OAUTH_STATE_INVALID", "OAuth state 校验失败");
  }
  const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as OAuthStatePayload;
  if (parsed.provider !== provider || !parsed.exp || parsed.exp <= Date.now()) {
    throw new ApiError(401, "OAUTH_STATE_EXPIRED", "OAuth state 已过期，请重新授权");
  }
  return parsed;
}

export function readOAuthStatePayload(provider: OAuthProvider, state?: string) {
  return parseOAuthState(provider, state);
}

async function consumeOAuthState(provider: OAuthProvider, state: string, redirectUri?: string) {
  const parsed = parseOAuthState(provider, state);
  const stateHash = oauthStateHash(state);
  const consumed = await AuthOAuthStateModel.findOneAndUpdate(
    {
      provider,
      stateHash,
      usedAt: null,
      deletedAt: null,
      expiresAt: { $gt: new Date() },
      ...(redirectUri
        ? { $or: [{ redirectUri }, { redirectUri: { $in: [null, ""] } }] }
        : {})
    },
    { usedAt: new Date() },
    { new: true }
  );
  if (!consumed) {
    throw new ApiError(401, "OAUTH_STATE_CONSUMED_OR_UNKNOWN", "OAuth state 已失效或已被使用，请重新授权");
  }
  return parsed;
}

async function storeOAuthState(provider: OAuthProvider, state: string, redirectUri: string) {
  const parsed = parseOAuthState(provider, state);
  await AuthOAuthStateModel.findOneAndUpdate(
    { stateHash: oauthStateHash(state) },
    {
      $setOnInsert: {
        provider,
        stateHash: oauthStateHash(state),
        redirectUri,
        expiresAt: new Date(parsed.exp!),
        usedAt: null
      }
    },
    { upsert: true, new: true }
  );
}

export async function createGoogleAuthorizeUrl(options: {
  codeChallenge?: string;
  redirectUri?: string;
  state?: string;
  responseType?: "code" | "id_token";
}) {
  const clientId = requireConfig(env.GOOGLE_CLIENT_ID, "GOOGLE_CLIENT_ID");
  const redirectUri = options.redirectUri || requireConfig(env.GOOGLE_REDIRECT_URI, "GOOGLE_REDIRECT_URI");
  const responseType = options.responseType === "id_token" ? "id_token" : "code";
  const state = options.state || createOAuthState("h5-google", { redirectUri, responseType });
  await storeOAuthState("h5-google", state, redirectUri);
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("response_type", responseType);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  if (responseType === "code") {
    const codeChallenge = requireCredential(options.codeChallenge, "Google OAuth PKCE codeChallenge is required");
    url.searchParams.set("code_challenge", codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    return { authorizeUrl: url.toString(), state, responseType };
  }
  const nonce = crypto.randomBytes(16).toString("base64url");
  url.searchParams.set("nonce", nonce);
  return { authorizeUrl: url.toString(), state, responseType, nonce };
}

async function verifyGoogle(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  if (payload.idToken) {
    if (payload.state) {
      const redirectUri = payload.redirectUri || requireConfig(env.GOOGLE_REDIRECT_URI, "GOOGLE_REDIRECT_URI");
      await consumeOAuthState("h5-google", payload.state, redirectUri);
    }
    return verifyGoogleIdToken(payload);
  }

  const code = requireCredential(payload.code, "Google OAuth code is required");
  const codeVerifier = requireCredential(payload.codeVerifier, "Google OAuth PKCE codeVerifier is required");
  const clientId = requireConfig(env.GOOGLE_CLIENT_ID, "GOOGLE_CLIENT_ID");
  const redirectUri = payload.redirectUri || requireConfig(env.GOOGLE_REDIRECT_URI, "GOOGLE_REDIRECT_URI");
  await consumeOAuthState("h5-google", requireCredential(payload.state, "OAuth state is required"), redirectUri);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    client_id: clientId
  });
  const tokenJson = await readJsonResponse<{ id_token?: string; error_description?: string }>(
    await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body
    }),
    "h5-google"
  );
  if (!tokenJson.id_token) {
    throw new ApiError(401, "GOOGLE_TOKEN_EXCHANGE_FAILED", tokenJson.error_description || "Google OAuth code exchange failed");
  }
  return verifyGoogleIdToken({ ...payload, idToken: tokenJson.id_token });
}

export async function createXAuthorizeUrl(options: {
  codeChallenge?: string;
  redirectUri?: string;
  state?: string;
  callbackMode?: "app" | "h5";
  h5ReturnUrl?: string;
}) {
  const clientId = requireConfig(env.X_CLIENT_ID, "X_CLIENT_ID");
  const redirectUri = options.redirectUri || requireConfig(env.X_REDIRECT_URI, "X_REDIRECT_URI");
  const codeChallenge = requireCredential(options.codeChallenge, "请提交 X OAuth PKCE codeChallenge");
  const state = options.state || createOAuthState("h5-x", {
    redirectUri,
    ...(options.callbackMode ? { callbackMode: options.callbackMode } : {}),
    ...(options.h5ReturnUrl ? { h5ReturnUrl: options.h5ReturnUrl } : {})
  });
  await storeOAuthState("h5-x", state, redirectUri);
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", "users.read tweet.read offline.access");
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { authorizeUrl: url.toString(), state };
}

async function verifyX(payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const code = requireCredential(payload.code, "请提交 X OAuth code");
  const codeVerifier = requireCredential(payload.codeVerifier, "请提交 X OAuth PKCE codeVerifier");
  const clientId = requireConfig(env.X_CLIENT_ID, "X_CLIENT_ID");
  const redirectUri = payload.redirectUri || requireConfig(env.X_REDIRECT_URI, "X_REDIRECT_URI");
  await consumeOAuthState("h5-x", requireCredential(payload.state, "请提交 OAuth state"), redirectUri);
  const body = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
    client_id: clientId
  });
  const headers: Record<string, string> = { "content-type": "application/x-www-form-urlencoded" };
  if (env.X_CLIENT_SECRET) {
    headers.authorization = `Basic ${Buffer.from(`${clientId}:${env.X_CLIENT_SECRET}`).toString("base64")}`;
  }
  const tokenJson = await readJsonResponse<{ access_token?: string; error_description?: string }>(
    await fetch("https://api.x.com/2/oauth2/token", { method: "POST", headers, body }),
    "h5-x"
  );
  if (!tokenJson.access_token) {
    throw new ApiError(401, "X_TOKEN_EXCHANGE_FAILED", tokenJson.error_description || "X OAuth code 换取 token 失败");
  }
  const userJson = await readJsonResponse<{
    data?: { id?: string; name?: string; username?: string; profile_image_url?: string };
  }>(
    await fetch("https://api.x.com/2/users/me?user.fields=profile_image_url,username,name", {
      headers: { authorization: `Bearer ${tokenJson.access_token}` }
    }),
    "h5-x"
  );
  if (!userJson.data?.id) {
    throw new ApiError(401, "X_USERINFO_FAILED", "X 用户信息获取失败");
  }
  return {
    provider: "h5-x",
    providerUserId: userJson.data.id,
    appId: clientId,
    nickname: payload.nickname || userJson.data.name || userJson.data.username,
    avatarUrl: payload.avatarUrl || userJson.data.profile_image_url
  };
}

export async function verifyPlatformLogin(provider: PlatformProvider, payload: PlatformLoginPayload): Promise<VerifiedPlatformIdentity> {
  const fallback = devFallback(provider, payload);
  if (fallback) return fallback;

  if (provider === "telegram-tma") return verifyTelegramInitData(payload);
  if (provider === "h5-telegram") return verifyTelegramLoginWidget(payload);
  if (provider === "wechat-miniapp") return verifyWechat(payload);
  if (provider === "alipay-miniapp") return verifyAlipay(payload);
  if (provider === "douyin-miniapp") return verifyDouyin(payload);
  if (provider === "qq-miniapp") return verifyQq(payload);
  if (provider === "h5-google") return verifyGoogle(payload);
  if (provider === "h5-x") return verifyX(payload);

  throw new ApiError(400, "PLATFORM_PROVIDER_UNSUPPORTED", "暂不支持该登录平台");
}
