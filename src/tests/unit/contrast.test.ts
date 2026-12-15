import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { contrastRatio } from "../../utils/contrast";

/** Pulls `--name: #hex;` declarations out of a CSS block. */
function tokensIn(css: string, selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  if (start === -1) throw new Error(`selector not found: ${selector}`);
  const open = css.indexOf("{", start);
  const close = css.indexOf("}", open);
  const block = css.slice(open, close);
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})/g)) out[m[1]] = m[2];
  return out;
}

const css = readFileSync(resolve(__dirname, "../../styles/tokens.css"), "utf8");
const light = tokensIn(css, ":root {");
const dark = tokensIn(css, ':root[data-theme="dark"]');

// Pairs that carry text. Each must meet WCAG AA (4.5:1) for normal-size text.
const PAIRS: [string, string][] = [
  ["text", "bg"],
  ["text", "bg-elevated"],
  ["text-muted", "bg"],
  ["accent", "bg-elevated"],
  ["accent-text", "accent"],
  ["danger", "bg"],
  ["warning", "bg"],
  ["success", "bg"],
  ["add-text", "add-bg"],
  ["remove-text", "remove-bg"],
];

describe("design token contrast", () => {
  for (const [name, themeTokens] of [["light", light], ["dark", dark]] as const) {
    for (const [fg, bg] of PAIRS) {
      it(`${name}: ${fg} on ${bg} meets 4.5:1`, () => {
        const ratio = contrastRatio(themeTokens[fg], themeTokens[bg]);
        expect(ratio, `${fg} on ${bg} is ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});
