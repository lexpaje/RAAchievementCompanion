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
    achievements: 42, patches: status === "achievements" ? i % 4 : 0, patchable: s.patchable, made_from: null, error: null,
  };
}).sort((a, b) => a.title.localeCompare(b.title));
const settings = {
  rom_folders: ["D:\\Games"], output_folder: "C:\\Users\\you\\Documents\\Patched games",
  handhelds: [{ name: "Handheld A", path: "F:\\", layout: { preset: "android", root: null, folders: {} } }, { name: "Handheld B", path: "G:\\", layout: { preset: "onion", root: null, folders: {} } }], account: { name: "player", ulid: "" }, setup_done: true,
};
const patch = (n, kind, language, game_title, name) =>
  ({ system: "snes", game_id: n, game_title, md5: `m${n}${language}`, name, url: "", file: `${n}-${name.split(" (")[0].replaceAll(" ", "")}.zip`, kind, language, made: false });
const data = {
  layouts: JSON.parse(readFileSync("crates/core/src/layouts.json", "utf8")),
  games, systems, settings,
  patches: [
    patch(1, "translation", "French", "Amber Trail", "Amber Trail (Europe) (Fr) (v1.1).sfc"),
    patch(1, "translation", "Spanish", "Amber Trail", "Amber Trail (USA) (Es) (v2.0).sfc"),
    patch(2, "bonus", null, "Amber Trail [Subset - Speedrun]", "Amber Trail [Subset - Speedrun].sfc"),
  ],
  hacks: ["Amber Trail: Midnight", "Bramble Knight DX", "Cloud Courier Kaizo", "Ember Isle Redux", "Kite Quest: Storms"].map(
    (title, i) => ({ game_id: 900 + i, title, system: systems[i].id, system_name: systems[i].name, achievements: 20 + i * 13 })),
};

function fakeBackend({ data, first }) {
  const callbacks = {};
  let next = 1, progress = [];
  const snapshot = () => ({
    settings: { ...data.settings, ...(first ? { setup_done: false, rom_folders: [], handhelds: [] } : {}) },
    has_key: !first, systems: data.systems, layouts: data.layouts, games: data.games, problems: [],
  });
  const emit = (payload) => progress.forEach((id) => callbacks[id]?.({ event: "progress", id, payload }));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const commands = {
    "plugin:event|listen": ({ handler }) => (progress.push(handler), handler),
    start: snapshot, scan_games: snapshot, check_patches: () => data.games, stop: () => null,
    patches: () => data.patches, search_hacks: () => data.hacks, connected: () => ["F:\\", null],
    drives: () => [{ path: "F:\\", name: "SD CARD", total: 256e9, free: 101e9, removable: true }],
    unreadable_cards: () => data.blocked ?? [], card_layout: () => null,
    preview: ({ ids }) => ({ free: 101e9, items: ids.map((id, i) => ({ id, title: data.games.find((g) => g.id === id).title,
      folder: "Roms\\snes", size: 4e6, state: i % 9 === 8 ? "same" : i === 3 ? "different" : "new" })) }),
    send: async ({ patch }) => {
      if (patch) await wait(700);
      emit({ task: "copy", done: 60, total: 100 });
      await wait(900);
      return { games: data.games, report: { copied: 1, already_there: 0, kept: [], failed: [], stopped: false } };
    },
  };
  window.__TAURI_INTERNALS__ = {
    invoke: async (name, args) => commands[name]?.(args) ?? null,
    transformCallback: (f) => ((callbacks[next] = f), next++),
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener() {} };
}

const browser = await chromium.launch();
const errors = [];
const open = async (w, h, scheme, first = false) => {
  const page = await browser.newPage({ viewport: { width: w, height: h }, colorScheme: scheme, deviceScaleFactor: 2 });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.addInitScript(fakeBackend, { data, first });
  await page.goto("http://localhost:5173");
  await page.waitForTimeout(500);
  const shot = (name) => page.screenshot({ path: `${out}/${name}.png` });
  return { page, shot };
};

for (const [size, w, h, scheme] of [["desktop", 1120, 760, "light"], ["handheld", 720, 405, "dark"]]) {
  const { page, shot } = await open(w, h, scheme);
  await shot(`${size}-1-games`);
  await page.getByRole("button", { name: /^Amber Trail NES/ }).first().click();
  await page.waitForTimeout(200);
  await page.getByText(/^Play with/).click();
  await page.getByText("emulator list").scrollIntoViewIfNeeded();
  await shot(`${size}-2b-emulators`);
  await page.getByText(/^Play with/).click();
  await page.getByText("French translation").click();
  await shot(`${size}-2-game`);
  await page.getByRole("button", { name: "Send to handheld" }).click();
  await page.waitForTimeout(300);
  await shot(`${size}-3-sending`);
  await page.waitForTimeout(1800);
  await shot(`${size}-4-sent`);
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("button", { name: /^Select all/ }).click();
  await page.getByRole("button", { name: /^Send \d+ to handheld/ }).click();
  await page.waitForTimeout(300);
  await shot(`${size}-5-preview`);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Patches" }).click();
  await page.getByRole("button", { name: "Hacks" }).click();
  await page.waitForTimeout(200);
  await shot(`${size}-6-hacks`);
  await page.getByRole("button", { name: "Settings" }).click();
  await shot(`${size}-7-settings`);
  await page.getByText("Folders on the card").nth(1).click();
  await shot(`${size}-8-folders`);
  await page.getByRole("button", { name: "Add handheld" }).click();
  await page.getByRole("radio").first().check();
  await page.getByLabel("What does it run?").scrollIntoViewIfNeeded();
  await shot(`${size}-9-add-handheld`);
  await page.getByText("Open source licences").click();
  await page.waitForTimeout(200);
  await page.getByText("Open source licences").scrollIntoViewIfNeeded();
  await shot(`${size}-10-about`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  if (wide) errors.push(`${size}: the page scrolls sideways`);
  await page.close();
}
const { shot } = await open(1120, 760, "light", true);
await shot("desktop-0-setup");
await browser.close();
if (errors.length) {
  console.error(errors);
  process.exit(1);
}
