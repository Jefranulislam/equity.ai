// Builds the app as an SSR/Cloudflare Worker bundle (Targets A, B, C).
// Usage: bun run build:worker
// Uses Bun (the project's only toolchain); no Node.js/npm/npx required.
import { spawnSync } from "node:child_process";

const res = spawnSync("bun", ["x", "vite", "build"], {
  stdio: "inherit",
  shell: process.platform === "win32",
  // Pass the environment explicitly: Bun does not forward later mutations of
  // process.env to child processes.
  env: { ...process.env, BUILD_TARGET: "worker" },
});
process.exit(res.status ?? 1);
