// Pictures of the real screens, filled with made-up games.
// Usage: npm run dev, then: node tools/screens.mjs <folder>
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const out = process.argv[2] ?? "screens";
const systems = [
  ["nes", "NES"], ["snes", "SNES"], ["gb", "Game Boy"], ["gbc", "Game Boy Color"],
  ["gba", "Game Boy Advance"], ["nds", "Nintendo DS"], ["n64", "Nintendo 64"], ["psx", "PlayStation"],
].map(([id, name]) => ({ id, name, patchable: id !== "psx" }));
const titles = ["Amber Trail", "Bramble Knight", "Cloud Courier", "Dune Racer", "Ember Isle", "Frost Harbor", "Garden Golem",
  "Hollow Lantern", "Iron Sparrow", "Jade Tactics", "Kite Quest", "Lunar Baker", "Moss & Stone", "Night Tram", "Orchard Saga"];
const statuses = ["achievements", "achievements", "no_achievements", "achievements", "other_version", "achievements", "not_recognised"];
const games = Array.from({ length: 712 }, (_, i) => {
  const s = systems[(i * 5) % 8];
  const title = titles[i % 15] + (i < 15 ? "" : ` ${Math.floor(i / 15) + 1}`);
  const status = s.id === "psx" ? "unverified" : statuses[i % 7];
  return {
    id: `g${i}`, title, tags: status === "not_recognised" ? "" : ["(USA)", "(Europe)", "(Japan)"][i % 3],
    system: s.id, system_name: s.name, file: `${title}.zip`, path: `D:\\Games\\${s.id}\\${title}.zip`,
    size: 4e6 + i * 1000, status, by_name: s.id === "psx", game_id: status.startsWith("no") ? null : i + 1,
    achievements: 24 + ((i * 7) % 60), patchable: s.patchable, made_from: null, patch: null, icon: null, error: null,
  };
}).sort((a, b) => a.title.localeCompare(b.title));
const settings = {
  rom_folders: ["D:\\Games"], output_folder: "C:\\Users\\you\\Documents\\Patched games",
  handhelds: [{ name: "Handheld A", path: "F:\\", layout: { preset: "android", root: null, folders: {} } }, { name: "Handheld B", path: "G:\\", layout: { preset: "onion", root: null, folders: {} } }], account: { name: "player", ulid: "" }, setup_done: true,
};
const patch = (n, kind, language, game_title, name) =>
  ({ system: "snes", game_id: n, game_title, md5: `m${n}${language}`, name, url: "", kind, language, made: false });
const data = {
  layouts: JSON.parse(readFileSync("crates/core/src/layouts.json", "utf8")),
  games, systems, settings,
  patches: [
    patch(1, "translation", "French", "Amber Trail", "Amber Trail (Europe) (Fr) (v1.1).sfc"),
    patch(1, "translation", "Spanish", "Amber Trail", "Amber Trail (USA) (Es) (v2.0).sfc"),
    patch(2, "bonus", null, "Amber Trail [Subset - Speedrun]", "Amber Trail [Subset - Speedrun].sfc"),
  ],
  hacks: ["Amber Trail: Midnight", "Bramble Knight DX", "Cloud Courier Kaizo", "Ember Isle Redux", "Kite Quest: Storms", "Violet Harbour Remix"].map(
    (title, i) => ({ game_id: 900 + i, title, system: systems[i].id, system_name: systems[i].name, achievements: 20 + i * 13, icon: null })),
};

