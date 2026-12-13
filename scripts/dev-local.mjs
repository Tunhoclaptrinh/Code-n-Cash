/** Local development: replica set -> ready API -> web, with one process lifecycle. */
import { createConnection } from "node:net";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, copyFileSync, chmodSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(
  new URL("../apps/api/package.json", import.meta.url),
);
const { config } = require("dotenv");
if (
  !existsSync(resolve(root, ".env")) &&
  !existsSync(resolve(root, ".env.local"))
) {
  copyFileSync(resolve(root, ".env.example"), resolve(root, ".env"));
  chmodSync(resolve(root, ".env"), 0o600);
}
const local = {};
config({
  path: [resolve(root, ".env.local"), resolve(root, ".env")],
  processEnv: local,
  quiet: true,
});
const settings = { ...local, ...process.env };
const children = new Set();
let stopping = false;
const webRequire = createRequire(
  new URL("../apps/web/package.json", import.meta.url),
);
const tsx = require.resolve("tsx/cli");
const vite = resolve(
  dirname(webRequire.resolve("vite/package.json")),
  "bin/vite.js",
);
function stopChild(child, signal = "SIGTERM") {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try {
    process.platform === "win32"
      ? child.kill(signal)
      : process.kill(-child.pid, signal);
  } catch {
    /* Already stopped. */
  }
}
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) stopChild(child);
  const timer = setTimeout(() => {
    for (const child of children) stopChild(child, "SIGKILL");
    process.exit(code);
  }, 3000);
  Promise.all(
    [...children].map((child) =>
      child.exitCode !== null || child.signalCode !== null
        ? Promise.resolve()
        : new Promise((resolve) => child.once("exit", resolve)),
    ),
  ).then(() => {
    clearTimeout(timer);
    process.exit(code);
  });
}
process.once("SIGINT", () => shutdown(0));
process.once("SIGTERM", () => shutdown(0));
function service(name, env = process.env) {
  const args =
    name === "web"
      ? [vite, "--host", "127.0.0.1", "--port", "5173", "--strictPort"]
      : [tsx, "watch", "src/main.ts"];
  // Direct Node entrypoints keep every watcher in its owned process group. pnpm's
  // script shells create additional groups and otherwise survive a parent shutdown.
  const child = spawn(process.execPath, args, {
    cwd: resolve(root, "apps", name),
    env,
    stdio: "inherit",
    detached: process.platform !== "win32",
  });
  children.add(child);
  child.once("error", (error) => {
    console.error(`[dev] ${name}: ${error.message}`);
    shutdown(1);
  });
  child.once("exit", (code, signal) => {
    if (!stopping) {
      console.error(
        `[dev] ${name} stopped (${code ?? signal}); stopping the development stack.`,
      );
      shutdown(code || 1);
    }
  });
}
async function infrastructure() {
  await new Promise((done, reject) => {
    const child = spawn(
      "docker",
      [
        "compose",
        "-f",
        "infra/compose.yaml",
        "up",
        "-d",
        "--wait",
        "--wait-timeout",
        "60",
      ],
      { cwd: root, stdio: "inherit", detached: process.platform !== "win32" },
    );
    children.add(child);
    child.once("error", reject);
    child.once("exit", (code) =>
      code === 0
        ? done()
        : reject(
            Error(
              "Local MongoDB did not become ready. Check Docker and port 27017.",
            ),
          ),
    );
  });
}
async function checkPort(port) {
  await new Promise((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port });
    socket.once("connect", () => {
      socket.destroy();
      reject(
        Error(
          `Port ${port} is already in use. Stop the existing development process before pnpm dev.`,
        ),
      );
    });
    socket.once("error", (error) =>
      error.code === "ECONNREFUSED" ? resolve() : reject(error),
    );
    socket.setTimeout(1500, () => {
      socket.destroy();
      reject(Error(`Could not check port ${port}`));
    });
  });
}
async function waitApi(port) {
  const deadline = Date.now() + 60000;
  while (!stopping && Date.now() < deadline) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1/health`, {
        signal: AbortSignal.timeout(1500),
      });
      const data = await r.json();
      if (r.ok && (data.data ?? data).storage === "mongo") return;
    } catch {
      /* API has not bound its port yet. */
    }
    await new Promise((done) => setTimeout(done, 250));
  }
  throw Error(
    "API did not become ready within 60 seconds. See the API startup error above.",
  );
}
try {
  if (settings.STORAGE_DRIVER !== "mongo")
    throw Error(
      "Local development requires STORAGE_DRIVER=mongo in .env.local or .env.",
    );
  const uri = new URL(settings.MONGO_URI || "");
  if (
    uri.protocol !== "mongodb:" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(uri.hostname)
  )
    throw Error(
      "pnpm dev uses local MongoDB. Set MONGO_URI to the replica set on 127.0.0.1:27017; remote connections are not started.",
    );
  const port = Number(settings.PORT || settings.API_PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("Invalid API port.");
  await checkPort(port);
  await checkPort(Number(settings.SIGNER_PORT || 3200));
  await checkPort(5173);
  console.log("[dev] Waiting for local MongoDB replica set...");
  await infrastructure();
  service("api");
  // The signer has no dotenv loader; pass the same private local configuration explicitly.
  service("signer", settings);
  await waitApi(port);
  if (!stopping) {
    console.log(
      `[dev] MongoDB and API ready at http://127.0.0.1:${port}; starting web.`,
    );
    service("web");
  }
} catch (error) {
  console.error(`[dev] ${error.message}`);
  shutdown(1);
}
