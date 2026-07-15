// Run: npx esbuild src/geometry.test.ts --bundle --platform=node | node
import { run } from "./geometry";
import assert from "assert";

// 100x50 rect (closed lwpolyline) + centered circle r=5 hole. On a 400x400 sheet.
const rect = (x: number, y: number, w: number, h: number) => ({
  type: "LWPOLYLINE", shape: true,
  vertices: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }],
});
const entities = [
  rect(0, 0, 400, 400),           // sheet — must be dropped
  rect(50, 50, 100, 50),          // part outer
  { type: "CIRCLE", center: { x: 100, y: 75 }, radius: 5 }, // hole
];

const r = run(entities);
assert.equal(r.models.length, 1, "one model");
const m = r.models[0].part;
assert.ok(Math.abs(m.w - 100) < 0.1 && Math.abs(m.h - 50) < 0.1, `dims ${m.w}x${m.h}`);
assert.equal(m.holes, 1, "one hole");
assert.ok(Math.abs(m.cutLen - (300 + 2 * Math.PI * 5)) < 0.5, `cutLen ${m.cutLen}`);
assert.equal(r.totalPiercings, 2, "outer + hole = 2 pierces");
assert.ok(Math.abs(r.nestedArea - 5000) < 1, `nested ${r.nestedArea}`); // 100x50, sheet excluded

// price sanity: material 5000*.35 + cut ~331.4*5 + pierce 2*300 + 7433
assert.ok(r.price.total > 0 && r.price.material === 1750, `material ${r.price.material}`);

console.log("OK", JSON.stringify({ models: r.models.length, ...m, pierce: r.totalPiercings, area: r.nestedArea, total: Math.round(r.price.total) }));
