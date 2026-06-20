import type { Request, RequestHandler } from "express";
import { ApiError } from "../utils/apiError.js";

type RateLimitOptions = {
  scope: string;
  windowMs: number;
  max: number;
  key?: (req: Request) => string;
};

type Bucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, Bucket>();

function clientIp(req: Request) {
  const forwarded = req.header("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || req.ip || req.socket.remoteAddress || "unknown";
}

function defaultKey(req: Request) {
  return req.auth?.userId || clientIp(req);
}

function pruneExpired(now: number) {
  if (buckets.size < 1000) return;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

export function rateLimit(options: RateLimitOptions): RequestHandler {
  const windowMs = Math.max(1000, options.windowMs);
  const max = Math.max(1, options.max);

  return (req, res, next) => {
    const now = Date.now();
    pruneExpired(now);
    const identity = options.key?.(req) || defaultKey(req);
    const key = `${options.scope}:${identity}`;
    const bucket = buckets.get(key);
    const current = bucket && bucket.resetAt > now
      ? bucket
      : { count: 0, resetAt: now + windowMs };

    current.count += 1;
    buckets.set(key, current);

    const remaining = Math.max(0, max - current.count);
    const retryAfterSeconds = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
    res.setHeader("x-rate-limit-limit", String(max));
    res.setHeader("x-rate-limit-remaining", String(remaining));
    res.setHeader("x-rate-limit-reset", String(Math.ceil(current.resetAt / 1000)));

    if (current.count > max) {
      res.setHeader("retry-after", String(retryAfterSeconds));
      next(new ApiError(429, "RATE_LIMITED", "请求过于频繁，请稍后再试", {
        action: "retry",
        retryable: true
      }));
      return;
    }

    next();
  };
}
