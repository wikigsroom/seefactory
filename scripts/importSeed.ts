import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { importSeed } from "../src/services/seed.service.js";

async function readAgreementTemplate() {
  const path = resolve(process.cwd(), "..", "docs", "协议文本.md");
  try {
    return await readFile(path, "utf8");
  } catch {
    return "# seeFactory 协议文本\n\n默认协议正文请在 Admin 后台编辑。";
  }
}

async function main() {
  await connectMongo();
  const result = await importSeed(await readAgreementTemplate());
  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo();
  });
