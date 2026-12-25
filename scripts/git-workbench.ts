import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { worktreeRoot } from "./dev-session.ts";

if (process.platform !== "win32") throw new Error("The OpenIDEA Git launcher targets Windows.");

const command = process.argv[2] ?? "dev";
if (command !== "dev" && command !== "build") throw new Error("Usage: node scripts/git-workbench.ts [dev|build]");
const tauri = join(worktreeRoot, "scripts", "tauri.ts");
const args =
  command === "dev"
    ? ["dev", "--config", "src-tauri/tauri.dev.conf.json"]
    : [
        "build",
        "--no-bundle",
        "--features",
        "git-workbench-portable",
        "--config",
        "src-tauri/tauri.git-workbench.conf.json",
        "--",
        "--no-default-features",
        "--profile",
        "git-workbench-size",
      ];
const result = spawnSync(process.execPath, [tauri, ...args, ...process.argv.slice(3)], {
  cwd: worktreeRoot,
  env: {
    ...process.env,
    OPENIDEA_GIT_WORKBENCH: "1",
    VITE_OPENIDEA_GIT_WORKBENCH: "1",
    CARGO_PROFILE_DEV_DEBUG: process.env.CARGO_PROFILE_DEV_DEBUG ?? "0",
  },
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (command === "build") {
  const output = join(worktreeRoot, "target", "git-workbench");
  mkdirSync(output, { recursive: true });
  const executable = join(output, "OpenIDEA-Git-Slim.exe");
  const source = join(worktreeRoot, "target", "git-workbench-size", "openidea.exe");
  const upx = process.env.OPENIDEA_UPX;
  if (upx) {
    const packed = join(output, `OpenIDEA-Git-Slim.${process.pid}.packed.exe`);
    try {
      for (const args of [
        ["--best", "--lzma", "-o", packed, source],
        ["-t", packed],
      ]) {
        const result = spawnSync(upx, args, { stdio: "inherit", windowsHide: true });
        if (result.error) throw result.error;
        if (result.status !== 0) throw new Error(`UPX exited with status ${result.status}`);
      }
      copyFileSync(packed, executable);
    } finally {
      rmSync(packed, { force: true });
    }
  } else {
    copyFileSync(source, executable);
    spawnSync("compact.exe", ["/c", "/exe:lzx", "/q", executable], { stdio: "inherit", windowsHide: true });
  }
  const properties = join(output, "openidea.properties");
  if (!existsSync(properties)) {
    writeFileSync(
      properties,
      "OPENIDEA_CONFIG_DIR=data\nOPENIDEA_DATA_DIR=data\nOPENIDEA_LOCAL_DATA_DIR=data\nOPENIDEA_LOG_DIR=data\n",
    );
  }
  console.log(executable);
}
