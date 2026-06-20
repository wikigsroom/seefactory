import type { NextFunction, Request, Response } from "express";
import { nanoid } from "nanoid";

function normalizeHeader(value: string | undefined, maxLength = 80) {
  const normalized = String(value || "").trim().slice(0, maxLength);
  return normalized || undefined;
}

export function requestContext(req: Request, res: Response, next: NextFunction) {
  const requestId = normalizeHeader(req.header("x-request-id"), 80) || nanoid(12);
  res.locals.requestId = requestId;
  res.locals.clientRuntime = normalizeHeader(req.header("x-client-runtime"), 48);
  res.locals.clientVersion = normalizeHeader(req.header("x-client-version"), 64);
  res.locals.adminClientVersion = normalizeHeader(req.header("x-admin-client-version"), 64);
  res.setHeader("x-request-id", requestId);
  next();
}
