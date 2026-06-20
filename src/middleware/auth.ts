import type { NextFunction, Request, Response } from "express";
import { Types } from "mongoose";
import { ApiError } from "../utils/apiError.js";
import { verifyAccessToken, type TokenPayload } from "../utils/tokens.js";
import { AuthSessionModel, UserModel } from "../models/index.js";

function readBearerToken(req: Request) {
  const auth = req.header("authorization");
  if (!auth?.startsWith("Bearer ")) {
    return undefined;
  }
  return auth.slice("Bearer ".length).trim();
}

function loginError(code: string, message = "登录状态已失效，请重新登录") {
  return new ApiError(401, code, message, { action: "login" });
}

function authContextFromPayload(payload: TokenPayload) {
  if (!payload.sub || !Types.ObjectId.isValid(payload.sub)) {
    throw loginError("TOKEN_INVALID");
  }
  if (!payload.sid || !Types.ObjectId.isValid(payload.sid)) {
    throw loginError("SESSION_INVALID");
  }
  return {
    userId: payload.sub,
    role: payload.role,
    objectId: new Types.ObjectId(payload.sub),
    sessionId: payload.sid
  };
}

async function validateAccessSession(payload: TokenPayload) {
  const context = authContextFromPayload(payload);
  const sessionObjectId = new Types.ObjectId(context.sessionId);
  const now = new Date();
  const [session, user] = await Promise.all([
    AuthSessionModel.findOne({
      _id: sessionObjectId,
      userId: context.objectId,
      deletedAt: null
    }).select("role revokedAt expiresAt").lean(),
    UserModel.findOne({
      _id: context.objectId,
      status: "active",
      deletedAt: null
    }).select("role status").lean()
  ]) as [
    { role?: string; revokedAt?: Date | null; expiresAt?: Date | null } | null,
    { role?: string; status?: string } | null
  ];

  if (!session || session.revokedAt || !session.expiresAt || session.expiresAt <= now) {
    throw loginError("SESSION_INVALID");
  }
  if (session.role !== context.role) {
    throw loginError("SESSION_ROLE_MISMATCH");
  }
  if (!user) {
    throw loginError("USER_INVALID", "账号不可用，请重新登录");
  }
  if (user.role !== context.role) {
    throw loginError("USER_ROLE_MISMATCH", "账号权限已变化，请重新登录");
  }
  return context;
}

export function optionalAuth(req: Request, res: Response, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyAccessToken(token);
    validateAccessSession(payload)
      .then((auth) => {
        req.auth = auth;
        next();
      })
      .catch(() => {
        next();
      });
  } catch {
    // Optional auth never blocks public browsing surfaces.
    next();
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = readBearerToken(req);
  if (!token) {
    next(new ApiError(401, "AUTH_REQUIRED", "请先登录", { action: "login" }));
    return;
  }

  let payload: TokenPayload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    next(loginError("TOKEN_INVALID"));
    return;
  }

  validateAccessSession(payload)
    .then((auth) => {
      req.auth = auth;
      next();
    })
    .catch(next);
}

export function requireAdmin(req: Request, res: Response, next: NextFunction) {
  requireAuth(req, res, (error?: unknown) => {
    if (error) {
      next(error);
      return;
    }
    if (req.auth?.role !== "super_admin") {
      next(new ApiError(403, "ADMIN_REQUIRED", "无权访问管理后台"));
      return;
    }
    next();
  });
}
