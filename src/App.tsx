import { useEffect, useRef, useState } from "react";
import { DxfViewer } from "dxf-viewer";
import { run, calculatePrice, RATE } from "./geometry";
import "./App.css";

const rp = (n: number) => "Rp" + Math.round(n).toLocaleString("id-ID");
const num = (n: number, d = 1) => n.toLocaleString("id-ID", { maximumFractionDigits: d });

type Result = ReturnType<typeof run>;

export default function App() {
  const box = useRef<HTMLDivElement>(null);
  const viewer = useRef<DxfViewer>();
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!box.current) return;
    viewer.current = new DxfViewer(box.current, { autoResize: true, retainParsedDxf: true });
    return () => viewer.current?.Destroy();
  }, []);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !viewer.current) return;
    setBusy(true); setError(undefined); setResult(undefined);
    const url = URL.createObjectURL(file);
    try {
      await viewer.current.Load({ url });                 // steps 1-2: upload + render
      const dxf = (viewer.current as any).GetDxf();       // step 3: parsed DXF (not in .d.ts)
      setResult(run(dxf.entities || []));                 // steps 4-14
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      URL.revokeObjectURL(url);
      setBusy(false);
    }
  }

  return (
    <div className="app">
      <div className="left">
        <h1>Jasa Laser — Kalkulator DXF</h1>
        <label className="upload">
          <input type="file" accept=".dxf" onChange={onFile} />
          {busy ? "Memproses…" : "Upload DXF"}
        </label>
        <div ref={box} className="viewer" />
      </div>

      <div className="right">
        {error && <p className="err">Gagal: {error}</p>}
        {!result && !error && <p className="hint">Upload file .dxf untuk melihat model & harga.</p>}
        {result && <Panel r={result} />}
      </div>
    </div>
  );
}

function Panel({ r }: { r: Result }) {
  const { models, nestedArea, totalCutLen, totalPiercings } = r;
  const p = calculatePrice(nestedArea, totalCutLen, totalPiercings);
  return (
    <>
      <section className="models">
        {models.map((m) => (
          <div key={m.part.key} className="model">
            <div className="mname">{m.label}</div>
            <div className="mqty">{m.qty}×</div>
            <div className="mdim">{num(m.part.w)} × {num(m.part.h)} mm</div>
            <div className="msub">
              {m.part.holes} lubang{m.qty > 1 ? "/pcs" : ""} · {num((m.part.cutLen * m.qty / totalCutLen) * 100)}% panjang
            </div>
          </div>
        ))}
      </section>

      <section className="formula">
        <div className="ftitle">Price =</div>
        <div>nested area × {rp(RATE.material)}/mm²</div>
        <div>+ cut length × {rp(RATE.cut)}/mm</div>
        <div>+ piercings × {rp(RATE.pierce)}</div>
        <div>+ setup fee {rp(RATE.setup)}</div>
      </section>

      <section className="breakdown">
        <Row label="Material" calc={`${num(nestedArea, 0)} × ${RATE.material}`} val={p.material} />
        <Row label="Cutting" calc={`${num(totalCutLen)} × ${RATE.cut}`} val={p.cutting} />
        <Row label="Piercing" calc={`${totalPiercings} × ${RATE.pierce}`} val={p.piercing} />
        <Row label="Setup" calc="" val={p.setup} />
      </section>

      <section className="total">
        <div>{rp(p.material)}</div>
        <div>+ {rp(p.cutting)}</div>
        <div>+ {rp(p.piercing)}</div>
        <div>+ {rp(p.setup)}</div>
        <div className="line" />
        <div className="grand">{rp(p.total)}</div>
      </section>
    </>
  );
}

function Row({ label, calc, val }: { label: string; calc: string; val: number }) {
  return (
    <div className="brow">
      <b>{label}:</b>
      {calc && <span>{calc}</span>}
      <span>= {rp(val)}</span>
    </div>
  );
}
