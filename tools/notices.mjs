// Collects the licence notices of everything built into the app, for "Open source licences" in
// Settings. Runs before every build, so the Windows and Android apps both carry the file.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const wanted = /^(licen[cs]e|copying|copyright|notice|unlicense)/i;
const code = /\.(rs|c|h|js|ts|py|json|toml|html)$/i;
function notices(dir, depth = 0) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.isDirectory()) {
      if (wanted.test(e.name)) return readdirSync(path, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(path, f.name));
      return depth < 3 && !/^(node_modules|tests?|examples|benches|\..*)$/.test(e.name) ? notices(path, depth + 1) : [];
    }
    return wanted.test(e.name) && !code.test(e.name) ? [path] : [];
  });
}
const read = (files) => files.map((f) => readFileSync(f, "utf8").replace(/\r\n/g, "\n").trim()).filter(Boolean);

const parts = [];
const add = (name, licence, source, texts) => parts.push({ name, licence, source, texts: [...new Set(texts)] });

const root = "crates/core/vendor/rcheevos";
add("rcheevos", "MIT", "https://github.com/RetroAchievements/rcheevos", read(notices(root)));

// Texts for parts that are published without one, copied from their makers.
const kept = (name) => read([`tools/notices/${name}.txt`]);
add("Rust standard library", "MIT OR Apache-2.0", "https://github.com/rust-lang/rust", kept("rust"));
add("Microsoft WebView2 loader", "BSD-3-Clause", "https://www.nuget.org/packages/Microsoft.Web.WebView2", kept("webview2-sdk"));

// Rust: everything the app links on the systems it is built for.
const crates = new Map();
for (const target of ["x86_64-pc-windows-msvc", "aarch64-linux-android"]) {
  const args = ["metadata", "--format-version", "1", "--locked", "--filter-platform", target];
  const meta = JSON.parse(execFileSync("cargo", args, { maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] }));
  const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
  const queue = meta.workspace_members.slice();
  const linked = new Set(queue);
  for (const id of queue)
    for (const d of nodes.get(id).deps)
      if (d.dep_kinds.some((k) => k.kind === null) && !linked.has(d.pkg)) linked.add(d.pkg), queue.push(d.pkg);
  meta.packages.filter((p) => linked.has(p.id) && p.source).forEach((p) => crates.set(p.id, p));
}
for (const p of crates.values()) {
  const own = read(notices(dirname(p.manifest_path)));
  const file = /^(ndk|webview2-com)/.exec(p.name)?.[0] ?? p.name;
  const texts = own.length || !existsSync(`tools/notices/${file}.txt`) ? own : kept(file);
  add(`${p.name} ${p.version}`, p.license ?? "see below", p.repository ?? `https://crates.io/crates/${p.name}`, texts);
}

// JavaScript: the packages the screens are built from.
const seen = new Set();
const visit = (name) => {
  const dir = join("node_modules", name);
  if (seen.has(name) || !existsSync(dir)) return;
  seen.add(name);
  const p = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  add(`${name} ${p.version}`, p.license ?? "see below", `https://www.npmjs.com/package/${name}`, read(notices(dir)));
  Object.keys(p.dependencies ?? {}).forEach(visit);
};
Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies).forEach(visit);

parts.sort((a, b) => a.name.localeCompare(b.name, "en"));
// The same text is printed once, with every part it belongs to.
const texts = new Map();
for (const p of parts) for (const t of p.texts) texts.set(t, [...(texts.get(t) ?? []), p.name]);
const line = "-".repeat(72);
const out = [
  "RAAchievementCompanion contains the open source software below.",
  "The licence texts follow the list. Source code is at the address beside each name.",
  "",
  ...parts.map((p) => `${p.name}  [${p.licence}]  ${p.source}`),
  "",
  ...[...texts].flatMap(([text, names]) => [line, names.join(", "), line, "", text, ""]),
];
mkdirSync("ui/public", { recursive: true });
writeFileSync("ui/public/licences.txt", out.join("\n"));
const silent = parts.filter((p) => !p.texts.length).map((p) => p.name);
if (silent.length) throw new Error(`No licence text for: ${silent.join(", ")}`);
console.log(`Licence notices: ${parts.length} parts`);
