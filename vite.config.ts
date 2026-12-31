import react from "@vitejs/plugin-react";
import type { Rule, Root } from "postcss";
import { defineConfig } from "vite";

/** Repeats every gap between flex boxes as margins, used where the page has the class "nogap" (see device.tsx). */
const gaps = {
  postcssPlugin: "gaps",
  OnceExit(root: Root) {
    const flex = new Set<string>(), column = new Set<string>(), wrap = new Set<string>();
    const found: [Rule, string][] = [];
    root.walkRules((rule) => {
      rule.each((d) => {
        if (d.type !== "decl") return;
        if (d.prop === "gap") found.push([rule, d.value]);
        for (const s of rule.selectors) {
          if (d.prop === "display" && d.value === "flex") flex.add(s);
          if (d.prop === "flex-direction" && d.value === "column") column.add(s);
          if (d.prop === "flex-wrap" && d.value === "wrap") wrap.add(s);
        }
      });
    });
    for (const [rule, gap] of found)
      for (const s of rule.selectors.filter((s) => flex.has(s)).reverse()) {
        const copy = rule.cloneAfter({ selector: `.nogap ${s} > *${wrap.has(s) ? "" : " + *"}`, nodes: [] });
        if (wrap.has(s)) copy.append({ prop: "margin", value: `0 ${gap} ${gap} 0` });
        else copy.append({ prop: column.has(s) ? "margin-top" : "margin-left", value: gap });
      }
  },
};

export default defineConfig({
  root: "ui",
  plugins: [react()],
  css: { postcss: { plugins: [gaps] } },
  clearScreen: false,
  server: { port: 5173, strictPort: true },
  // Android 9 handhelds may never have had their browser part updated.
  build: { outDir: "../dist", emptyOutDir: true, target: "chrome69" },
});
