import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { getDeploymentReadiness } from "../src/services/readiness.service.js";

function outputPathFromArgs() {
  const outIndex = process.argv.findIndex((arg) => arg === "--out" || arg === "-o");
  if (outIndex >= 0 && process.argv[outIndex + 1]) return process.argv[outIndex + 1];
  return process.env.READINESS_EXPORT_PATH || "";
}

async function main() {
  await connectMongo();
  const readiness = await getDeploymentReadiness();
  const json = JSON.stringify(readiness, null, 2);
  const outputPath = outputPathFromArgs();
  if (outputPath) {
    const absolute = resolve(outputPath);
    await mkdir(dirname(absolute), { recursive: true });
    await writeFile(absolute, `${json}\n`, "utf8");
  }
  console.log(json);
  if (readiness.status === "blocked" && process.env.READINESS_EXPORT_FAIL_ON_BLOCKED === "1") {
    process.exitCode = 2;
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => disconnectMongo().catch(() => undefined));
