import type { Request, Response } from "express";

export function notFound(req: Request, res: Response) {
  res.status(404).json({
    success: false,
    code: "NOT_FOUND",
    message: "接口不存在",
    userMessage: "接口不存在",
    retryable: false,
    action: "contact_support",
    requestId: res.locals.requestId
  });
}
