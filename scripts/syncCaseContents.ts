import "../src/config/env.js";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { syncUnifiedCaseContents } from "../src/services/case-content.service.js";

async function main() {
  await connectMongo();
  const result = await syncUnifiedCaseContents();
  console.log(JSON.stringify({
    ok: true,
    synced: result
  }, null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo();
  });
