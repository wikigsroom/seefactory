import { env } from "../src/config/env.js";
import { connectMongo, disconnectMongo } from "../src/db/mongoose.js";
import { createSuperAdmin } from "../src/services/auth.service.js";

async function main() {
  if (!env.SUPER_ADMIN_PASSWORD) {
    throw new Error("SUPER_ADMIN_PASSWORD is required");
  }

  await connectMongo();
  const admin = await createSuperAdmin({
    account: env.SUPER_ADMIN_ACCOUNT,
    password: env.SUPER_ADMIN_PASSWORD,
    nickname: env.SUPER_ADMIN_NICKNAME
  });
  console.log(`Created super_admin: ${admin.account || admin.email}`);
}

main()
  .catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectMongo();
  });
