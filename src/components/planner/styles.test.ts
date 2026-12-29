import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";

// All stylesheets load on every page. One name used for two things lets one
// page restyle another, as a Database class once hid the Guardian.
const shared = [
  // gear.css spaces the planner tray, horizon.css puts it over the background.
  ".planner .arsenal[data-tray]",
];

it("names every destination in full on phones too", () => {
  const css = readFileSync(join(__dirname, "shell.css"), "utf8");
  const hidden = [...css.matchAll(/([^{}]+)\{[^{}]*display: none/g)];
  expect(hidden.some(([, rule]) => /nav \.short/.test(rule))).toBe(true);
  expect(hidden.some(([, rule]) => /nav \.long/.test(rule))).toBe(false);
  // The two-word names wrap alike on narrow phones, whatever their length.
  const narrow = css.split("@media (max-width: 374px)")[1].split("@media")[0];
  expect(narrow).toMatch(/nav \.long \{\s*width: min-content;/);
});

it("styles each class in one stylesheet", () => {
  const files = new Map<string, Set<string>>();
  for (const file of readdirSync(__dirname)) {
    if (!file.endsWith(".css") || file.endsWith(".module.css")) continue;
    const css = readFileSync(join(__dirname, file), "utf8").replace(
      /\/\*[^]*?\*\//g,
      "",
    );
    // Rules at the top level. Media queries may adjust another file's rules.
    let depth = 0;
    let rule = "";
    for (const char of css) {
      if (char === "{" && depth++ === 0 && !rule.trim().startsWith("@"))
        for (const part of rule.split(/,(?![^(]*\))/)) {
          const selector = part.trim().replace(/\s+/g, " ");
          files.set(
            selector,
            (files.get(selector) ?? new Set<string>()).add(file),
          );
        }
      if (char === "}") depth--;
      if (depth || char === "}") rule = "";
      else rule += char;
    }
  }
  expect(files.size).toBeGreaterThan(500);
  expect(
    [...files]
      .filter(([selector, used]) => used.size > 1 && !shared.includes(selector))
      .map(([selector, used]) => selector + " in " + [...used].join(", ")),
  ).toEqual([]);
});