function fakeBackend({ data, first, here }) {
  const callbacks = {};
  let next = 1, progress = [];
  const snapshot = () => ({
    settings: { ...data.settings, ...(first ? { setup_done: false, rom_folders: [], handhelds: [] } : {}) },
    has_key: !first, systems: data.systems, layouts: data.layouts, games: data.games, problems: [], here: !!here,
  });
  if (here) {
    let allowed = false;
    window.AndroidDevice = { canReadFiles: () => allowed, askForFiles: () => (allowed = true),
      drives: () => JSON.stringify([{ name: "Internal storage", path: "/storage/emulated/0" }, { name: "SD card", path: "/storage/1A2B-3C4D" }]) };
  }
  const emit = (payload) => progress.forEach((id) => callbacks[id]?.({ event: "progress", id, payload }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const list = (game, earned) => {
    const g = data.games.find((x) => x.game_id === game) ?? { achievements: 20 };
    return Array.from({ length: g.achievements }, (_, i) => ({
      id: game * 1000 + i, title: ["Night Watch", "No Light Needed", "Untouched"][i % 3], points: [5, 10, 25][i % 3], badge: String(i),
      description: ["Reach the clock tower", "Clear the cellar in the dark", "Beat the owl without a hit"][i % 3],
      date: i < earned ? "2026-01-02 10:00:00" : null,
    }));
  };
  const commands = {
    "plugin:event|listen": ({ handler }) => (progress.push(handler), handler),
    start: snapshot, scan_games: snapshot, stop: () => null,
    patches: ({ gameId }) => gameId >= 900 ? [{ ...data.patches[0], kind: "hack", md5: "h", game_id: gameId }] : data.patches, search_hacks: () => data.hacks, connected: () => ["F:\\", null],
    drives: () => [{ path: "F:\\", name: "SD CARD", total: 256e9, free: 101e9, removable: true }],
    unreadable_cards: () => data.blocked ?? [], card_layout: () => null,
    achievements: () => ({ points: 1200, softcore_points: 40, recent: [{ ...list(1, 1)[0], game_id: 1, game_title: "Amber Trail" }], games: data.games.filter((g) => g.game_id && g.status === "achievements")
      .map((g, i) => ({ game_id: g.game_id, title: g.title, icon: "", last: String(9e5 - i), earned: i % 5 === 4 ? g.achievements : (i * 13) % g.achievements, total: g.achievements })) }),
    game_achievements: ({ gameId, earned }) => list(gameId, earned),
    rom_folders: () => [{ root: "/storage/1A2B-3C4D/ROMs", systems: 8 }],
    subfolders: ({ path }) => ["Download", "Music", "ROMs"].map((n) => `${path}/${n}`),
    save_settings: () => null,
    patch_here: async () => {
      emit({ task: "patch", done: 0, total: 0 }), await wait(300), emit({ task: "patch", done: 1, total: 3 }), await wait(700);
      return data.games;
    },
    preview: ({ ids }) => ({ free: 101e9, items: ids.map((id, i) => ({ id, title: data.games.find((g) => g.id === id).title,
      folder: "Roms\\snes", size: 4e6, state: i % 9 === 8 ? "same" : i === 3 ? "different" : "new" })) }),
    send: async ({ patch }) => {
      if (patch) emit({ task: "patch", done: 0, total: 0 }), await wait(300), emit({ task: "patch", done: 1, total: 3 }), await wait(400);
      if (patch?.game_id === 905) throw "This patch needs “Violet Harbour”, which isn't in your ROM folders";
      emit({ task: "copy", done: 60, total: 100 });
      await wait(900);
      return { games: data.games, report: { copied: 1, folder: "Roms/snes", already_there: 0, kept: [], failed: [], stopped: false } };
    },
  };
  window.__TAURI_INTERNALS__ = {
    invoke: async (name, args) => commands[name]?.(args) ?? null,
    convertFileSrc: (path, scheme) => `/${scheme}/${path}`,
    transformCallback: (f) => ((callbacks[next] = f), next++),
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const browser = await chromium.launch();
const errors = [];
const badge = readFileSync("src-tauri/icons/32x32.png");
const open = async (w, h, first = false) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => (console.error(e.message), errors.push(e.message)));
  page.on("console", (m) => m.type() === "error" && (console.error(m.text()), errors.push(m.text())));
  await page.route("**/Badge/*", (r) => r.fulfill({ body: badge, contentType: "image/png" }));
  await page.addInitScript(fakeBackend, { data, first });
  await page.goto("http://localhost:5173");
  await page.waitForTimeout(500);
  const shot = async (name) => {
    await page.screenshot({ path: `${out}/${name}.png` });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(`${name} scrolls sideways`);
  };
  const press = (name) => page.getByRole("button", { name }).first().click();
  return { page, shot, press };
};

for (const [size, w, h] of [["desktop", 1280, 800], ["handheld", 960, 540]]) {
  const { page, shot, press } = await open(w, h);
  await shot(`${size}-01-games`);
  await press(/^Amber Trail NES/);
  await page.waitForTimeout(700);
  await page.getByText("French translation").click();
  await shot(`${size}-02-game`);
  await press("Change emulator");
  await shot(`${size}-03-emulators`);
  await press("Use this one");
  await press(/^Send to/);
  await page.waitForTimeout(900);
  await shot(`${size}-04-sending`);
  await page.waitForTimeout(1500);
  await shot(`${size}-05-sent`);
  await press("OK");
  if (size === "handheld") await press("Back");
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await press(/^Select all/);
  await press(/^Send \d+/);
  await page.waitForTimeout(300);
  await shot(`${size}-06-preview`);
  await page.keyboard.press("Escape");
  await press("Discover");
  await page.waitForTimeout(900);
  await shot(`${size}-07-discover`);
  await press(/Violet Harbour Remix/);
  await page.waitForTimeout(900);
  await press(/^Send to/);
  await page.waitForTimeout(1200);
  await shot(`${size}-08-missing`);
  await press("OK");
  await press("My achievements");
  await page.waitForTimeout(500);
  await shot(`${size}-09-my-achievements`);
  await press("Settings");
  await page.waitForTimeout(200);
  await shot(`${size}-10-settings`);
  for (const [n, name] of [[11, /^ROM folder/], [12, /^Handheld B/], [13, /^Account/], [14, /^Emulators/], [15, /^About/]]) {
    await press(name);
    await page.waitForTimeout(200);
    await shot(`${size}-${n}-${String(name).replace(/\W+/g, "-").slice(1, -1).toLowerCase()}`);
    if (n === 15) {
      await page.getByText("Open source licences").click();
      await page.waitForTimeout(200);
      await page.getByText("Open source licences").click();
    }
    await press("Back to Settings");
  }
  await press(/^New handheld/);
  await shot(`${size}-16-add-handheld`);
  await press("Next");
  await page.waitForTimeout(200);
  await page.locator(".choice").first().click();
  await shot(`${size}-17-its-card`);
  await page.close();

  const intro = await open(w, h, true);
  await intro.shot(`${size}-20-intro`);
  for (const n of [21, 22, 23]) {
    await intro.press(n === 21 ? "Next" : "Skip");
    await intro.page.waitForTimeout(100);
    await intro.shot(`${size}-${n}-intro`);
  }
  await intro.press("Done");
  await intro.page.waitForTimeout(200);
  await intro.shot(`${size}-24-first-look`);
  await intro.page.close();
}

// The app on a handheld, used with its buttons only. Sizes are what Android reports, with the density.
for (const [size, w, h, density] of [["android-wide", 768, 432, 2.5], ["android-small", 427, 320, 1.5], ["android-square", 411, 411, 1.75], ["android-old", 427, 320, 1.5]]) {
  const context = async (first) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    const page = await c.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => (console.error(e.message), errors.push(e.message)));
    await page.route("**/Badge/*", (r) => r.fulfill({ body: badge, contentType: "image/png" }));
    await page.addInitScript(fakeBackend, { data, first, here: true });
    await page.goto("http://localhost:5173");
    // An old browser part, without gaps between boxes in a line.
    if (size === "android-old") await page.evaluate(() => (document.documentElement.classList.add("nogap"), document.head.append(Object.assign(document.createElement("style"), { textContent: "* { column-gap: 0 !important; row-gap: 0 !important }" }))));
    await page.waitForTimeout(500);
    const shot = async (name) => {
      await page.screenshot({ path: `${out}/${size}-${name}.png` });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) errors.push(`${size}-${name} scrolls sideways`);
    };
    const pad = async (...buttons) => {
      for (const b of buttons) await page.evaluate((b) => window.__pad(b), b), await page.waitForTimeout(120);
    };
    const see = async (text) => {
      if (!(await page.getByText(text).first().isVisible().catch(() => false))) errors.push(`${size}: "${text}" isn't there`);
    };
    return { page, shot, pad, see };
  };
  const { page, shot, pad, see } = await context(false);
  await shot("01-games");
  await pad("down", "up", "a");
  await page.waitForTimeout(700);
  await pad("down", "a");
  await shot("02-game");
  await see("French translation");
  await pad("a");
  await page.waitForTimeout(500);
  await see("French translation)");
  await shot("03-patching");
  await page.waitForTimeout(800);
  await shot("04-ready");
  await see("Ready to play");
  await pad("a", "b", "y");
  await shot("05-one-system");
  await pad("r1");
  await page.waitForTimeout(600);
  await shot("06-discover");
  await pad("r1");
  await page.waitForTimeout(500);
  await pad("right");
  await shot("07-my-achievements");
  await pad("r1");
  await page.waitForTimeout(200);
  await shot("08-settings");
  await pad("a");
  await page.waitForTimeout(200);
  await shot("09-settings-page");
  await pad("b");
  await see("Introduction");
  await page.close();

  const start = await context(true);
  await start.shot("20-intro");
  await start.see("Old games, new goals");
  await start.pad("a", "a");
  await start.see("Choose your ROM folder");
  await start.shot("21-permission");
  await start.pad("a");
  await start.page.waitForTimeout(800);
  await start.shot("22-folders");
  await start.see("SD card, ROMs");
  await start.pad("a");
  await start.page.waitForTimeout(500);
  await start.see("Connect your account");
  await start.pad("down", "down", "left");
  await start.shot("23-account");
  await start.pad("a");
  await start.see("Sign in where you play");
  await start.page.close();
}
await browser.close();
if (errors.length) {
  console.error(errors);
  process.exit(1);
}
