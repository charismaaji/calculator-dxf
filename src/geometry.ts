// DXF -> parts/holes -> price. Steps 3-14 of the pipeline.
// ponytail: everything is polyline-based. Curves are tessellated, not kept exact.
// Fine enough for cut-length/area; swap to exact arc math only if a customer disputes mm.

export type Pt = { x: number; y: number };
export type Contour = { pts: Pt[]; len: number }; // pts closed loop, len = perimeter

const TOL = 0.05; // mm, endpoint matching + sheet detection
const eq = (a: Pt, b: Pt) => Math.abs(a.x - b.x) < TOL && Math.abs(a.y - b.y) < TOL;
const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

// ---- step 4: entity -> polyline ----
function tessArc(cx: number, cy: number, r: number, a0: number, a1: number): Pt[] {
  let sweep = a1 - a0;
  while (sweep < 0) sweep += 2 * Math.PI;
  const n = Math.max(2, Math.ceil((sweep / (2 * Math.PI)) * 64));
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    out.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) });
  }
  return out;
}

// bulge arc between two polyline vertices
function tessBulge(a: Pt, b: Pt, bulge: number): Pt[] {
  const theta = 4 * Math.atan(bulge);
  const d = dist(a, b);
  const r = d / (2 * Math.sin(theta / 2));
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dirx = (b.y - a.y) / d, diry = -(b.x - a.x) / d;
  const h = (r * Math.cos(theta / 2)) * (bulge < 0 ? -1 : 1);
  const cx = mx + dirx * h, cy = my + diry * h;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const a1 = Math.atan2(b.y - cy, b.x - cx);
  const pts = tessArc(cx, cy, Math.abs(r), a0, bulge < 0 ? a1 - 2 * Math.PI : a1);
  return pts;
}

// returns { closed: contours already closed, open: polylines needing stitching }
export function entitiesToPaths(entities: any[]) {
  const closed: Pt[][] = [];
  const open: Pt[][] = [];
  for (const e of entities) {
    switch (e.type) {
      case "LINE":
        if (e.vertices?.length >= 2) open.push(e.vertices.map((v: any) => ({ x: v.x, y: v.y })));
        break;
      case "CIRCLE":
        closed.push(tessArc(e.center.x, e.center.y, e.radius, 0, 2 * Math.PI));
        break;
      case "ARC":
        open.push(tessArc(e.center.x, e.center.y, e.radius, e.startAngle, e.endAngle));
        break;
      case "LWPOLYLINE":
      case "POLYLINE": {
        const vs = e.vertices || [];
        const pts: Pt[] = [];
        for (let i = 0; i < vs.length; i++) {
          const a = { x: vs[i].x, y: vs[i].y };
          const next = vs[(i + 1) % vs.length];
          if (vs[i].bulge && (i < vs.length - 1 || e.shape)) {
            pts.push(...tessBulge(a, { x: next.x, y: next.y }, vs[i].bulge).slice(0, -1));
          } else pts.push(a);
        }
        if (e.shape) { pts.push({ ...pts[0] }); closed.push(pts); } // close the loop
        else open.push(pts);
        break;
      }
    }
  }
  return { closed, open };
}

// ---- step 5: stitch open paths into closed contours ----
export function stitchLoops(open: Pt[][]): Pt[][] {
  const segs = open.filter((p) => p.length >= 2).map((p) => p.slice());
  const used = new Array(segs.length).fill(false);
  const loops: Pt[][] = [];
  for (let s = 0; s < segs.length; s++) {
    if (used[s]) continue;
    used[s] = true;
    const chain = segs[s].slice();
    let extended = true;
    while (extended) {
      extended = false;
      const tail = chain[chain.length - 1];
      for (let i = 0; i < segs.length; i++) {
        if (used[i]) continue;
        if (eq(segs[i][0], tail)) { chain.push(...segs[i].slice(1)); used[i] = true; extended = true; break; }
        if (eq(segs[i][segs[i].length - 1], tail)) { chain.push(...segs[i].slice(0, -1).reverse()); used[i] = true; extended = true; break; }
      }
    }
    if (chain.length >= 4 && eq(chain[0], chain[chain.length - 1])) loops.push(chain);
  }
  return loops;
}

