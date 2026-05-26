const http = require("node:http");
const { spawn } = require("node:child_process");
const electron = require("electron");

const devServerUrl = "http://127.0.0.1:5173/";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function canReachDevServer() {
  return new Promise((resolve) => {
    const request = http.get(devServerUrl, { timeout: 1000 }, (response) => {
      response.resume();
      resolve(response.statusCode >= 200 && response.statusCode < 500);
    });

    request.on("timeout", () => {
      request.destroy();
      resolve(false);
    });

    request.on("error", () => resolve(false));
  });
}

async function waitForDevServer() {
  process.stdout.write("[electron] Waiting for Vite dev server...\n");

  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (await canReachDevServer()) return;
    await sleep(250);
  }

  throw new Error(`Timed out waiting for ${devServerUrl}`);
}

async function main() {
  await waitForDevServer();

  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;

  process.stdout.write("[electron] Launching desktop pet...\n");

  const child = spawn(electron, ["."], {
    stdio: "inherit",
    env,
    windowsHide: false,
  });

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => {
      if (!child.killed) {
        child.kill(signal);
      }
    });
  }

  child.on("close", (code, signal) => {
    if (code === null) {
      process.stderr.write(`[electron] Exited with signal ${signal}\n`);
      process.exit(1);
    }

    process.exit(code);
  });
}

main().catch((error) => {
  process.stderr.write(`[electron] ${error.message}\n`);
  process.exit(1);
});
