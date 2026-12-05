// Generates the light theme stylesheet inside index.html.
//
// It reads every <style> block of the main document (blocks inside JS template
// strings, such as receipt and payslip print pages, are skipped), maps each color
// with the same rules as the runtime (DW_THEME_MAP in index.html), and writes the
// result, scoped to html[data-theme="light"], into <style id="dw-light-theme">.
// Hand-tuned fixes from tools/light-theme/overrides.css are appended at the end.
//
// Re-run after changing CSS or the overrides:   cd tools/light-theme && npm install && npm run build
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postcss from "postcss";
import safeParse from "postcss-safe-parser";

const ROOT = path.resolve(import.meta.dirname, "..", "..");
const INDEX = path.join(ROOT, "index.html");
const OVERRIDES = path.join(import.meta.dirname, "overrides.css");
const SCOPE = 'html[data-theme="light"]';
const BLOCK_ID = "dw-light-theme";

// Normalize line endings (the repo stores LF; Windows editors may introduce CRLF).
let html = readFileSync(INDEX, "utf8").replace(/\r\n/g, "\n");

// 1) Load the shared color mapping from index.html (single source of truth).
const mapSrc = html.match(/\/\* DW-THEME-MAP:BEGIN[^*]*\*\/([\s\S]*?)\/\* DW-THEME-MAP:END \*\//);
if (!mapSrc) throw new Error("DW-THEME-MAP block not found in index.html");
const MAP = new Function(mapSrc[1] + "\nreturn DW_THEME_MAP;")();

// 2) Remove a previously generated block so it is not re-processed.
// Anchored on the generated header so it can never match anything else.
const existingRe = new RegExp(`\\n<style id="${BLOCK_ID}">\\n/\\* =+\\n   LIGHT THEME — GENERATED[\\s\\S]*?\\n<\\/style>\\n`);
const before = html.length;
while (existingRe.test(html)) html = html.replace(existingRe, "\n");
if (before - html.length > 400_000) throw new Error("Refusing: old light-theme block removal looked too large.");

// 3) Locate <script> ranges (style tags inside them are template strings, not app CSS).
const scriptRanges = [];
for (const m of html.matchAll(/<script\b[^>]*>[\s\S]*?<\/script>/g)) scriptRanges.push([m.index, m.index + m[0].length]);
const insideScript = (i) => scriptRanges.some(([a, b]) => i > a && i < b);

const blocks = [];
for (const m of html.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>/g)) {
  if (insideScript(m.index)) continue;
  blocks.push({ index: m.index, end: m.index + m[0].length, attrs: m[1].trim(), css: m[2] });
}
if (!blocks.length) throw new Error("No <style> blocks found");

// 4) Map colors.
const scopeSelector = (sel) => {
  const s = sel.trim();
  if (!s) return s;
  if (s.startsWith(":root")) return SCOPE + s.slice(5);
  if (/^html(?![\w-])/.test(s)) return SCOPE + s.slice(4);
  return `${SCOPE} ${s}`;
};
const customPropCtx = (name) =>
  /accent|radius|columns/.test(name) ? null
  : /text|muted|fg|ink/.test(name) ? "text"
  : /line|border/.test(name) ? "border"
  : /shadow/.test(name) ? "shadow"
  : /bg|surface|panel|card/.test(name) ? "bg" : null;

const out = postcss.root();
let ruleCount = 0, declCount = 0;

function inSkippedAtRule(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "atrule" && /keyframes|font-face|page/i.test(p.name)) return true;
  }
  return false;
}
function cloneAtRuleChain(rule) {
  // Rebuild @media/@supports wrappers for a rule, returning [outerNode, innerContainer].
  const chain = [];
  for (let p = rule.parent; p && p.type === "atrule"; p = p.parent) chain.unshift(p);
  let outer = null, inner = out;
  for (const at of chain) {
    const clone = postcss.atRule({ name: at.name, params: at.params });
    if (!outer) outer = clone; else inner.append(clone);
    inner = clone;
  }
  return [outer, inner];
}

for (const block of blocks) {
  let root;
  try { root = safeParse(block.css); }
  catch (e) { console.warn(`Skipping a <style ${block.attrs}> block that failed to parse: ${e.reason}`); continue; }

  root.walkRules((rule) => {
    if (inSkippedAtRule(rule)) return;
    const decls = rule.nodes.filter((n) => n.type === "decl");
    const bgValues = decls.filter((d) => MAP.ctxFor(d.prop) === "bg").map((d) => d.value);
    const keepText = MAP.hasAccentBg(bgValues);

    const mapped = [];
    for (const d of decls) {
      const prop = d.prop.toLowerCase();
      if (prop === "color-scheme") { if (/dark/.test(d.value)) mapped.push(postcss.decl({ prop: d.prop, value: "light", important: d.important })); continue; }
      const ctx = prop.startsWith("--") ? customPropCtx(prop) : MAP.ctxFor(prop);
      if (!ctx || (keepText && ctx === "text")) continue;
      const value = MAP.mapValue(d.value, ctx);
      if (value !== d.value) mapped.push(postcss.decl({ prop: d.prop, value, important: d.important }));
    }
    if (!mapped.length) return;

    const selector = rule.selectors.map(scopeSelector).join(",\n");
    const newRule = postcss.rule({ selector });
    mapped.forEach((d) => newRule.append(d));
    const [outer, inner] = cloneAtRuleChain(rule);
    inner.append(newRule);
    out.append(outer || newRule);
    ruleCount++; declCount += mapped.length;
  });
}

// Merge consecutive identical @media wrappers is unnecessary for correctness; keep output simple.
let css = out.toString();
let overrides = "";
try { overrides = readFileSync(OVERRIDES, "utf8"); } catch {}

const generated =
`<style id="${BLOCK_ID}">
/* =====================================================================
   LIGHT THEME — GENERATED by tools/light-theme/build.mjs. DO NOT EDIT HERE.
   Edit app CSS or tools/light-theme/overrides.css, then: cd tools/light-theme && npm install && npm run build
   ${ruleCount} rules / ${declCount} declarations mapped from ${blocks.length} style blocks.
   ===================================================================== */
${css}

/* ---- hand-tuned overrides (tools/light-theme/overrides.css) ---- */
${overrides}
</style>`;

// 5) Insert right after the last main-document <style> block.
const last = blocks[blocks.length - 1];
html = html.slice(0, last.end) + "\n" + generated + "\n" + html.slice(last.end);
writeFileSync(INDEX, html);
console.log(`Light theme written: ${ruleCount} rules, ${declCount} declarations (${(generated.length / 1024).toFixed(0)} KB).`);
