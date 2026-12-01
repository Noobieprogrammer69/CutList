import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { registerHooks } from "node:module";
import test from "node:test";

registerHooks({ resolve(specifier, context, nextResolve) {
  try { return nextResolve(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && !/\.[a-z]+$/i.test(specifier)) return nextResolve(`${specifier}.ts`, context);
    throw error;
  }
} });
const { titleExportWarning } = await import("../app/editor/title-export-warning.ts");
const make = (text, scale = 2, options = {}) => ({
  width: options.width ?? 1280,
  track: { kind: options.kind ?? "text", hidden: options.hidden ?? false },
  clip: { id: "title", text, startFrame: 0, sourceInFrame: 0, durationFrames: 30, volume: 1,
    transform: { x: .5, y: .25, scale }, blocks: [], ...(options.size === undefined ? {} : { textSize: options.size }) },
});
const warning = item => titleExportWarning(item.width, item.track, item.clip);

test("guidance is limited to visible unsupported scaled titles", () => {
  assert.equal(warning(make("Short title", 2)), null);
  assert.equal(warning(make("Long title ".repeat(30), 1)), null);
  assert.equal(warning(make("多言語", 2, { hidden: true })), null);
  assert.equal(warning(make("多言語", 2, { kind: "video" })), null);
  assert.match(warning(make("多言語", 2)), /printable ASCII/);
  assert.match(warning(make("Long title ".repeat(30), 2)), /shorten the title/);
  assert.equal(warning(make("x".repeat(17), .5, { width: 840 })), null, "exact 85% bound is allowed");
  assert.ok(warning(make("x".repeat(18), .5, { width: 840 })));
});

test("advisory matches the real renderer guard across boundaries and varied titles", async () => {
  const cases = [
    make("", 1), make("a\nb", 2), make("café", .5), make("a\tb", 1.01), make("😀", 2),
    make("x".repeat(17), .5, { width: 840 }), make("x".repeat(18), .5, { width: 840 }),
    make("Ａ", 2, { hidden: true }), make("a".repeat(120), 1 + 1e-10), make("a".repeat(120), 1 + 2e-9),
  ];
  for (const width of [320, 640, 840, 1280, 1920]) for (const size of [12, 40, 100, 200])
    for (const scale of [.1, .5, 1 + 1e-10, 1 + 2e-9, 1.1, 2, 4]) for (const length of [1, 10, 17, 25, 60])
      cases.push(make("i".repeat(length), scale, { width, size }));
  let seed = 0x42a5b81;
  const random = limit => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % limit; };
  const words = ["W", "i", " ", "\n", "a", "!", "é", "😀", "\t", "中"];
  for (let i = 0; i < 1500; i++) {
    let text = ""; const length = random(150);
    for (let j = 0; j < length; j++) text += words[random(words.length)];
    cases.push(make(text, [.1, .5, .999999999, 1, 1.000000001, 1.1, 2, 4][random(8)], {
      width: [320, 640, 840, 1080, 1280, 1920][random(6)], size: [12, 20, 40, 100, 200][random(5)],
      hidden: random(6) === 0, kind: random(7) === 0 ? "video" : "text",
    }));
  }
  const source = `import json,sys\nfrom worker.editor_render import validate_scaled_title_exports\nresult=[]\nfor case in json.load(sys.stdin):\n p={'width':case['width'],'tracks':[{**case['track'],'clips':[case['clip']]}]}\n try:\n  validate_scaled_title_exports(p)\n  result.append(None)\n except ValueError as error:\n  result.append(str(error))\njson.dump(result,sys.stdout)\n`;
  const python = spawn(".venv/bin/python", ["-c", source], { stdio: ["pipe", "pipe", "pipe"] });
  let stdout = "", stderr = "";
  python.stdout.setEncoding("utf8"); python.stdout.on("data", value => { stdout += value; });
  python.stderr.setEncoding("utf8"); python.stderr.on("data", value => { stderr += value; });
  const status = new Promise((resolve, reject) => { python.once("error", reject); python.once("close", resolve); });
  python.stdin.end(JSON.stringify(cases));
  assert.equal(await status, 0, stderr);
  const expected = JSON.parse(stdout);
  for (let i = 0; i < cases.length; i++) assert.equal(warning(cases[i]), expected[i], `renderer and advisory differ on case ${i}: ${JSON.stringify(cases[i])}`);
});
