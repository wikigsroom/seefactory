import { pathToFileURL } from "node:url";

const root = "/opt/seeFactoryMiniApp/backend";
const { connectMongo } = await import(pathToFileURL(`${root}/dist/src/db/mongoose.js`));
const { AppConfigModel } = await import(pathToFileURL(`${root}/dist/src/models/index.js`));

await connectMongo();

const updates = [
  ["home.videoUrl", "/home-bg.mp4"],
  ["home.posterUrl", "/home-bg-poster.jpg"]
];

for (const [key, value] of updates) {
  await AppConfigModel.updateOne(
    { key },
    {
      $set: {
        key,
        value,
        enabled: true,
        deletedAt: null
      },
      $setOnInsert: {
        createdAt: new Date()
      }
    },
    { upsert: true }
  );
}

const rows = await AppConfigModel.find({ key: { $in: updates.map(([key]) => key) } }).lean();
console.log(JSON.stringify(rows.map((row) => ({ key: row.key, value: row.value, enabled: row.enabled })), null, 2));

await AppConfigModel.db.close();
