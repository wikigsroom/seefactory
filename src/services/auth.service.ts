import { Types } from "mongoose";
import { nanoid } from "nanoid";
import { AuthIdentityModel, AuthSessionModel, UserModel } from "../models/index.js";
import { hashPassword, verifyPassword } from "../utils/password.js";
import { ApiError } from "../utils/apiError.js";
import { signAccessToken, signRefreshToken, verifyRefreshToken } from "../utils/tokens.js";
import { env } from "../config/env.js";
import { bindInviteCodeToUser } from "./agent.service.js";
import { grantNewUserCredits } from "./credit.service.js";

function refreshTtlMs() {
  const value = env.JWT_REFRESH_EXPIRES_IN.trim();
  const match = value.match(/^(\d+)([smhd])$/);
  if (!match) return 30 * 24 * 60 * 60 * 1000;
  const amount = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000
  };
  return amount * multipliers[unit];
}

async function issueAuthResponse(user: any, session?: any) {
  if (!user) {
    throw new ApiError(404, "USER_NOT_FOUND", "用户不存在");
  }
  const refreshTokenId = nanoid(32);
  const activeSession = session || await AuthSessionModel.create({
    userId: user._id,
    role: user.role,
    refreshTokenId,
    expiresAt: new Date(Date.now() + refreshTtlMs()),
    lastUsedAt: new Date()
  });

  if (session) {
    activeSession.refreshTokenId = refreshTokenId;
    activeSession.lastUsedAt = new Date();
    activeSession.expiresAt = new Date(Date.now() + refreshTtlMs());
    await activeSession.save();
  }

  const basePayload = {
    sub: user._id.toString(),
    role: user.role as "user" | "super_admin",
    sid: activeSession._id.toString()
  };
  return {
    accessToken: signAccessToken(basePayload),
    refreshToken: signRefreshToken({ ...basePayload, jti: refreshTokenId }),
    user
  };
}

export async function loginByProvider(options: {
  provider: string;
  providerUserId: string;
  appId?: string;
  nickname?: string;
  avatarUrl?: string;
  inviteCode?: string;
}) {
  const appId = options.appId || "default";
  const identity = await AuthIdentityModel.findOne({
    provider: options.provider,
    providerUserId: options.providerUserId,
    appId
  });

  if (identity) {
    const user = await UserModel.findById(identity.userId);
    if (!user || user.status !== "active" || user.deletedAt) {
      throw new ApiError(403, "ACCOUNT_DISABLED", "账号不可用，请联系客服");
    }
    user.lastLoginAt = new Date();
    await user.save();
    return { ...(await issueAuthResponse(user)), isNewUser: false };
  }

  const user = await UserModel.create({
    role: "user",
    nickname: options.nickname || "seeFactory 用户",
    avatarUrl: options.avatarUrl || "",
    status: "active",
    lastLoginAt: new Date()
  });

  const createdIdentity = await AuthIdentityModel.create({
    userId: user._id,
    provider: options.provider,
    providerUserId: options.providerUserId,
    appId,
    nickname: options.nickname,
    avatarUrl: options.avatarUrl
  });

  user.primaryIdentityId = createdIdentity._id;
  await user.save();
  await grantNewUserCredits(user._id);
  const inviteRelation = await bindInviteCodeToUser({
    userId: user._id,
    inviteCode: options.inviteCode
  });

  return { ...(await issueAuthResponse(user)), isNewUser: true, inviteRelation };
}

export async function createSuperAdmin(options: {
  account: string;
  password: string;
  nickname: string;
}) {
  const existingAdmin = await UserModel.exists({ role: "super_admin", deletedAt: null });
  if (existingAdmin) {
    throw new ApiError(409, "SUPER_ADMIN_EXISTS", "超级管理员已存在");
  }

  const passwordHash = await hashPassword(options.password);
  return UserModel.create({
    role: "super_admin",
    account: options.account,
    email: options.account.includes("@") ? options.account : undefined,
    nickname: options.nickname,
    passwordHash,
    status: "active"
  });
}

export async function loginAdmin(account: string, password: string) {
  const user = await UserModel.findOne({
    $or: [{ account }, { email: account }],
    role: "super_admin",
    deletedAt: null
  });
  if (!user?.passwordHash) {
    throw new ApiError(401, "LOGIN_FAILED", "账号或密码错误", { action: "fix_form" });
  }
  const matched = await verifyPassword(password, user.passwordHash);
  if (!matched) {
    throw new ApiError(401, "LOGIN_FAILED", "账号或密码错误", { action: "fix_form" });
  }
  user.lastLoginAt = new Date();
  await user.save();
  return issueAuthResponse(user);
}

export async function requireUser(id: string | Types.ObjectId) {
  const user = await UserModel.findById(id);
  if (!user || user.deletedAt || user.status !== "active") {
    throw new ApiError(401, "USER_INVALID", "登录状态不可用，请重新登录", { action: "login" });
  }
  return user;
}

export async function refreshAuthSession(refreshToken: string) {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw new ApiError(401, "REFRESH_TOKEN_INVALID", "登录状态已失效，请重新登录", { action: "login" });
  }

  if (!payload.sid || !payload.jti) {
    throw new ApiError(401, "REFRESH_TOKEN_INVALID", "登录状态已失效，请重新登录", { action: "login" });
  }

  const session = await AuthSessionModel.findById(payload.sid);
  if (!session || session.revokedAt || session.deletedAt || session.refreshTokenId !== payload.jti || session.expiresAt <= new Date()) {
    throw new ApiError(401, "REFRESH_TOKEN_REVOKED", "登录状态已失效，请重新登录", { action: "login" });
  }

  const user = await requireUser(payload.sub);
  return issueAuthResponse(user, session);
}

export async function revokeAuthSession(options: {
  refreshToken?: string;
  sessionId?: string;
}) {
  let sessionId = options.sessionId;
  if (options.refreshToken) {
    try {
      const payload = verifyRefreshToken(options.refreshToken);
      sessionId ||= payload.sid;
    } catch {
      return false;
    }
  }
  if (!sessionId) return false;
  await AuthSessionModel.updateOne(
    { _id: sessionId, revokedAt: { $exists: false } },
    { revokedAt: new Date() }
  );
  return true;
}
