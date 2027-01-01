// Updates the app for real on Windows: an app that was built to ask this script for updates finds a
// new version, and is told to install it. Only for the build server, as it changes the app's settings.
// Usage: node tools/try-update.mjs config > <file>, for the settings to build that app with,
//   then: node tools/try-update.mjs <app built with them and TASSEI_TEST_UPDATES=http://127.0.0.1:8123> <new app>
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.argv[2] === "config") {
  // The page of this build can be reached from outside, so that this script can press its buttons.
  const { app } = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const windows = app.windows.map((w) => ({ ...w, additionalBrowserArgs: "--remote-debugging-port=9222" }));
  console.log(JSON.stringify({ app: { windows } }));
  process.exit(0);
}
if (!process.env.CI) throw new Error("This changes the app's settings on this computer");
const [asks, next] = process.argv.slice(2);
const body = readFileSync(next);
const sum = (data) => createHash("sha256").update(data).digest("hex");
const base = "http://127.0.0.1:8123";
createServer((request, response) => {
  console.log("asked for", request.url);
  if (request.url === "/new.exe") return response.end(body);
  const asset = { name: "tassei-portable.exe", size: body.length, digest: `sha256:${sum(body)}`, browser_download_url: `${base}/new.exe` };
  response.end(JSON.stringify({ tag_name: "v9.9.9", html_url: base, assets: [asset] }));
}).listen(8123, "127.0.0.1");

const settings = join(process.env.LOCALAPPDATA, "io.github.lexpaje.tassei");
mkdirSync(settings, { recursive: true });
writeFileSync(join(settings, "settings.json"), JSON.stringify({ setup_done: true }));
// An app that was open here before may have asked GitHub, and that answer is kept for a day.
rmSync(join(settings, "cache", "update.json"), { force: true });
const app = join(mkdtempSync(join(tmpdir(), "tassei-")), "tassei-portable.exe");
copyFileSync(asks, app);
if (sum(readFileSync(app)) === sum(body)) throw new Error("Both apps are the same file");
spawn(app, { stdio: "ignore" });

let text;
const until = async (what, test) => {
  let why = "";
  for (let i = 0; i < 60; i++) {
    const found = await Promise.resolve().then(test).catch((e) => ((why = e.cause ?? e), null));
    if (found) return console.log("ok:", what), found;
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error("MISSING:", what, why, "\nOn the screen:", await text?.());
  process.exit(1);
};
const page = await until("the page can be reached", async () => (await (await fetch("http://127.0.0.1:9222/json")).json()).find((p) => p.type === "page"));
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((open, fail) => ((socket.onopen = open), (socket.onerror = fail)));
let id = 0;
const ask = (expression) =>
  new Promise((done) => {
    const mine = ++id;
    socket.addEventListener("message", ({ data }) => JSON.parse(data).id === mine && done(JSON.parse(data).result?.result?.value));
    socket.send(JSON.stringify({ id: mine, method: "Runtime.evaluate", params: { expression } }));
    setTimeout(done, 5000, null);
  });
text = () => ask("document.body.innerText");
const press = (name) => ask(`(() => { const b = [...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(name)}); b?.click(); return !!b; })()`);
await until("the new version is announced", () => press("Show"));
await until("it can be installed", () => press("Update to 9.9.9"));
await until("the new version is in place", () => sum(readFileSync(app)) === sum(body));
// The new version removes the old one once it is open.
await until("the new version opened, and the old one is gone", () => !existsSync(`${app}.old`) && !existsSync(`${app}.new`));
const running = execFileSync("powershell", ["-NoProfile", "-Command", "(Get-Process tassei-portable).Path"], { encoding: "utf8" }).trim().split(/\r?\n/);
if (running.length !== 1 || running[0].toLowerCase().split("\\").pop() !== "tassei-portable.exe") throw new Error(`Running now: ${running}`);
console.log("ok: one app is open");
execFileSync("taskkill", ["/IM", "tassei-portable.exe", "/F"]);
process.exit(0);
