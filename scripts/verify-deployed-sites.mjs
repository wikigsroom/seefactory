import { spawnSync } from "node:child_process";

const result = spawnSync("pnpm", ["--dir", "backend", "verify:deployed-sites"], {
  cwd: new URL("..", import.meta.url),
  shell: process.platform === "win32",
  stdio: "inherit"
});

process.exit(result.status ?? 1);