// ---- geometry helpers ----
export function perimeter(pts: Pt[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) s += dist(pts[i - 1], pts[i]);
  return s;
}
export function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length - 1; i++) a += pts[i].x * pts[i + 1].y - pts[i + 1].x * pts[i].y;
  return a / 2;
}
export const area = (pts: Pt[]) => Math.abs(signedArea(pts));
export function bbox(pts: Pt[]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  return { minX, minY, maxX, maxY, w: maxX - minX, h: maxY - minY };
}
function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y, yj = poly[j].y, xi = poly[i].x, xj = poly[j].x;
    if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const contains = (outer: Pt[], inner: Pt[]) => pointInPoly(inner[0], outer);

// ---- steps 6-13: contours -> parts, holes, pricing inputs ----
export type Part = {
  key: string;        // step 10: identity hash
  w: number; h: number;
  holes: number;      // holes per piece
  cutLen: number;     // outer + holes perimeter, per piece
  outer: Pt[];
};
export type Model = { part: Part; qty: number; label: string };

export function analyze(allClosed: Pt[][]) {
  const contours = allClosed.filter((c) => c.length >= 4 && area(c) > 1);

  // step 6: drop sheet/frame = a contour containing everything else, ~= global bbox
  const gb = bbox(contours.flat());
  const gArea = gb.w * gb.h;
  const sheetIdx = contours.findIndex((c, i) => {
    const b = bbox(c);
    const big = b.w * b.h > gArea * 0.95;
    return big && contours.every((o, j) => j === i || contains(c, o));
  });
  const parts_ = contours.filter((_, i) => i !== sheetIdx);

  // step 7: containment depth (even = outer part, odd = hole)
  const depth = parts_.map((c, i) => parts_.filter((o, j) => j !== i && contains(o, c)).length);

  const pieces: Part[] = [];
  parts_.forEach((outer, i) => {
    if (depth[i] % 2 !== 0) return; // hole, handled by its parent
    // immediate children (holes): odd-depth contours inside this one with no deeper part between
    const holes = parts_.filter((c, j) => depth[j] === depth[i] + 1 && contains(outer, c));
    const b = bbox(outer);
    const cutLen = perimeter(outer) + holes.reduce((s, h) => s + perimeter(h), 0);
    // step 10: identity key — rounded dims + hole count + rounded cut length
    const key = `${b.w.toFixed(1)}x${b.h.toFixed(1)}|${holes.length}|${cutLen.toFixed(0)}`;
    pieces.push({ key, w: b.w, h: b.h, holes: holes.length, cutLen, outer });
  });

  // step 11: group identical pieces into models with qty
  const byKey = new Map<string, Model>();
  for (const p of pieces) {
    const m = byKey.get(p.key);
    if (m) m.qty++;
    else byKey.set(p.key, { part: p, qty: 1, label: "" });
  }
  const models = [...byKey.values()].sort((a, b) => b.qty * b.part.cutLen - a.qty * a.part.cutLen);
  models.forEach((m, i) => (m.label = "MODEL " + String.fromCharCode(65 + i)));

  // step 12: total piercings = every closed loop cut = 1 pierce (outer + each hole) per piece
  const totalPiercings = pieces.reduce((s, p) => s + 1 + p.holes, 0);
  // step 9: total cut length across all pieces
  const totalCutLen = pieces.reduce((s, p) => s + p.cutLen, 0);
  // step 13: nested plate = bbox of all placed part outers
  const nb = bbox(pieces.flatMap((p) => p.outer));
  const nestedArea = pieces.length ? nb.w * nb.h : 0;

  return { models, totalPiercings, totalCutLen, nestedArea };
}

// ---- step 14: price ----
export const RATE = { material: 0.35, cut: 5, pierce: 300, setup: 7433 };
export function calculatePrice(nestedArea: number, cutLen: number, piercings: number) {
  const material = nestedArea * RATE.material;
  const cutting = cutLen * RATE.cut;
  const piercing = piercings * RATE.pierce;
  const setup = RATE.setup;
  return { material, cutting, piercing, setup, total: material + cutting + piercing + setup };
}

export function run(entities: any[]) {
  const { closed, open } = entitiesToPaths(entities);
  const all = [...closed, ...stitchLoops(open)];
  const a = analyze(all);
  const price = calculatePrice(a.nestedArea, a.totalCutLen, a.totalPiercings);
  return { ...a, price };
}
