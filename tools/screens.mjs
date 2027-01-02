// Pictures of the real screens, filled with made-up games.
// Usage: npm run dev, then: node tools/screens.mjs <folder>
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
const { drawnCover, drawnBadge } = await (async () => {
  const { covers, badges } = await import("../ui/src/drawings.ts");
  const svg = (inside, n) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><g style="filter:hue-rotate(${n * 47}deg)">${inside}</g></svg>`;
  const from = (all) => (n) => svg(Object.values(all)[n % Object.keys(all).length], Math.floor(n / Object.keys(all).length));
  return { drawnCover: from(covers), drawnBadge: from(badges) };
})();
const { chromium } = createRequire(import.meta.url)("playwright");

const out = process.argv[2] ?? "screens";
const systems = [
  ["nes", "NES"], ["snes", "SNES"], ["gb", "Game Boy"], ["gbc", "Game Boy Color"],
  ["gba", "Game Boy Advance"], ["nds", "Nintendo DS"], ["n64", "Nintendo 64"], ["psx", "PlayStation"],
].map(([id, name]) => ({ id, name, patchable: id !== "psx" }));
const titles = ["Amber Trail", "Bramble Knight", "Cloud Courier", "Dune Racer", "Ember Isle", "Frost Harbor", "Garden Golem",
  "Hollow Lantern: The Long Road to the Clockwork Harbour", "Iron Sparrow", "Jade Tactics", "Kite Quest", "Lunar Baker", "Moss & Stone", "Night Tram", "Orchard Saga"];
const statuses = ["achievements", "achievements", "no_achievements", "achievements", "other_version", "achievements", "not_recognised"];
const games = Array.from({ length: 712 }, (_, i) => {
  const s = systems[(i * 5) % 8];
  const title = titles[i % 15] + (i < 15 ? "" : ` ${Math.floor(i / 15) + 1}`);
  const status = s.id === "psx" ? "unverified" : statuses[i % 7];
  return {
    id: `g${i}`, title, tags: status === "not_recognised" ? "" : ["(USA)", "(Europe)", "(Japan)"][i % 3],
    system: s.id, system_name: s.name, file: `${title}.zip`, path: `D:\\Games\\${s.id}\\${title}.zip`,
    size: 4e6 + i * 1000, status, by_name: s.id === "psx", game_id: status.startsWith("no") ? null : i + 1,
    achievements: status === "no_achievements" || status === "not_recognised" ? 0 : 24 + ((i * 7) % 60), patchable: s.patchable, made_from: null, ours: false, original: null, offer: null, patch: null, icon: i % 11 === 10 ? null : `/Images/${i % 15}.png`, error: null,
  };
}).sort((a, b) => a.title.localeCompare(b.title));
const settings = {
  rom_folders: ["D:\\Games"],
  handhelds: [{ name: "Handheld A", path: "F:\\", layout: { preset: "android", root: null, folders: {} } }, { name: "Handheld B", path: "G:\\", layout: { preset: "onion", root: null, folders: {} } }], account: { name: "player", ulid: "" }, setup_done: true,
};
const offers = [];
const offer = (g, kind, name, title = g.title) => offers.push({
  system: g.system, game_id: kind === "translation" || kind === "improvement" || kind === "other" ? g.game_id : 9000 + offers.length, original: g.game_id, from: g.title,
  title, name, kind, achievements: 20 + ((offers.length * 13) % 60), points: 400, icon: `/Images/${(offers.length + 7) % 15}.png`, file: `${g.system}/${kind}/${offers.length}.zip`,
});
const can = games.filter((g) => g.patchable && g.game_id);
offer(can[0], "improvement", "Widescreen"), offer(can[0], "translation", "French"), offer(can[0], "translation", "Spanish"), offer(can[0], "subset", "Speedrun", "Amber Trail: Speedrun"), offer(can[0], "hack", "Amber Trail: Midnight", "Amber Trail: Midnight");
offer(can[1], "improvement", "Reduced flashing"), offer(can[2], "translation", "English"), offer(can[3], "subset", "No damage"), offer(can[4], "other", "DX");
for (let i = 0; i < 70; i++) offer(can[5], "hack", `${can[5].title.split(":")[0]}: Remix ${i + 1}`, `${can[5].title.split(":")[0]}: Remix ${i + 1}`);
for (let i = 6; i < 60; i += 2) offer(can[i], ["hack", "translation", "improvement"][i % 3], ["Redux", "German", "Bug fixes"][i % 3], i % 3 ? can[i].title : `${can[i].title} Redux`);
for (let i = 0; i < 900; i++) offers.push({ ...offers[4], original: null, from: "Violet Harbour", title: `Violet Harbour Remix ${i + 1}`, name: `Remix ${i + 1}`, game_id: 20000 + i, file: `x/${i}.zip` });
// Subsets that newer emulators load without a patch. One game has nothing else, one isn't the version they
// accept, and one has its copy already.
const bare = (status) => can.slice(10).find((g) => g.status === status && !offers.some((o) => o.original === g.game_id));
const [alone, refused] = [bare("achievements"), bare("other_version")];
for (const [g, name, included] of [[can[0], "Bonus", "bonus"], [can[0], "Low level", "challenge"], [alone, "Bonus", "bonus"], [refused, "Other way", "bonus"], [can[9], "Bonus", "bonus"]])
  offer(g, "subset", name, `${g.title}: ${name}`), (offers.at(-1).included = included);
// Copies made before, two of them from one game.
const copy = (o) => {
  const from = games.find((g) => g.game_id === o.original);
  return { ...from, id: `made-${o.file}`, title: o.title, tags: "", file: `${o.title}.zip`, game_id: o.game_id, achievements: o.achievements, status: "achievements", made_from: from.title, ours: true, original: from.id, offer: o.file, patch: `${o.title} v1.2 (by Someone)`, file: `${o.title}.zip` };
};
games.push(...offers.filter((o) => o.original === can[8].game_id || o.original === can[9].game_id || o.name === "Remix 3" && o.original || o.name === "Remix 4" && o.original).map(copy));
// A file that the user had already.
const theirs = games.find((g) => g.made_from && g.title.endsWith("Remix 4")) ?? games.find((g) => g.made_from);
theirs.ours = false;
// From a server, because a test browser can't stand in for one in a window that a page opened.
const pictures = createServer((ask, answer) => {
  const n = Number(/(\d+)\.png/.exec(ask.url)?.[1] ?? 0);
  answer.setHeader("content-type", "image/svg+xml");
  answer.end(ask.url.includes("Badge") ? drawnBadge(n) : drawnCover(n));
}).listen(0);
const at = `http://localhost:${pictures.address().port}`;
const data = {
  pictures: at,
  layouts: JSON.parse(readFileSync("crates/core/src/layouts.json", "utf8")),
  games, systems, settings, offers,
  emulators: [
    { name: "RetroArch", folder: "D:\\Emulators\\RetroArch", achievements: true, signed_in: true, hardcore: true, systems: ["nes", "snes", "gb", "gbc", "gba", "n64"] },
    { name: "RASnes9x", folder: "D:\\Emulators\\RASnes9x", achievements: null, signed_in: true, hardcore: false, systems: null },
    { name: "RAProject64", folder: "C:\\Program Files\\RAProject64", achievements: null, signed_in: false, hardcore: null, systems: null },
    { name: "SkyEmu", folder: "D:\\Emulators\\SkyEmu", achievements: null, signed_in: null, hardcore: null, systems: null },
  ],
};

// Made-up series, with one game that the user has in each.
data.popular = { problem: null, series: ["Amber", "Bramble", "Cloud"], games: [] };
for (let i = 0; i < 160; i++) {
  const from = can[i % 5 ? 30 + i : i / 5];
  const name = data.popular.series[i % 4] ?? "Dune";
  data.popular.games.push({ id: i % 5 ? 50000 + i : from.game_id, system: from.system, series: i % 4 < 3 ? [name] : [], title: i % 9 === 4 ? `${name} Version ${i} / ${name} Other Version ${i}` : `${name} Tale ${i + 1}`,
    icon: `/Images/${i % 15}.png`, players: Math.round(61000 / (1 + i / 6)), achievements: 20 + (i % 50), points: 400 });
}

function fakeBackend({ data, first, here }) {
  const callbacks = {};
  let next = 1, progress = [];
  const snapshot = () => ({
    settings: { ...data.settings, ...(first ? { setup_done: false, rom_folders: [], handhelds: [] } : {}) },
    has_key: !first, systems: data.systems, layouts: data.layouts, games: data.games, problems: [], here: !!here, version: "0.1.0", sent: { "Handheld A": data.games.slice(0, 9).map((g) => g.id) },
  });
  if (here) {
    let allowed = false;
    window.AndroidDevice = { canReadFiles: () => allowed, askForFiles: () => (allowed = true),
      drives: () => JSON.stringify([{ name: "Internal storage", path: "/storage/emulated/0" }, { name: "SD card", path: "/storage/1A2B-3C4D" }]),
      hasSecond: () => here === "duo", typing: () => {},
      // Android shows the window at this size, in its own pixels.
      second: (on) => here === "duo" && setTimeout(() => (on ? window.__second.open(1240, 1080) : window.__second.close())),
      installed: () => JSON.stringify({ "com.retroarch.aarch64": "1.22.2", "it.dbtecno.pizzaboypro": "6.1" }), askForCores: () => {}, cores: () => "", install: () => "signature" };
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
    offers: () => data.offers, popular_games: () => data.popular,
    // As with a new account, the counts arrive one system after the other.
    players: async ({ games }) => (await wait(50), { next: null, players: Object.fromEntries(games.filter((g) => g % 7).map((g) => [g, Math.round(48000 / (1 + (g % 90)))])) }), find_emulators: () => data.emulators, connected: () => ["F:\\", null],
    drives: () => [{ path: "F:\\", name: "SD CARD", total: 256e9, free: 101e9, removable: true }],
    unreadable_cards: () => data.blocked ?? [], card_layout: () => null,
    achievements: () => ({ points: 1200, softcore_points: 40, recent: list(1, 5).slice(0, 5).map((a) => ({ ...a, game_id: 1, game_title: "Amber Trail" })), games: data.games.filter((g) => g.game_id && g.status === "achievements")
      .map((g, i) => ({ game_id: g.game_id, title: g.title, system_name: g.system_name, icon: g.icon ?? "", award: i % 2 ? "mastered" : "completed", last: `2026-01-0${1 + (i % 9)}T10:00:00+00:00`, earned: i % 5 === 4 ? g.achievements : (i * 13) % g.achievements, total: g.achievements })) }),
    game_achievements: ({ gameId, earned }) => list(gameId, earned),
    rom_folders: () => [{ root: "/storage/1A2B-3C4D/ROMs", systems: 8 }],
    subfolders: ({ path }) => ["Download", "Music", "ROMs"].map((n) => `${path}/${n}`),
    save_settings: () => null,
    find_update: async () => (await wait(150), window.__newer ?? null),
    get_update: async () => {
      emit({ task: "update", done: 0, total: 1 }), await wait(200), emit({ task: "update", done: 60, total: 100 }), await wait(700);
      if (!here) throw "The download is damaged. Try again";
      return "/update/Tassei.apk";
    },
    patch_here: async ({ offer }) => {
      emit({ task: "patch", done: 0, total: 0 }), await wait(300), emit({ task: "patch", done: 1, total: 2 }), await wait(700);
      return [make(offer), data.games];
    },
    "plugin:opener|open_url": ({ url }) => void (window.__opened = url),
    "plugin:opener|reveal_item_in_dir": ({ paths }) => void (window.__revealed = paths),
    remove_copy: ({ id }) => ((data.games = data.games.filter((g) => g.id !== id)), snapshot()),
    preview: ({ ids }) => ({ free: 101e9, items: ids.map((id, i) => ({ id, title: data.games.find((g) => g.id === id).title,
      folder: "Roms\\snes", size: 4e6, state: i % 9 === 8 ? "same" : i === 3 ? "different" : "new" })) }),
    send: async ({ offer, ids }) => {
      if (offer) emit({ task: "patch", done: 0, total: 0 }), await wait(300), emit({ task: "patch", done: 1, total: 2 }), await wait(400);
      if (offer?.name === "Speedrun") throw "This patch needs “Amber Trail (Japan)”, which isn't in your ROM folders";
      emit({ task: "copy", done: 60, total: 100 });
      await wait(900);
      if (offer?.name === "French") throw "There isn't enough free space on the card";
      const made = offer ? make(offer) : null;
      return { games: data.games, made, sent: { "Handheld A": [...ids, made] }, report: { copied: made ? 1 : ids.length, folder: "Roms/snes", already_there: 0, kept: [], failed: [], stopped: false, there: [] } };
    },
  };
  const make = (o) => {
    const from = data.games.find((g) => g.game_id === o.original);
    data.games = [...data.games, { ...from, id: `made-${o.file}`, title: o.title, tags: "", file: `${o.title}.zip`, game_id: o.game_id, achievements: o.achievements, status: "achievements", made_from: from.title, ours: true, original: from.id, offer: o.file, patch: o.title }];
    return `made-${o.file}`;
  };
  window.__TAURI_INTERNALS__ = {
    invoke: async (name, args) => commands[name]?.(args) ?? null,
    convertFileSrc: (path) => `${data.pictures}/${path}`,
    transformCallback: (f) => ((callbacks[next] = f), next++),
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const browser = await chromium.launch();
const errors = [];
const open = async (w, h, first = false) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => (console.error(e.message), errors.push(e.message)));
  page.on("console", (m) => m.type() === "error" && (console.error(m.text()), errors.push(m.text())));
  await page.addInitScript(fakeBackend, { data, first });
  await page.goto("http://localhost:5173");
  await page.waitForTimeout(500);
  const shot = async (name) => {
    await page.screenshot({ path: `${out}/${name}.png` });
    if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)) errors.push(`${name} scrolls sideways`);
    for (const t of await crossed(page)) errors.push(`${name}: "${t}" runs into a progress bar`);
    if (await undated(page)) errors.push(`${name}: shows "Invalid Date"`);
  };
  const press = (name) => page.getByRole("button", { name }).first().click();
  return { page, shot, press };
};

