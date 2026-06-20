import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { previewSeed } from "../src/services/seed.service.js";

async function main() {
  await connectMongo();
  console.log(JSON.stringify(await previewSeed(), null, 2));
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo();
  });
