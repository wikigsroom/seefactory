import type { NextFunction, Request, Response } from "express";
import { ZodError } from "zod";
import { ApiError } from "../utils/apiError.js";
import { isProduction } from "../config/env.js";

function defaultAction(statusCode: number) {
  if (statusCode === 401) return "login";
  if (statusCode === 400 || statusCode === 422) return "fix_form";
  if (statusCode >= 500) return "retry";
  return "contact_support";
}

export function errorHandler(error: unknown, req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof ZodError) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of error.issues) {
      fieldErrors[issue.path.join(".")] = issue.message;
    }
    res.status(400).json({
      success: false,
      code: "VALIDATION_ERROR",
      message: "表单信息有误，请检查后再试",
      userMessage: "表单信息有误，请检查后再试",
      fieldErrors,
      retryable: false,
      action: "fix_form",
      requestId: res.locals.requestId
    });
    return;
  }

  if (error instanceof ApiError) {
    res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.userMessage,
      userMessage: error.userMessage,
      fieldErrors: error.fieldErrors,
      retryable: error.retryable ?? false,
      action: error.action || defaultAction(error.statusCode),
      requestId: res.locals.requestId
    });
    return;
  }

  const message = error instanceof Error ? error.message : "未知错误";
  res.status(500).json({
    success: false,
    code: "INTERNAL_ERROR",
    message: "服务暂时不可用，请稍后再试",
    userMessage: "服务暂时不可用，请稍后再试",
    retryable: true,
    action: "retry",
    requestId: res.locals.requestId,
    debug: isProduction ? undefined : message
  });
}
