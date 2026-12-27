// WorkBench quits by itself once its last tab closes, and not before.
import { chromium } from "playwright";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { python } from "./python.mjs";
const home = mkdtempSync(tmpdir() + "/wb-");
const spare = createServer().listen(0, "127.0.0.1");
await once(spare, "listening");
const { port } = spare.address();
spare.close();
const url = `http://127.0.0.1:${port}/`;
let server;
async function start(limit, grace) {
  server = spawn(
    python,
    [
      "-c",
      `import backend.launcher as launch
from backend.core import presence
from pathlib import Path
import socket, sys
presence.LIMIT=float(sys.argv[3])
presence.GRACE=float(sys.argv[4])
presence.STEP=0.1
launch.HOME=Path(sys.argv[1])
def bind():
    sock=socket.socket()
    if sys.platform!="win32": sock.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1)
    sock.bind(("127.0.0.1",int(sys.argv[2])))
    sock.listen()
    return sock
launch.bind=bind
original=launch.create
launch.create=lambda port,shutdown:original(port,home=launch.HOME,shutdown=shutdown)
launch.browse=lambda port:None
launch.main()`,
      home,
      port,
      limit,
      grace,
    ],
    { cwd: "..", stdio: ["ignore", "pipe", "inherit"] },
  );
  await once(server.stdout, "data");
}
async function quits() {
  if (server.exitCode === null)
    await Promise.race([once(server, "exit"), sleep(8000)]);
  assert.equal(server.exitCode, 0);
}
let browser;
try {
  // Both waits are shorter than the page's own polling, so only the connection counts.
  await start(2.5, 2);
  browser = await chromium.launch({ channel: "chrome" });
  const context = await browser.newContext();
  context.setDefaultTimeout(5000);
  const open = async () => {
    const page = await context.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "Settings", exact: true }).waitFor();
    return page;
  };
  // Browsers allow six connections per site, so tabs must share one.
  const tabs = [];
  for (let i = 0; i < 8; i++) tabs.push(await open());
  await sleep(4000);
  assert.equal(server.exitCode, null);
  const last = tabs.pop();
  for (const tab of tabs) await tab.close();
  await sleep(4000);
  assert.equal(server.exitCode, null);
  await last.reload();
  await sleep(4000);
  assert.equal(server.exitCode, null);
  await last.close();
  await quits();
  console.log("stays for open tabs and quits after the last one");

  await start(600, 1.5);
  const stale = await open();
  await stale.getByRole("button", { name: "Settings", exact: true }).click();
  stale.on("dialog", (d) => d.accept());
  await stale
    .getByRole("button", { name: "Quit WorkBench", exact: true })
    .click();
  await stale.getByText("WorkBench has stopped").waitFor();
  await quits();
  await start(600, 1.5);
  const next = await open();
  await sleep(4000);
  assert.equal(server.exitCode, null);
  await stale.close();
  await next.close();
  await quits();
  console.log("a tab left from before quitting does not break the next start");

  await start(600, 1.5);
  const lost = await open();
  // A crash drops the page without a goodbye, like unloading a background tab.
  const crashed = lost.waitForEvent("crash");
  const devtools = await context.newCDPSession(lost);
  devtools.send("Page.crash").catch(() => {});
  await crashed;
  await sleep(4000);
  assert.equal(server.exitCode, null);
  await (await open()).close();
  await quits();
  console.log("a tab the browser unloaded does not count as closed");
} finally {
  await browser?.close();
  if (server.exitCode === null) server.kill();
  rmSync(home, { recursive: true, force: true, maxRetries: 20 });
}