/** A newer version comes out, and the window comes back. */
const release = async (page, back = true) => {
  await page.evaluate((back) => {
    window.__newer = { version: "0.2.0", size: 27e6, page: "https://github.com/lexpaje/Tassei/releases/tag/v0.2.0" };
    if (back) dispatchEvent(new Event("focus"));
  }, back);
  await page.waitForTimeout(400);
};

/** A date in a form that the app can't read. */
const undated = (page) => page.getByText("Invalid Date").count();

/** Text that shows on top of a progress bar. */
const crossed = (page) => page.evaluate(() => {
  const found = [];
  const seen = (e, r) => {
    let { left, top, right, bottom } = r;
    for (let p = e; p && p !== document.body; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue;
      const b = p.getBoundingClientRect();
      left = Math.max(left, b.left), right = Math.min(right, b.right), top = Math.max(top, b.top), bottom = Math.min(bottom, b.bottom);
    }
    return { left, top, right, bottom };
  };
  const bars = [...document.querySelectorAll(".bar, .prog")].map((e) => [e, seen(e, e.getBoundingClientRect())]);
  const walk = document.createTreeWalker(document.getElementById("root"), NodeFilter.SHOW_TEXT);
  while (bars.length && walk.nextNode()) {
    const text = walk.currentNode, range = document.createRange();
    range.selectNodeContents(text);
    for (const r of range.getClientRects()) {
      const t = seen(text.parentElement, r);
      for (const [bar, b] of bars)
        if (!bar.contains(text) && Math.min(t.right, b.right) - Math.max(t.left, b.left) > 1 && Math.min(t.bottom, b.bottom) - Math.max(t.top, b.top) > 1) found.push(text.data.slice(0, 30));
    }
  }
  return found;
});

