import mongoose from "mongoose";
import { env } from "../config/env.js";
import { migrateGenerationQuoteRetention } from "./generation-quote-retention.js";

export async function connectMongo() {
  mongoose.set("strictQuery", true);
  await mongoose.connect(env.MONGODB_URI);
  await migrateGenerationQuoteRetention();
}

export async function disconnectMongo() {
  await mongoose.disconnect();
}
