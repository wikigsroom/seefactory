import type { Request } from "express";
import { AuditLogModel } from "../models/index.js";

const auditSecretKeys = new Set([
  "password",
  "passwordHash",
  "accessTokenEncrypted",
  "refreshTokenEncrypted",
  "sessionKeyEncrypted",
  "apiKeyEncrypted",
  "configEncrypted",
  "privateKey",
  "apiKey",
  "secret",
  "callbackSecret",
  "certificateSerialNo"
]);

function sanitizeForAudit(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForAudit(item));
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (!value || typeof value !== "object") {
    return value;
  }
  const source = typeof (value as any).toJSON === "function" ? (value as any).toJSON() : value;
  return Object.fromEntries(
    Object.entries(source as Record<string, unknown>).map(([key, item]) => {
      if (auditSecretKeys.has(key)) {
        return [key, item === undefined || item === null ? null : "[REDACTED]"];
      }
      return [key, sanitizeForAudit(item)];
    })
  );
}

export async function writeAudit(req: Request, action: string, module: string, targetId?: string, after?: unknown, before?: unknown) {
  await AuditLogModel.create({
    actorId: req.auth?.objectId,
    action,
    module,
    targetId,
    before: sanitizeForAudit(before),
    after: sanitizeForAudit(after),
    ip: req.ip,
    userAgent: req.header("user-agent"),
    requestId: req.res?.locals.requestId,
    clientRuntime: req.res?.locals.clientRuntime,
    clientVersion: req.res?.locals.clientVersion,
    adminClientVersion: req.res?.locals.adminClientVersion
  });
}