const only = process.argv[3];
// A copy leaves "Can be patched" once it is made, and must still be shown.
if (!only || only === "windows") {
  const { page, press } = await open(1280, 800);
  await page.locator(".chips button", { hasText: "Can be patched" }).first().click();
  await page.locator(".row", { hasText: can[1].title }).first().click();
  await page.getByRole("radio", { name: /flashing/ }).click();
  await press(/^Patch a copy/);
  await press("Show my new copy");
  await page.waitForTimeout(500);
  if (!(await page.getByText("Remove this copy").isVisible()) || !(await page.locator(".row.on.kid").isVisible())) errors.push("The new copy isn't shown when the list is filtered");
  await page.close();
}
// Narrow windows, where the filters and the search once ran into each other.
if (!only || only === "widths") {
  const { page, press } = await open(1280, 800);
  const check = async (tab) => {
    for (const w of [760, 860, 939, 940, 1000, 1093, 1140, 1199, 1200, 1280]) {
      await page.setViewportSize({ width: w, height: 680 });
      await page.waitForTimeout(120);
      const wrong = await page.evaluate(() => {
        const boxes = [...document.querySelectorAll(".left nav > button, .chips > button, .tools .seek, .tools .popper > button, .tools > button")].map((e) => [e.textContent.trim() || "Search", e.getBoundingClientRect(), e.scrollWidth > e.clientWidth + 1]);
        const end = document.querySelector(".left").getBoundingClientRect().right;
        return boxes.flatMap(([name, a, cut], i) => [
          ...(cut || a.right > end + 1 || (name === "Search" && a.width < 80) ? [`"${name}" doesn't fit`] : []),
          ...boxes.slice(i + 1).filter(([, b]) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1).map(([other]) => `"${name}" runs into "${other}"`),
        ]);
      });
      errors.push(...wrong.map((x) => `${tab} at ${w} wide: ${x}`));
    }
  };
  await check("Games");
  await press("Discover");
  await page.waitForTimeout(400);
  await check("Discover");
  await press(/^Hacks/);
  await page.waitForTimeout(600);
  // Those the user can make, in the order of the list.
  const players = await page.evaluate(() => [...document.querySelectorAll(".row .ach small")].map((e) => Number(e.textContent.replace(/\D/g, ""))));
  if (players.length < 3 || players.some((n, i) => i && n > players[i - 1])) errors.push(`The hacks with the most players don't come first: ${players}`);
  await press("My achievements");
  await page.waitForTimeout(600);
  if (!(await page.locator(".shelf button small").first().textContent())?.trim()) errors.push("A finished game has no name");
  const name = page.locator(".pg").nth(1);
  const title = await name.locator("b").textContent();
  await name.click();
  if ((await page.locator(".page h1").textContent()) !== title) errors.push("The name of a game in My achievements doesn't open it");
  await press("Show the game");
  await page.waitForTimeout(300);
  if ((await page.locator(".row.on .nm b").textContent()) !== title) errors.push("Show the game shows another one");
  await page.close();
}
for (const [size, w, h] of [["windows", 1280, 800], ["windows-small", 1000, 640], ["windows-narrow", 760, 520], ["windows-large", 1920, 1080]].filter(([s]) => !only || only === s)) {
  const { page, shot, press } = await open(w, h);
  const row = (name) => page.locator(".row", { hasText: name }).first().click();
  const solo = w < 940;
  const back = async () => solo && press("Back");
  await page.waitForTimeout(600);
  await shot(`${size}-01-games`);
  await row(/^Amber Trail/);
  await page.waitForTimeout(700);
  await shot(`${size}-02a-folded`);
  await press(/^Hacks/);
  await page.getByText("Amber Trail: Midnight").last().click();
  await shot(`${size}-02-game`);
  await press(/^Hacks/);
  if (!(await page.getByRole("button", { name: /^Hacks.*Chosen: Amber Trail: Midnight/ }).count())) errors.push(`${size}: a closed kind doesn't name the chosen version`);
  await press(/^On this computer/);
  await shot(`${size}-03-emulator`);
  await press("Back");
  await press(/^Patch a copy/);
  await page.waitForTimeout(500);
  await shot(`${size}-04-patching`);
  await page.waitForTimeout(1700);
  await shot(`${size}-05-ready`);
  await press("Open its folder");
  if (!(await page.evaluate(() => window.__revealed))) errors.push(`${size}: the folder didn't open`);
  await press("Show my new copy");
  await page.waitForTimeout(700);
  await shot(`${size}-06-copy`);
  await press("Remove this copy");
  await shot(`${size}-07-remove`);
  await press("Remove the copy");
  await page.waitForTimeout(300);
  await row(/^Amber Trail/);
  await press(/^Translations/);
  await page.getByRole("radio", { name: /French/ }).click();
  await press(/^Patch a copy/);
  await page.waitForTimeout(2000);
  await shot(`${size}-08-full`);
  await press("Close");
  await press(/^Subsets that need no patch/);
  await page.getByRole("radio", { name: /Low level/ }).click();
  await page.waitForTimeout(300);
  await shot(`${size}-08b-no-patch-needed`);
  await press(/^Subsets(?! that)/);
  await page.getByRole("radio", { name: /Speedrun/ }).click();
  await press(/^Patch a copy/);
  await page.waitForTimeout(1200);
  await shot(`${size}-09-wrong`);
  await press("Back to the game");
  await page.locator(".strip").click();
  await shot(`${size}-10-achievements`);
  await press("Back");
  await back();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await row("Amber Trail 11"), await row("Amber Trail 12"), await row("Amber Trail 13");
  await page.waitForTimeout(500);
  await shot(`${size}-11-select`);
  if (solo) await press(/selected, continue/);
  await press(/^Send \d+/);
  await page.waitForTimeout(1500);
  await press("Back to my games");
  await back();
  await page.getByLabel("Search your games").fill("harbour");
  await page.waitForTimeout(300);
  await shot(`${size}-12-search`);
  await page.getByLabel("Search your games").fill("xyz");
  await page.waitForTimeout(300);
  await shot(`${size}-13-nothing`);
  await press("Show all games");
  await press(/^Can be patched/);
  await press(/^Improvement/);
  await page.waitForTimeout(200);
  await shot(`${size}-26-one-kind`);
  await press(/^All \d/);
  await press(/Improvement\s*Hack/);
  await shot(`${size}-27-kinds`);
  await press("Back");
  await row(/^Amber Trail 16/);
  await page.waitForTimeout(500);
  await shot(`${size}-28-many-hacks`);
  await press("Show all 70");
  if ((await page.locator(".fold .opt").count()) !== 70) errors.push(`${size}: "Show all" doesn't show every hack`);
  await back();
  await press("Discover");
  await page.waitForTimeout(900);
  await shot(`${size}-14-discover`);
  await press(/^Translations?/);
  await page.waitForTimeout(200);
  await shot(`${size}-15-translations`);
  await press(/^Hacks?/);
  await page.waitForTimeout(200);
  await row(/Hack of/);
  await page.waitForTimeout(600);
  await shot(`${size}-15b-hacks`);
  if (!(await page.getByText("Players so far").count())) errors.push(`${size}: a hack doesn't show its players`);
  await back();
  await press("Popular");
  await page.waitForTimeout(400);
  await shot(`${size}-40-popular`);
  await press("By system");
  await page.waitForTimeout(300);
  await shot(`${size}-41-popular-systems`);
  await row(/Tale 1/);
  await page.waitForTimeout(600);
  await shot(`${size}-42-popular-game`);
  await back();
  await press("My achievements");
  await page.waitForTimeout(900);
  await shot(`${size}-16-my-achievements`);
  await page.locator(".shelf button").first().click();
  await page.waitForTimeout(600);
  await shot(`${size}-17-finished`);
  await back();
  await press("Settings");
  await page.waitForTimeout(200);
  await shot(`${size}-18-settings`);
  for (const [n, name] of [[19, /^Handheld A/], [20, /^RetroAchievements account/], [21, /^Emulators/], [22, /^About/], [23, /^Add a handheld/]]) {
    await row(name);
    await page.waitForTimeout(200);
    await shot(`${size}-${n}-${String(name).replace(/\W+/g, "-").slice(1, -1).toLowerCase()}`);
    if (n === 21) {
      await press(/^RetroArch/);
      await shot(`${size}-21b-retroarch`);
      await press("Back");
    }
    if (n < 23) await back();
  }
  await press("Next");
  await page.waitForTimeout(300);
  await page.locator(".opt").first().click();
  await shot(`${size}-24-its-card`);
  await back(), await back();
  await row(/^Report a problem/);
  await shot(`${size}-25-report`);
  await press("Open the form");
  const opened = await page.evaluate(() => window.__opened);
  if (opened !== "https://github.com/lexpaje/Tassei/issues/new?template=problem.yml&version=0.1.0&system=Windows") errors.push(`${size}: the form for a problem opens as ${opened}`);
  await back();
  await row(/^Updates/);
  await shot(`${size}-50-no-update`);
  await release(page);
  await shot(`${size}-51-update`);
  await press("Update to 0.2");
  await page.waitForTimeout(500);
  await shot(`${size}-52-updating`);
  await page.waitForTimeout(700);
  await shot(`${size}-53-damaged`);
  await back();
  await press("Games");
  await shot(`${size}-54-update-line`);
  await press("Later");
  if (await page.getByText("is available").count()) errors.push(`${size}: "Later" didn't put the update off`);
  await page.close();

  const intro = await open(w, h, true);
  for (const n of [1, 2, 3, 4, 5]) {
    await intro.shot(`${size}-3${n}-intro`);
    await intro.press(["Next", "Skip", "Next", "Do this later", "Done"][n - 1]);
    await intro.page.waitForTimeout(100);
  }
  await intro.page.waitForTimeout(200);
  await intro.shot(`${size}-36-first-look`);
  await intro.page.close();
}

