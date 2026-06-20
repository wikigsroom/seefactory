import type { Response } from "express";

export function ok(res: Response, data: unknown = null, message = "ok") {
  return res.json({
    success: true,
    code: 0,
    message,
    data,
    requestId: res.locals.requestId
  });
}

export function created(res: Response, data: unknown = null, message = "created") {
  return res.status(201).json({
    success: true,
    code: 0,
    message,
    data,
    requestId: res.locals.requestId
  });
}

export function paged(res: Response, list: unknown[], page: number, pageSize: number, total: number) {
  return ok(res, {
    list,
    page,
    pageSize,
    total,
    hasMore: page * pageSize < total
  });
}
