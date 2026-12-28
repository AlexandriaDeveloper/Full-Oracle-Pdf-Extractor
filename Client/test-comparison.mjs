import assert from "node:assert/strict";
import { build } from "esbuild";
const { outputFiles } = await build({
  entryPoints: ["src/comparison.ts"],
  bundle: true,
  write: false,
  format: "esm",
});
const { compare, parseValue, prepare } = await import(
  "data:text/javascript;base64," +
    Buffer.from(outputFiles[0].contents).toString("base64")
);
for (const [input, expected] of [
  ["٠٫٠٠", 0],
  ["١٬٢٠٠٫٣٥", 120035],
  ["(42.50)", -4250],
  ["", null],
  ["1,12", null],
  ["1.001", null],
])
  assert.equal(parseValue(input), expected);
const row = (code, value, extra = {}) => ({
  code,
  name: "Test " + code,
  nid: "",
  value,
  ...extra,
});
const a = [
  row("01", 0),
  row("02", 90),
  row("03", 5),
  row("04", 42),
  row("05", null),
];
const b = [
  row("04", 42),
  row("06", 0),
  row("02", 80),
  row("01", 1),
  row("05", 0),
];
const result = compare(a, b);
assert.deepEqual(
  result.map((d) => d.status),
  ["up", "down", "removed", "same", "review", "added"],
);
assert.deepEqual(
  result.map((d) => d.delta),
  [1, -10, null, 0, null, null],
);
assert.equal(compare([a[0], a[0]], b).at(0).status, "review");
assert.equal(compare([row("", 10)], [row("", 20)])[0].status, "review");
assert.equal(
  compare(
    [row("1", 10, { nid: "12345678901234" })],
    [row("1", 20, { nid: "12345678901235" })],
  )[0].status,
  "review",
);
const x = prepare("sample", {
  people: [],
  sheets: [
    {
      sheet: "sheet",
      headers: ["الكود", "صافي الصرف · الصافي"],
      rows: [{ name: "Test 01", code: "01", values: ["01", "12.34"], line: 3 }],
    },
  ],
});
assert.equal(x.sets[0].selected, 1);
assert.equal(x.sets[0].read(1)[0].value, 1234);
console.log("Comparison tests passed");
