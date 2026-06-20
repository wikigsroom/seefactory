import { Router } from "express";
import { ok } from "../utils/response.js";
import { adminRouter } from "./admin.routes.js";
import { userRouter } from "./user.routes.js";

export const router = Router();

router.get("/health", (_req, res) => {
  ok(res, { status: "ok", service: "seeFactory backend" });
});

router.use(userRouter);
router.use("/admin", adminRouter);
