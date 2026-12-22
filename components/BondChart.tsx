"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  GROUPS,
  RATINGS,
  WINDOWS,
  clamp,
  groupOf,
  ratingBucket,
  ratingLabel,
  sectorLabel,
  GRADE_TENOR,
  type Bond,
  type BondsResponse,
  type Grade,
  type Window,
} from "@/lib/bonds";

const DEFAULT_DATE = "2026-09-04";
const TENORS = [5, 10, 30];
type SortKey = "ticker" | "description" | "rating" | "sector" | "bench" | "oas" | "price" | "z" | "pct";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fx = (x: number | null, d = 1) => (x == null ? "–" : x.toFixed(d));

function cssColor(variable: string): string {
  const el = document.createElement("i");
  el.style.color = `var(${variable})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}

export default function BondChart() {
  const [date, setDate] = useState(DEFAULT_DATE);
  const [data, setData] = useState<BondsResponse | null>(null);
  const [status, setStatus] = useState<{ text: string; err: boolean }>({ text: "Loading bonds…", err: false });
  const [win, setWin] = useState<Window>("3m");
  const [sectors, setSectors] = useState<Set<string>>(() => new Set(GROUPS.map((g) => g.key)));
  const [ratings, setRatings] = useState<Set<string>>(() => new Set(RATINGS.map((r) => r.key)));
  const [tenors, setTenors] = useState<Set<string>>(() => new Set(TENORS.map(String)));
  const [zRange, setZRange] = useState<[number, number]>([-3, 3]);
  const [pRange, setPRange] = useState<[number, number]>([0, 100]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "z", dir: -1 });
  const [theme, setTheme] = useState(0);

  const chartEl = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.EChartsType | null>(null);

  // Load data for the chosen date.
  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const ctrl = new AbortController();
    setStatus({ text: `Querying BigQuery for ${date}…`, err: false });
    fetch(`/api/bonds?date=${date}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
        return body as BondsResponse;
      })
      .then((body) => {
        setData(body);
        const when = new Date(body.fetchedAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
        setStatus(
          body.bonds.length
            ? { text: `${body.bonds.length.toLocaleString()} on-the-run bonds on ${date} · fetched ${when}`, err: false }
            : { text: `No bonds found for ${date}. It may be a weekend, a holiday or outside the data.`, err: true },
        );
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setData(null);
        setStatus({ text: `Couldn't load bonds: ${e.message}`, err: true });
      });
    return () => ctrl.abort();
  }, [date]);

  // Follow light/dark changes so canvas colours update.
  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const bump = () => setTheme((t) => t + 1);
    mq.addEventListener("change", bump);
    return () => mq.removeEventListener("change", bump);
  }, []);

  const bonds = useMemo(() => data?.bonds ?? [], [data]);

  const { list, noHistory, sectorCounts, ratingCounts, tenorCounts } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sectorCounts: Record<string, number> = {};
    const ratingCounts: Record<string, number> = {};
    const tenorCounts: Record<string, number> = {};
    let noHistory = 0;
    const list: Bond[] = [];
    for (const b of bonds) {
      if (b.otr[win] !== "Y") continue;
      const g = groupOf(b.sector);
      const rb = ratingBucket(b.rating);
      sectorCounts[g] = (sectorCounts[g] || 0) + 1;
      const tn = String(b.tenor);
      ratingCounts[rb] = (ratingCounts[rb] || 0) + 1;
      tenorCounts[tn] = (tenorCounts[tn] || 0) + 1;
      if (!sectors.has(g) || !ratings.has(rb) || !tenors.has(tn)) continue;
      if (q && !`${b.ticker} ${b.issuer} ${b.description}`.toLowerCase().includes(q)) continue;
      const z = b.z[win];
      const p = b.pct[win];
      if (z == null || p == null) {
        noHistory++;
        continue;
      }
      const zc = clamp(z, -3, 3);
      const pc = clamp(p, 0, 100);
      if (zc < zRange[0] || zc > zRange[1] || pc < pRange[0] || pc > pRange[1]) continue;
      list.push(b);
    }
    return { list, noHistory, sectorCounts, ratingCounts, tenorCounts };
  }, [bonds, win, sectors, ratings, tenors, query, zRange, pRange]);

  // Axes zoom to the z-score / percentile filters (kept within the caps, and never empty).
  const zLo = clamp(Math.min(zRange[0], zRange[1]), -3, 3);
  const zHi = Math.max(clamp(Math.max(zRange[0], zRange[1]), -3, 3), zLo + 0.1);
  const pLo = clamp(Math.min(pRange[0], pRange[1]), 0, 100);
  const pHi = Math.max(clamp(Math.max(pRange[0], pRange[1]), 0, 100), pLo + 1);

  // Draw the chart.
  useEffect(() => {
    if (!chartEl.current) return;
    if (!chart.current) chart.current = echarts.init(chartEl.current, null, { renderer: "canvas" });
    const c = chart.current;
    const ink = cssColor("--ink");
    const ink2 = cssColor("--ink2");
    const line = cssColor("--line");
    const axis = cssColor("--axis");
    const bg = cssColor("--bg");
    const colors: Record<string, string> = {};
    GROUPS.forEach((g) => (colors[g.key] = cssColor(g.color)));

    const tip = (b: Bond) => {
      const z = b.z[win];
      const row = (a: string, v: string) =>
        `<tr><td style="color:${ink2};padding:1px 12px 1px 0">${a}</td><td style="text-align:right">${v}</td></tr>`;
      return `<div style="font-size:13px;line-height:1.4;max-width:300px;white-space:normal">
        <div style="font-weight:700;font-size:15px">${esc(b.description)}</div>
        <div style="color:${ink2}">${esc(b.issuer)}</div>
        <div style="margin:4px 0 6px"><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${colors[groupOf(b.sector)]};margin-right:6px"></span>${esc(sectorLabel(b.sector))} · ${esc(ratingLabel(b.rating))}</div>
        <table style="border-collapse:collapse;width:100%">
          ${row(`Z-score (${win})`, `<b>${fx(z, 2)}</b>${z != null && Math.abs(z) > 3 ? " (shown at ±3)" : ""}`)}
          ${row(`Spread percentile (${win})`, `<b>${fx(b.pct[win], 0)}</b>`)}
          ${row("OAS", `${fx(b.oas, 0)} bp`)}
          ${row(`Benchmark (${b.benchIndex} ${b.tenor}y)`, `${fx(b.benchOas, 0)} bp`)}
          ${row("OAS change 1m", `${b.oasChange1m != null && b.oasChange1m > 0 ? "+" : ""}${fx(b.oasChange1m, 0)} bp`)}
          ${row("Price", fx(b.price, 2))}
          ${row("Yield to worst", `${fx(b.ytw, 2)}%`)}
          ${row("Duration", fx(b.duration, 1))}
          ${row("Outstanding", `$${fx(b.outstandingBn, 2)}bn`)}
          ${row("CUSIP", esc(b.cusip))}
        </table></div>`;
    };

    const series: echarts.SeriesOption[] = GROUPS.filter((g) => sectors.has(g.key)).map((g) => ({
      name: g.name,
      type: "scatter",
      symbolSize: 9,
      itemStyle: { color: colors[g.key], borderColor: bg, borderWidth: 1, opacity: 0.9 },
      emphasis: { scale: 1.6, itemStyle: { opacity: 1 } },
      label: {
        show: true,
        position: "right",
        distance: 3,
        color: ink2,
        fontSize: 11,
        formatter: (p: { data?: unknown }) => ((p.data as { bond: Bond }).bond.ticker),
      },
      labelLayout: { hideOverlap: true },
      data: list
        .filter((b) => groupOf(b.sector) === g.key)
        .map((b) => ({ value: [clamp(b.z[win] as number, -3, 3), clamp(b.pct[win] as number, 0, 100)], bond: b })),
    }));
    series.push({
      type: "scatter",
      data: [],
      markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: axis, type: "solid", width: 1 }, data: [
        ...(zLo < 0 && zHi > 0 ? [{ xAxis: 0 }] : []),
        ...(pLo < 50 && pHi > 50 ? [{ yAxis: 50 }] : []),
      ] },
    });

    const corner = (pos: Record<string, number>, text: string) => ({
      type: "text" as const,
      silent: true,
      ...pos,
      style: { text, fill: ink2, font: "600 12px system-ui, sans-serif" },
    });

    c.setOption(
      {
        animation: false,
        grid: { left: 46, right: 24, top: 28, bottom: 50 },
        tooltip: {
          trigger: "item",
          confine: true,
          backgroundColor: bg,
          borderColor: line,
          textStyle: { color: ink },
          extraCssText: "box-shadow:0 6px 24px rgba(0,0,0,.15);border-radius:8px;padding:12px 14px",
          formatter: (p: unknown) => {
            const d = (p as { data?: { bond?: Bond } }).data;
            return d?.bond ? tip(d.bond) : "";
          },
        },
        xAxis: {
          min: zLo, max: zHi, ...(zLo === -3 && zHi === 3 ? { interval: 1 } : {}),
          name: `Z-score vs benchmark (${win})`, nameLocation: "middle", nameGap: 30, nameTextStyle: { color: ink2, fontSize: 13 },
          axisLine: { lineStyle: { color: axis } }, axisTick: { show: false }, axisLabel: { color: ink2 }, splitLine: { lineStyle: { color: line } },
        },
        yAxis: {
          min: pLo, max: pHi, ...(pLo === 0 && pHi === 100 ? { interval: 25 } : {}),
          name: `Spread percentile (${win})`, nameLocation: "middle", nameGap: 34, nameTextStyle: { color: ink2, fontSize: 13 },
          axisLine: { lineStyle: { color: axis } }, axisTick: { show: false }, axisLabel: { color: ink2 }, splitLine: { lineStyle: { color: line } },
        },
        graphic: [
          corner({ left: 56, top: 34 }, "Wide outright, tight vs index"),
          corner({ right: 32, top: 34 }, "Wide on both"),
          corner({ left: 56, bottom: 60 }, "Tight on both"),
          corner({ right: 32, bottom: 60 }, "Tight outright, wide vs index"),
        ],
        series,
      } as echarts.EChartsOption,
      { notMerge: true },
    );
  }, [list, win, sectors, theme, zLo, zHi, pLo, pHi]);

  useEffect(() => {
    if (!chartEl.current) return;
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(chartEl.current);
    return () => {
      ro.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  const quadrants = useMemo(() => {
    const q = [0, 0, 0, 0]; // [top-left, top-right, bottom-left, bottom-right]
    list.forEach((b) => {
      const z = b.z[win] as number;
      const p = b.pct[win] as number;
      q[(p >= 50 ? 0 : 2) + (z >= 0 ? 1 : 0)]++;
    });
    return q;
  }, [list, win]);

  const sorted = useMemo(() => {
    const key: Record<SortKey, (b: Bond) => string | number> = {
      ticker: (b) => b.ticker,
      description: (b) => b.description,
      rating: (b) => ratingBucket(b.rating) + b.rating,
      sector: (b) => b.sector,
      bench: (b) => b.benchIndex + b.tenor,
      oas: (b) => b.oas ?? -Infinity,
      price: (b) => b.price ?? -Infinity,
      z: (b) => b.z[win] ?? -Infinity,
      pct: (b) => b.pct[win] ?? -Infinity,
    };
    const k = key[sort.key];
    return [...list].sort((a, b) => {
      const x = k(a);
      const y = k(b);
      return (x > y ? 1 : x < y ? -1 : 0) * sort.dir;
    });
  }, [list, sort, win]);

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };
  const allTenors = () => new Set(TENORS.map(String));
  const ratingsOf = (g: Grade) => new Set(RATINGS.filter((r) => r.grade === g).map((r) => r.key));
  const pickGrade = (g: Grade | "all") => {
    if (g === "all") {
      setRatings(new Set(RATINGS.map((r) => r.key)));
      setTenors(allTenors());
    } else {
      setRatings(ratingsOf(g));
      setTenors(new Set([String(GRADE_TENOR[g])]));
    }
  };
  const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
  const grade: Grade | "all" | null =
    ratings.size === RATINGS.length ? "all" : sameSet(ratings, ratingsOf("IG")) ? "IG" : sameSet(ratings, ratingsOf("HY")) ? "HY" : null;
  const resetFilters = () => {
    setSectors(new Set(GROUPS.map((g) => g.key)));
    setRatings(new Set(RATINGS.map((r) => r.key)));
    setTenors(new Set(TENORS.map(String)));
    setZRange([-3, 3]);
    setPRange([0, 100]);
    setQuery("");
  };
  const sortBy = (key: SortKey) =>
    setSort((s) => ({ key, dir: s.key === key ? (s.dir === 1 ? -1 : 1) : ["ticker", "description", "sector", "bench"].includes(key) ? 1 : -1 }));
  const numInput = (v: string, fallback: number) => {
    const n = parseFloat(v);
    return Number.isNaN(n) ? fallback : n;
  };
  const cols: { key: SortKey; label: string; num?: boolean }[] = [
    { key: "ticker", label: "Ticker" },
    { key: "description", label: "Bond" },
    { key: "rating", label: "Rating" },
    { key: "sector", label: "Sector" },
    { key: "bench", label: "Bench" },
    { key: "oas", label: "OAS", num: true },
    { key: "price", label: "Price", num: true },
    { key: "z", label: "Z", num: true },
    { key: "pct", label: "Pctile", num: true },
  ];
  const shown = sorted.slice(0, 150);

  return (
    <>
      <div className={status.err ? "status err" : "status"}>{status.text}</div>

      <div className="ctl">
        <div className="grp">
          <span>Window</span>
          <div className="seg">
            {WINDOWS.map((w) => (
              <button key={w} id={`w${w}`} aria-pressed={win === w} onClick={() => setWin(w)}>
                {w}
              </button>
            ))}
          </div>
        </div>
        <div className="grp">
          <span>As of</span>
          <input id="asof" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grp">
          <span>Z-score</span>
          <div className="rng">
            <input id="zmin" type="number" step={0.1} min={-3} max={3} value={zRange[0]} onChange={(e) => setZRange([numInput(e.target.value, -3), zRange[1]])} />
            to
            <input id="zmax" type="number" step={0.1} min={-3} max={3} value={zRange[1]} onChange={(e) => setZRange([zRange[0], numInput(e.target.value, 3)])} />
          </div>
        </div>
        <div className="grp">
          <span>Spread percentile</span>
          <div className="rng">
            <input id="pmin" type="number" step={1} min={0} max={100} value={pRange[0]} onChange={(e) => setPRange([numInput(e.target.value, 0), pRange[1]])} />
            to
            <input id="pmax" type="number" step={1} min={0} max={100} value={pRange[1]} onChange={(e) => setPRange([pRange[0], numInput(e.target.value, 100)])} />
          </div>
        </div>
        <div className="grp">
          <span>Ticker or issuer</span>
          <input id="q" className="search" type="search" placeholder="e.g. AAPL" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="reset" onClick={resetFilters}>Clear all filters</button>
      </div>

      <div className="lbl">Sector</div>
      <div className="chips">
        {GROUPS.map((g) => (
          <button key={g.key} id={`sec-${g.key}`} className="chip" aria-pressed={sectors.has(g.key)} onClick={() => toggle(sectors, g.key, setSectors)}>
            <i style={{ background: `var(${g.color})` }} />
            {g.name}
            <b>{sectorCounts[g.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="lbl">Grade</div>
      <div className="seg grade">
        {([["all", "All"], ["IG", "Investment grade"], ["HY", "High yield"]] as const).map(([k, label]) => (
          <button key={k} id={`grade-${k}`} aria-pressed={grade === k} onClick={() => pickGrade(k)}>
            {label}
          </button>
        ))}
      </div>
      <div className="lbl">Rating</div>
      <div className="chips">
        {RATINGS.map((r) => (
          <button key={r.key} id={`rat-${r.key}`} className="chip" aria-pressed={ratings.has(r.key)} onClick={() => toggle(ratings, r.key, setRatings)}>
            {r.name}
            <b>{ratingCounts[r.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="lbl">Benchmark tenor</div>
      <div className="chips">
        {TENORS.map((t) => (
          <button key={t} id={`ten-${t}`} className="chip" aria-pressed={tenors.has(String(t))} onClick={() => toggle(tenors, String(t), setTenors)}>
            {t}y
            <b>{tenorCounts[String(t)] || 0}</b>
          </button>
        ))}
      </div>

      <div ref={chartEl} className="chart" role="img" aria-label="Scatter of bonds by z-score and spread percentile" />

      {bonds.length > 0 && (
        <>
          <div className="figs">
            <div className="fig key"><div className="n">{list.length.toLocaleString()}</div><div className="t">bonds on the chart</div></div>
            <div className="fig"><div className="n">{quadrants[1]}</div><div className="t">wide on both (top right)</div></div>
            <div className="fig"><div className="n">{quadrants[2]}</div><div className="t">tight on both (bottom left)</div></div>
            <div className="fig"><div className="n">{quadrants[0] + quadrants[3]}</div><div className="t">split signals (other two)</div></div>
          </div>
          <p className="note">
            Only bonds flagged on-the-run for the {win} window are shown.{" "}
            {noHistory > 0 && `${noHistory} more lack enough history for a ${win} score. `}
            Z-scores beyond ±3 sit on the edge; hover to see the true value. Labels hide where tickers would overlap.
          </p>

          <h2>Bonds on the chart</h2>
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  {cols.map((c) => {
                    const active = sort.key === c.key;
                    return (
                      <th
                        key={c.key}
                        className={c.num ? "num" : undefined}
                        aria-sort={active ? (sort.dir < 0 ? "descending" : "ascending") : "none"}
                      >
                        <button type="button" className={active ? "sort on" : "sort"} onClick={() => sortBy(c.key)}>
                          {c.label}
                          <span aria-hidden="true">{active ? (sort.dir < 0 ? "↓" : "↑") : "↕"}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => {
                  const g = GROUPS.find((x) => x.key === groupOf(b.sector));
                  return (
                    <tr key={b.cusip}>
                      <td data-l="Ticker"><b>{b.ticker}</b></td>
                      <td data-l="Bond">{b.description}</td>
                      <td data-l="Rating">{ratingLabel(b.rating)}</td>
                      <td data-l="Sector"><span className="dot" style={{ background: `var(${g?.color})` }} />{sectorLabel(b.sector)}</td>
                      <td data-l="Bench">{b.benchIndex} {b.tenor}y</td>
                      <td data-l="OAS" className="num">{fx(b.oas, 0)}</td>
                      <td data-l="Price" className="num">{fx(b.price, 2)}</td>
                      <td data-l="Z" className="num">{fx(b.z[win], 2)}</td>
                      <td data-l="Pctile" className="num">{fx(b.pct[win], 0)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="note">
            {`Sorted by ${cols.find((c) => c.key === sort.key)?.label}, ${sort.dir < 0 ? "highest first" : "lowest first"}. `}
            {list.length > 150 ? `Showing 150 of ${list.length.toLocaleString()}; narrow the filters to see others.` : ""}
          </p>
        </>
      )}
    </>
  );
}