/** What only happens with two screens: the focus crosses over, touch leads the way, and one screen can go away. */
async function twoScreens({ page, other, pad }) {
  const check = (ok, what) => ok || errors.push(`android-duo: ${what}`);
  const at = (p) => p.evaluate(() => document.querySelector("[data-at]")?.textContent ?? "");
  await pad("l1", "l1", "l1", "l1");
  await page.waitForTimeout(500);
  await pad("right");
  check((await at(other)) && !(await at(page)), "right doesn't go to the page");
  await pad("left");
  check((await at(page)) && !(await at(other)), "left doesn't go back to the list");
  // The first game has several versions.
  await page.locator(".rows").evaluate((e) => (e.scrollTop = 0));
  await page.waitForTimeout(200);
  await page.locator(".row").first().tap();
  // Touch on the page, then go on with the buttons from there.
  await other.locator(".fh[aria-expanded=false]").last().tap();
  await page.waitForTimeout(150);
  const opt = other.getByRole("radio").last();
  await opt.tap();
  await page.waitForTimeout(150);
  check((await opt.getAttribute("aria-checked")) === "true", "touch doesn't choose a version");
  const rows = await page.locator(".row.on").textContent();
  await pad("down");
  check((await at(other)) && rows === (await page.locator(".row.on").textContent()), "after a touch the buttons work on the other screen");
  await pad("b");
  await page.locator(".row").nth(2).tap();
  await page.waitForTimeout(300);
  check((await other.locator("h1").textContent()) === (await page.locator(".row.on .nm b").textContent()), "a touched game doesn't open on the second screen");
  // The screen goes away: the page comes back beside the list.
  await page.evaluate(() => window.__second.close());
  await page.waitForTimeout(300);
  check(await page.locator(".left").isVisible(), "the list is gone without the second screen");
  await pad("a");
  check(await page.locator(".page").isVisible(), "the page didn't come back to the first screen");
  await pad("b");
  const back = page.waitForEvent("popup");
  await page.evaluate(() => window.__second.open(1240, 1080));
  const again = await back;
  await page.waitForTimeout(600);
  check((await again.locator(".page").count()) === 1 && !(await page.locator(".page").count()), "the second screen doesn't come back");
}

