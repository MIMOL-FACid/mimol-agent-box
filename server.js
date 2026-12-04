#!/usr/bin/env node
/**
 * MIMol agent box runtime — satisfies Maritime's container contract:
 *   1. long-lived server on 0.0.0.0:$PORT (PORT injected; 8080 collides
 *      with the VM port forwarder and crash-loops boot)
 *   2. GET  /health -> 2xx, fast, side-effect-free
 *   3. POST /chat   -> reply within 30s with plain text
 *
 * Also runs idempotent first-boot setup asynchronously so /health answers
 * immediately: localhost in /etc/hosts (the VM's file is empty), /data
 * dirs, and the Playwright browser download onto /data.
 *
 * Zero dependencies: plain node http. Launched by `CMD ["node", ...]`.
 */
const http = require("http");
const fs = require("fs");
const { spawn } = require("child_process");

const PORT = Number(process.env.PORT || 18789);
const ENV_VERSION = process.env.MIMOL_ENV_VERSION || "unknown";

function firstBoot() {
  // The VM's /etc/hosts is empty — localhost must resolve or Vite/Next/
  // anything using the loopback name fails with ENOTFOUND.
  try {
    const hosts = fs.readFileSync("/etc/hosts", "utf8");
    if (!hosts.includes("localhost")) {
      fs.appendFileSync("/etc/hosts", "127.0.0.1 localhost\n");
    }
  } catch { /* not root or missing — non-fatal */ }

  try {
    for (const dir of ["/data/tmp", "/data/work", "/data/.mimol"]) {
      fs.mkdirSync(dir, { recursive: true });
    }
  } catch { /* non-fatal */ }

  // Browser download + system libs: minutes of work, must not block the
  // contract endpoints. Marker makes it run once per disk.
  const marker = "/data/.mimol/playwright-ready";
  try {
    if (!fs.existsSync(marker)) {
      const child = spawn("/opt/mimol/bin/mimol-firstboot", [], {
        detached: true,
        stdio: "ignore",
      });
      child.unref();
    }
  } catch { /* non-fatal: boxes still exec fine without a browser */ }
}

function readBody(req) {
  return new Promise((resolve) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size <= 256 * 1024) chunks.push(c); // chat messages are small
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", () => resolve(""));
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    // Fast, side-effect-free by contract: report, never do work here.
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, env: ENV_VERSION, box: "mimol" }));
    return;
  }

  if (req.method === "POST" && req.url === "/chat") {
    await readBody(req); // drain; MIMol drives this box via exec, not chat
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end(
      `MIMol workspace ready (environment ${ENV_VERSION}). ` +
      "Delegate work through MIMol — tasks run here over exec with your files kept on /data."
    );
    return;
  }

  res.writeHead(404, { "content-type": "text/plain" });
  res.end("not found");
});

firstBoot();
server.listen(PORT, "0.0.0.0", () => {
  console.log(`mimol box listening on :${PORT} (env ${ENV_VERSION})`);
});
