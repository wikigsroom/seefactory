import cors from "cors";
import express from "express";
import type { Request, Response } from "express";
import helmet from "helmet";
import morgan from "morgan";
import { env } from "./config/env.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { notFound } from "./middleware/notFound.js";
import { rateLimit } from "./middleware/rateLimit.js";
import { requestContext } from "./middleware/requestContext.js";
import { router } from "./routes/index.js";
import { ok } from "./utils/response.js";

morgan.token("request-id", (_req, res) => String((res as Response).locals.requestId || "-"));
morgan.token("auth-user-id", (req) => (req as Request).auth?.userId || "-");
morgan.token("client-runtime", (_req, res) => String((res as Response).locals.clientRuntime || "-"));
morgan.token("client-version", (_req, res) => String((res as Response).locals.clientVersion || "-"));
morgan.token("admin-client-version", (_req, res) => String((res as Response).locals.adminClientVersion || "-"));

const requestLogFormat = env.NODE_ENV === "production"
  ? ':remote-addr - :auth-user-id [:date[clf]] ":method :url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent" requestId=:request-id runtime=:client-runtime clientVersion=:client-version adminVersion=:admin-client-version duration=:response-time ms'
  : ":method :url :status :response-time ms - :res[content-length] requestId=:request-id user=:auth-user-id runtime=:client-runtime clientVersion=:client-version adminVersion=:admin-client-version";

export function createApp() {
  const app = express();

  app.use(requestContext);
  app.use(helmet());
  app.use(cors({ origin: true, credentials: false }));
  app.use(express.json({ limit: "5mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(morgan(requestLogFormat));

  app.use(env.API_PREFIX, rateLimit({
    scope: "api",
    windowMs: env.RATE_LIMIT_WINDOW_MS,
    max: env.RATE_LIMIT_MAX
  }), router);
  app.get("/health", (_req, res) => {
    ok(res, { status: "ok" });
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