// Subsets without a patch: not offered, still there for older emulators, and a copy made before stays.
if (!only || only === "subsets") {
  const { page, press, shot } = await open(1280, 800);
  const see = async (ok, what) => (await ok) || errors.push(`subsets: ${what}`);
  const find = async (title) => {
    await page.getByLabel("Search your games").fill(title);
    await page.waitForTimeout(400);
  };
  await find(alone.title);
  await page.locator(".row").getByText(alone.title, { exact: true }).first().click();
  await press(/^Subsets that need no patch/);
  await page.waitForTimeout(300);
  await shot("subsets-only");
  await see(page.getByRole("button", { name: /^Send to/ }).first().isVisible(), "the original can't be sent");
  await find(can[9].title);
  await page.locator(".row", { hasText: `${can[9].title}: Bonus` }).first().click();
  await see(page.getByText("Remove this copy").isVisible(), "a copy made before can't be removed");
  await shot("subsets-copy");
  await find(theirs.title);
  await page.locator(".row.kid", { hasText: theirs.title }).first().click();
  await see(page.getByText("Tassei deletes only files").isVisible(), "the user's own file has no explanation");
  await see(page.getByText("Remove this copy").isHidden(), "the user's own file can be removed");
  await shot("own-file");
  await press("Discover");
  for (const [name, offered] of [["Speedrun", 1], ["Low level", 0], ["Other way", 1]]) {
    await page.getByLabel("Search patches").fill(name);
    await page.waitForTimeout(400);
    if ((await page.locator(".row", { hasText: name }).count()) !== offered) errors.push(`subsets: Discover ${offered ? "misses" : "offers"} ${name}`);
  }
  await page.close();
}

