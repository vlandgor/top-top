// STRINGS — add, change, read or remove texts in all five languages at once, without opening
// the language files (they are the biggest files in src/).
//
//   npm run -s strings get menu.play coop.            keys, or a prefix ending in "."
//   npm run -s strings set after=menu.play <<'EOF'    new keys go after that key, in every file
//   {"menu.rest": {"en": "Rest", "uk": "Відпочинок", "fr": "Repos", "es": "Descanso", "de": "Pause"}}
//   EOF
//   npm run -s strings rm menu.rest
//
// A plural is several keys: x.one, x.other (uk also x.few, x.many). `null` skips a language.
import { readFileSync, writeFileSync } from "node:fs";
const LANGS = ["en", "uk", "fr", "es", "de"];
const file = l => new URL(`../src/i18n/${l}.ts`, import.meta.url);
const text = Object.fromEntries(LANGS.map(l => [l, readFileSync(file(l), "utf8").split("\n")]));
const lineOf = (l, key) => text[l].findIndex(x => x.trimStart().startsWith(JSON.stringify(key) + ":"));
const fail = m => { console.error(m); process.exit(1); };
const [cmd, ...args] = process.argv.slice(2);

if (cmd === "get") {
  for (const a of args) {
    const keys = a.endsWith(".") ? [...new Set(LANGS.flatMap(l => text[l].map(x => x.match(/^\s*"([^"]+)":/)?.[1]).filter(k => k?.startsWith(a))))] : [a];
    for (const k of keys) {
      console.log(k);
      for (const l of LANGS) { const i = lineOf(l, k); if (i >= 0) console.log(`  ${l}  ${text[l][i].trim().slice(k.length + 4).replace(/,$/, "")}`); }
    }
  }
} else if (cmd === "set") {
  const after = args.find(a => a.startsWith("after="))?.slice(6);
  const add = JSON.parse(readFileSync(0, "utf8"));
  let at = after;
  for (const [k, t] of Object.entries(add)) {
    for (const l of LANGS) if (!(l in t)) fail(`${k}: no "${l}" (use null to leave it out)`);
    for (const l of LANGS) {
      if (t[l] === null) continue;
      const pad = l === "en" ? "  " : "    ", line = `${pad}${JSON.stringify(k)}: ${JSON.stringify(t[l])},`, old = lineOf(l, k);
      if (old >= 0) { text[l][old] = line; continue; }
      if (!at) fail(`${k} is new: say where with after=<key>`);
      let i = lineOf(l, at);
      if (i < 0) i = lineOf(l, after);                    // the key before it was left out of this language
      if (i < 0) fail(`${l}: no key ${at}`);
      text[l].splice(i + 1, 0, line);
    }
    at = k;
  }
  console.log("set " + Object.keys(add).join(", "));
} else if (cmd === "rm") {
  for (const k of args) for (const l of LANGS) { const i = lineOf(l, k); if (i >= 0) text[l].splice(i, 1); }
  console.log("removed " + args.join(", "));
} else fail("get | set | rm");
if (cmd !== "get") for (const l of LANGS) writeFileSync(file(l), text[l].join("\n"));
