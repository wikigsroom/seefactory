import { Router } from "express";
import { ok } from "../utils/response.js";
import { adminRouter } from "./admin.routes.js";
import { userRouter } from "./user.routes.js";
import { ModelCapabilityModel } from "../models/index.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const router = Router();

router.get("/health", (_req, res) => {
  ok(res, { status: "ok", service: "seeFactory backend" });
});

router.get("/models/capabilities", asyncHandler(async (_req, res) => {
  const list = await ModelCapabilityModel.find({ status: "online", deletedAt: null })
    .select("modelKey name modality capabilityKey nodeType inputModalities outputModalities priceCents pricePoints latencyMs provider providerKey")
    .sort({ modality: 1, priceCents: 1, pricePoints: 1, updatedAt: -1 })
    .lean();
  ok(res, list.map((item: any) => ({
    id: String(item._id || item.id),
    modelKey: item.modelKey,
    name: item.name,
    modality: item.modality,
    capabilityKey: item.capabilityKey,
    nodeType: item.nodeType,
    inputModalities: item.inputModalities || [],
    outputModalities: item.outputModalities || [],
    priceCents: item.priceCents ?? item.pricePoints ?? 0,
    pricePoints: item.pricePoints ?? item.priceCents ?? 0,
    provider: item.provider || item.providerKey,
    providerKey: item.providerKey || item.provider,
    latencyMs: item.latencyMs ?? 0
  })));
}));

router.use(userRouter);
router.use("/admin", adminRouter);