// The app on a handheld, used with its buttons only. Sizes are what Android reports, with the density.
for (const [size, w, h, density] of [["android-duo", 768, 432, 2.5], ["android-wide", 768, 432, 2.5], ["android-small", 427, 320, 1.5], ["android-square", 411, 411, 1.75], ["android-duo-one", 827, 720, 1.5], ["android-old", 427, 320, 1.5]].filter(([s]) => !only || only === s)) {
  const context = async (first) => {
    const c = await browser.newContext({ viewport: { width: w, height: h }, screen: { width: w, height: h }, deviceScaleFactor: density, isMobile: true, hasTouch: true });
    const page = await c.newPage();
    page.setDefaultTimeout(5000);
    page.on("pageerror", (e) => (console.error(e.message), errors.push(e.message)));
    await page.addInitScript(fakeBackend, { data, first, here: size === "android-duo" ? "duo" : true });
    // Old browser parts refuse these selectors, and the whole screen fails with them.
    if (size === "android-old")
      await page.addInitScript(() => {
        // They also don't lay out what is in a button in columns.
        const plain = new CSSStyleSheet();
        plain.replaceSync("button.probe, button.row, button.opt, button.fh, button.made, button.cl, button.er, button.pg, .pop button { display: block !important }");
        document.adoptedStyleSheets = [plain];
        for (const [on, name] of [[Element, "matches"], [Element, "closest"], ...[Element, Document].flatMap((c) => [[c, "querySelector"], [c, "querySelectorAll"]])]) {
          const real = on.prototype[name];
          on.prototype[name] = function (s) {
            if (/:(is|has|where)\(|:not\([^)]*[ ,>+~]/.test(s)) throw new SyntaxError(`'${s}' is not a valid selector on old browsers`);
            return real.call(this, s);
          };
        }
      });
    const opens = size === "android-duo" && page.waitForEvent("popup");
    await page.goto("http://localhost:5173");
    const other = opens && (await opens);
    if (other) {
      other.setDefaultTimeout(5000);
      other.on("pageerror", (e) => (console.error(e.message), errors.push(e.message)));
      await other.setViewportSize({ width: 708, height: 617 });
    }
    // An old browser part, without gaps between boxes in a line.
    if (size === "android-old") await page.evaluate(() => (document.documentElement.classList.add("nogap")));
    await page.waitForTimeout(500);
    const shot = async (name) => {
      if (size === "android-old")
        for (const loose of await page.evaluate(() =>
          [...document.querySelectorAll("#root *")].flatMap((e) => {
            const s = getComputedStyle(e);
            if (s.display !== "flex" || s.columnGap === "normal") return [];
            e.style.gap = "0";
            // The margins that stand in for gaps can't be put on bare text.
            return e.children.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) ? [`${e.className || e.tagName} "${e.textContent.slice(0, 30)}"`] : [];
          }),
        ))
          errors.push(`${name}: text without a box in ${loose}`);
      if (other) await page.bringToFront();
      await page.screenshot({ path: `${out}/${size}-${name}.png` });
      if (other) await other.bringToFront(), await other.screenshot({ path: `${out}/${size}-${name}-page.png`, timeout: 5000 }), await page.bringToFront();
      for (const p of other ? [page, other] : [page]) {
        if (await p.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) errors.push(`${size}-${name} scrolls sideways`);
        for (const t of await crossed(p)) errors.push(`${size}-${name}: "${t}" runs into a progress bar`);
        if (await undated(p)) errors.push(`${size}-${name}: shows "Invalid Date"`);
      }
    };
    const pad = async (...buttons) => {
      for (const b of buttons) await page.evaluate((b) => window.__pad(b), b), await page.waitForTimeout(120);
    };
    const see = async (text) => {
      const there = async (p) => p.getByText(text).first().isVisible().catch(() => false);
      if (!(await there(page)) && !(other && (await there(other)))) errors.push(`${size}: "${text}" isn't there`);
    };
    return { page, other, shot, pad, see };
  };
  const { page, other, shot, pad, see } = await context(false);
  const solo = size !== "android-wide" && size !== "android-duo";
  await shot("01-games");
  await pad("a");
  await page.waitForTimeout(700);
  await shot("02-game");
  await see("Widescreen");
  await pad("down", "down", "down", "down");
  await shot("03-chosen");
  // The heading of a kind opens and closes with A, and keeps the focus.
  const fold = () => (other || page).evaluate(() => { const e = document.activeElement.closest(".fh") ?? document.querySelector(".fh[data-at]"); return e && `${e.getAttribute("aria-expanded")} ${document.querySelectorAll(".fold .opt").length}`; });
  for (let i = 0; i < 5 && !(await fold()); i++) await pad("up");
  const before = await fold();
  await pad("a");
  const after = await fold();
  await shot("03a-other-fold");
  await pad("a");
  if (!before || !after || before === after || (await fold()) !== before) errors.push(`${size}: A doesn't open and close a kind (${before}, ${after}, ${await fold()})`);
  await pad("x");
  await shot("04-emulator");
  await see("No permission");
  await pad("b", "y");
  await page.waitForTimeout(700);
  await shot("05-achievements");
  await pad("b", "a");
  await page.waitForTimeout(400);
  await shot("06-patching");
  await page.waitForTimeout(1200);
  await shot("07-ready");
  await see("Your copy is ready");
  await pad("a");
  await page.waitForTimeout(700);
  await shot("08-copy");
  await see("Copy made from");
  await pad("b");
  await shot("09-in-the-list");
  await pad("r2", "r2");
  await shot("10-next-letter");
  await pad("y");
  await shot("11-show");
  await see("Nearly finished");
  await pad("b", "a");
  await page.waitForTimeout(300);
  if (await page.getByText("Nearly finished").count()) errors.push(`${size}: the "Show" page came back`);
  await pad("b", "x");
  await shot("12-search");
  await pad("b", "r1");
  await page.waitForTimeout(600);
  await shot("13-discover");
  await pad("a");
  await page.waitForTimeout(600);
  await shot("14-hack");
  if (solo) await pad("b");
  if (!solo) await pad("b");
  await pad("y", "down", "down", "a", "b");
  await page.waitForTimeout(300);
  await shot("14b-hacks");
  await see(/^[\d,]+ players$/);
  if (await page.evaluate(() => [...document.querySelectorAll(".row .ach small")].some((e) => e.scrollWidth > e.clientWidth))) errors.push(`${size}: the players of a hack don't fit`);
  await pad("a");
  await page.waitForTimeout(600);
  await shot("14c-hack");
  await see("Players so far");
  await pad("b");
  await pad("r1");
  await page.waitForTimeout(400);
  await shot("40-popular");
  await see("Amber Tale 1");
  await pad("down", "a");
  await page.waitForTimeout(600);
  await shot("41-popular-game");
  await see("Players so far");
  await pad("b", "y");
  await shot("42-popular-show");
  await see("All series");
  await pad("down", "a");
  await see("All systems");
  await pad("b");
  await page.waitForTimeout(200);
  await shot("43-popular-systems");
  await pad("r1");
  await page.waitForTimeout(900);
  await shot("15-my-achievements");
  await pad("down", "down", "right");
  await shot("16-a-badge");
  await pad("r1");
  await page.waitForTimeout(200);
  await shot("17-settings");
  await pad("down", "down", "a");
  await page.waitForTimeout(200);
  await shot("18-emulators");
  await see("Pizza Boy C");
  await see("PokéDaisy");
  await pad("a");
  await shot("19-retroarch");
  await see("Emulator not updated");
  await pad("down", "down");
  await shot("20-retroarch-down");
  await pad("b", "b");
  await see("Introduction");
  // With two screens there is a row more, for the second one.
  await pad(...(other ? ["down"] : []), "down", "down", "down", "a");
  await see("There is no newer version");
  await release(page, false);
  // The same buttons as in tools/try-on-android.sh.
  await pad("a");
  await page.waitForTimeout(700);
  await shot("50-update");
  await see("Android asks you before");
  await pad("a");
  await page.waitForTimeout(1300);
  await see("signed with another key");
  // Again, with the same button.
  await pad("a");
  await page.waitForTimeout(1300);
  await shot("51-signature");
  await see("signed with another key");
  await pad("b");
  await pad("down", "a");
  await see("You need a free GitHub account");
  await shot("53-report");
  await pad("a");
  const opened = await page.evaluate(() => window.__opened);
  if (!opened?.endsWith("?template=problem.yml&version=0.1.0&system=Android")) errors.push(`${size}: the form for a problem opens as ${opened}`);
  await pad("b");
  await pad("r1");
  await page.waitForTimeout(300);
  await shot("52-update-line");
  if (other) await pad("l1"), await twoScreens({ page, other, pad });
  await page.close();

  const subsets = await context(false);
  await subsets.page.getByText("Amber Trail", { exact: true }).first().tap();
  await subsets.page.waitForTimeout(400);
  await (subsets.other || subsets.page).getByRole("button", { name: /^Subsets that need no patch/ }).tap();
  await subsets.page.waitForTimeout(400);
  await subsets.see("Low level");
  await subsets.shot("30-no-patch-needed");
  await subsets.page.close();
  const start = await context(true);
  await start.shot("31-intro");
  await start.see("What RetroAchievements is");
  await start.pad("a", "a");
  await start.see("Let Tassei see your games");
  await start.shot("32-permission");
  await start.pad("a");
  await start.page.waitForTimeout(800);
  await start.shot("33-folders");
  await start.see("SD card, ROMs");
  await start.pad("a");
  await start.page.waitForTimeout(500);
  await start.see("How patching works");
  await start.shot("34-copy");
  await start.pad("a");
  await start.see("Connect your account");
  await start.shot("35-account");
  if (size === "android-duo") {
    // The keys go to the first screen, and the text to the field on the second.
    const check = (ok, what) => ok || errors.push(`android-duo: ${what}`);
    const fields = start.other.locator("input");
    await fields.nth(0).tap();
    await start.page.bringToFront();
    await start.page.keyboard.type("lantern");
    check((await fields.nth(0).inputValue()) === "lantern", "typing doesn't reach the second screen");
    await fields.nth(1).tap();
    await start.page.keyboard.type("secret");
    check((await fields.nth(1).inputValue()) === "secret" && (await fields.nth(0).inputValue()) === "lantern", "the second field gets the wrong text");
    check(!(await start.other.locator(".go").isDisabled()), "the button doesn't notice the text");
    await start.pad("b");
    await start.see("How patching works");
    check(!(await start.page.evaluate(() => document.activeElement.matches(".scribe"))), "the keyboard stays after B");
    await start.pad("a");
    await start.see("Connect your account");
  }
  await start.pad("x");
  await start.see("Sign in to your emulator");
  await start.shot("36-emulator");
  await start.page.close();
}
await browser.close();
pictures.close();
if (errors.length) {
  console.error(errors);
  process.exit(1);
}
