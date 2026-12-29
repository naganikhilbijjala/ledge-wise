"use client";

import { useEffect, useRef, useState } from "react";
import { fmtMonth } from "@/lib/books/dates";

/** Plain SVG charts, amounts in lakh. Move over (or tap) a month to read its figures. */
export interface Series {
  label: string;
  /** CSS colour, e.g. var(--chart-1). */
  color: string;
  values: (number | null)[];
  dashed?: boolean;
}

const lakh = (n: number) => (n / 100000).toLocaleString("en-IN", { maximumFractionDigits: 1 });
const short = (m: string) => fmtMonth(m).slice(0, 3);
const H = 230;
const PADS = { l: 38, t: 12, b: 22 };

function niceStep(range: number, ticks = 4) {
  const raw = range / ticks || 1;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw)!;
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(640);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(() => setW(Math.max(260, el.clientWidth)));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w] as const;
}

export function MonthChart({ kind, months, series, label }: { kind: "line" | "columns"; months: string[]; series: Series[]; label: string }) {
  const [ref, w] = useWidth();
  const [hot, setHot] = useState<number | null>(null);
  const PAD = { ...PADS, r: kind === "line" ? 46 : 8 };
  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const tops = months.map((_, i) => series.reduce((t, s) => t + (s.values[i] ?? 0), 0));
  const rawMax = kind === "columns" ? Math.max(...tops, 1) : Math.max(...all, 1);
  const rawMin = kind === "columns" ? 0 : Math.min(...all);
  const step = niceStep(Math.max(rawMax - rawMin, 100000));
  const lo = kind === "columns" ? 0 : Math.floor(rawMin / step) * step;
  const hi = Math.ceil(rawMax / step) * step || step;
  const pw = w - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const band = pw / months.length;
  const x = (i: number) => PAD.l + band * (i + 0.5);
  const y = (v: number) => PAD.t + ph - ((v - lo) / (hi - lo)) * ph;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  const every = Math.ceil(34 / band);
  const bw = Math.min(24, band * 0.6);

  return (
    <div>
      <div className="mb-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        {series.map((s) => (
          <span key={s.label} className="flex items-center gap-1.5">
            <svg width="16" height="10" aria-hidden>
              {kind === "line" ? (
                <line x1="0" x2="16" y1="5" y2="5" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? "5 3" : undefined} />
              ) : (
                <rect x="3" width="10" height="10" rx="2" fill={s.color} />
              )}
            </svg>
            {s.label}
          </span>
        ))}
      </div>
      <div ref={ref} className="relative" onMouseLeave={() => setHot(null)}>
        <svg width={w} height={H} role="img" aria-label={label} className="block max-w-full">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.l} x2={w - PAD.r} y1={y(t)} y2={y(t)} stroke="rgb(var(--c-gray-200))" />
              <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="rgb(var(--c-gray-500))">
                {lakh(t)}
              </text>
            </g>
          ))}
          {hot !== null && <line x1={x(hot)} x2={x(hot)} y1={PAD.t} y2={PAD.t + ph} stroke="rgb(var(--c-gray-400))" />}
          {months.map((m, i) =>
            (months.length - 1 - i) % every === 0 ? (
              <text key={m} x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="rgb(var(--c-gray-500))">
                {short(m)}
              </text>
            ) : null,
          )}
          {kind === "line"
            ? series.map((s) => {
                const pts = s.values.flatMap((v, i) => (v === null ? [] : [[x(i), y(v)] as const]));
                const last = s.values.findLastIndex((v) => v !== null);
                return (
                  <g key={s.label}>
                    <polyline
                      points={pts.map((p) => p.join(",")).join(" ")}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="2"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray={s.dashed ? "6 4" : undefined}
                    />
                    {last >= 0 && (
                      <>
                        <circle cx={x(last)} cy={y(s.values[last]!)} r="4" fill={s.color} stroke="rgb(var(--c-white))" strokeWidth="2" />
                        <text x={x(last) + 8} y={y(s.values[last]!) + 4} fontSize="11" fontWeight="600" fill="rgb(var(--c-gray-700))">
                          {lakh(s.values[last]!)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })
            : months.map((m, i) => {
                let base = 0;
                return (
                  <g key={m}>
                    {series.map((s) => {
                      const v = s.values[i] ?? 0;
                      if (v <= 0) return null;
                      const y0 = y(base);
                      base += v;
                      const top = Math.abs(base - tops[i]) < 1;
                      const y1 = y(base);
                      const h = Math.max(1, y0 - y1 - (top ? 0 : 2));
                      const yy = y0 - h;
                      const r = top ? Math.min(4, h) : 0;
                      const x0 = x(i) - bw / 2;
                      return (
                        <path
                          key={s.label}
                          fill={s.color}
                          d={`M${x0},${y0}V${yy + r}Q${x0},${yy} ${x0 + r},${yy}H${x0 + bw - r}Q${x0 + bw},${yy} ${x0 + bw},${yy + r}V${y0}Z`}
                        />
                      );
                    })}
                  </g>
                );
              })}
          {months.map((m, i) => (
            <rect key={m} x={PAD.l + band * i} y={0} width={band} height={H} fill="transparent" onMouseEnter={() => setHot(i)} onClick={() => setHot(i)} />
          ))}
        </svg>
        {hot !== null && (
          <div
            className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded border border-gray-200 bg-white px-2 py-1 text-xs shadow"
            style={x(hot) > w / 2 ? { right: w - x(hot) + 10 } : { left: x(hot) + 10 }}
          >
            <div className="font-semibold text-gray-700">{fmtMonth(months[hot])}</div>
            {series.map((s) => (
              <div key={s.label} className="flex items-center gap-1.5 text-gray-600">
                <span className="inline-block h-2 w-2 rounded-full" style={{ background: s.color }} />
                {s.label}: <b className="tabular-nums">{s.values[hot] === null ? "-" : `${lakh(s.values[hot]!)} lakh`}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** What pushed the debt up (to the right) and what brought it down (to the left). */
export function MoveBars({ rows }: { rows: { label: string; amount: number }[] }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.amount)), 1);
  const neg = rows.some((r) => r.amount < 0);
  const pos = rows.some((r) => r.amount > 0);
  return (
    <div className="space-y-1.5 text-sm">
      {rows.map((r) => {
        const size = `${(Math.abs(r.amount) / max) * 72}%`;
        const text = `${r.amount > 0 ? "+" : "-"}${lakh(Math.abs(r.amount))}`;
        return (
          <div key={r.label} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)] items-center gap-2" title={`${r.label}: ${text} lakh`}>
            <span className="text-gray-600">{r.label}</span>
            <span className="flex">
              {neg && (
                <span className="flex flex-1 items-center justify-end gap-1.5 border-r border-gray-400">
                  {r.amount < 0 && (
                    <>
                      <span className="text-xs tabular-nums text-gray-700">{text}</span>
                      <span className="h-4 rounded-l" style={{ width: size, background: "var(--chart-1)" }} />
                    </>
                  )}
                </span>
              )}
              {pos && (
                <span className="flex flex-1 items-center gap-1.5">
                  {r.amount > 0 && (
                    <>
                      <span className="h-4 rounded-r" style={{ width: size, background: "var(--chart-2)" }} />
                      <span className="text-xs tabular-nums text-gray-700">{text}</span>
                    </>
                  )}
                </span>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
