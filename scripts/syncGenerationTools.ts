import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { syncProviderGenerationTools } from "../src/services/provider-generation-tool-sync.service.js";

async function main() {
  const apply = process.argv.includes("--apply");
  await connectMongo();
  const result = await syncProviderGenerationTools(apply);
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo().catch(() => undefined);
  });
