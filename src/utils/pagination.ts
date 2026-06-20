import type { Request } from "express";

export function getPagination(req: Request) {
  const page = Math.max(Number(req.query.page || 1), 1);
  const pageSize = Math.min(Math.max(Number(req.query.pageSize || 20), 1), 100);
  return {
    page,
    pageSize,
    skip: (page - 1) * pageSize
  };
}

export function regexKeyword(keyword?: unknown) {
  if (!keyword || typeof keyword !== "string") {
    return undefined;
  }
  return new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
}
