"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import { GROUPS, RATINGS, groupOf, ratingBucket, ratingLabel, sectorLabel } from "@/lib/bonds";
import {
  BASIS_WINDOWS,
  MIN_OBS,
  zScore,
  type BasisName,
  type BasisPoint,
  type BasisResponse,
  type BasisSeriesResponse,
  type BasisWindow,
} from "@/lib/basis";

const DEFAULT_DATE = "2026-09-04";
const SIGMAS = [1.5, 2, 2.5, 3];
const MAX_CHARTS = 40;
type Family = "all" | "IG" | "HY";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fx = (x: number | null | undefined, d = 0) => (x == null ? "–" : x.toFixed(d));
const signed = (x: number | null | undefined, d = 0) =>
  x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`;
const prettyDate = (s?: string) =>
  s ? new Date(`${s}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "–";

function cssColor(variable: string): string {
  const el = document.createElement("i");
  el.style.color = `var(${variable})`;
  document.body.appendChild(el);
  const c = getComputedStyle(el).color;
  el.remove();
  return c;
}
function palette() {
  return {
    ink: cssColor("--ink"), ink2: cssColor("--ink2"), line: cssColor("--line"), axis: cssColor("--axis"),
    bg: cssColor("--bg"), above: cssColor("--s8"), below: cssColor("--s1"),
  };
}
const tipBox = (bg: string, line: string, ink: string) => ({
  backgroundColor: bg,
  borderColor: line,
  textStyle: { color: ink },
  extraCssText: "box-shadow:0 6px 24px rgba(0,0,0,.15);border-radius:8px;padding:12px 14px",
});
const row = (ink2: string, a: string, v: string) =>
  `<tr><td style="color:${ink2};padding:1px 12px 1px 0">${a}</td><td style="text-align:right">${v}</td></tr>`;

// ---------- Small multiple: one issuer's basis over time ----------
function IssuerChart({ name, points, win, sigma, theme }: { name: BasisName; points?: BasisPoint[]; win: BasisWindow; sigma: number; theme: number }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<echarts.EChartsType | null>(null);

  useEffect(() => {
    if (!el.current) return;
    chart.current = echarts.init(el.current, null, { renderer: "canvas" });
    const ro = new ResizeObserver(() => chart.current?.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      chart.current?.dispose();
      chart.current = null;
    };
  }, []);

  useEffect(() => {
    const c = chart.current;
    if (!c || !points) return;
    const p = palette();
    const { mean, std } = name.stats[win];
    const lo = mean != null && std != null ? mean - sigma * std : null;
    const hi = mean != null && std != null ? mean + sigma * std : null;
    // Dates where the paired benchmark bond changed (roll).
    const rolls = points.filter((pt, i) => i > 0 && pt.bondCusip !== points[i - 1].bondCusip).map((pt) => pt.date);

    c.setOption(
      {
        animation: false,
        grid: { left: 44, right: 14, top: 14, bottom: 26 },
        tooltip: {
          trigger: "axis",
          confine: true,
          ...tipBox(p.bg, p.line, p.ink),
          formatter: (params: unknown) => {
            const first = (Array.isArray(params) ? params[0] : params) as { dataIndex: number };
            const pt = points[first.dataIndex];
            if (!pt) return "";
            return `<div style="font-size:13px;line-height:1.4;max-width:300px;white-space:normal">
              <div style="font-weight:700">${esc(name.company)} · ${prettyDate(pt.date)}</div>
              <div style="color:${p.ink2};margin-bottom:6px">5y benchmark: <b style="color:${p.ink}">${esc(pt.bondDesc)}</b> (${esc(pt.bondCusip)})</div>
              <table style="border-collapse:collapse;width:100%">
                ${row(p.ink2, "Basis (CDS − bond)", `<b>${signed(pt.basis)} bp</b>`)}
                ${row(p.ink2, "5y CDS", `${fx(pt.cds)} bp`)}
                ${row(p.ink2, "Bond OAS", `${fx(pt.bondOas)} bp`)}
                ${row(p.ink2, "Bond price", fx(pt.bondPrice, 2))}
                ${row(p.ink2, "Bond maturity", `${fx(pt.bondMaturityYrs, 1)} yrs`)}
                ${row(p.ink2, `${esc(name.cdxIndex) || "CDX"} index`, `${fx(pt.cdxSpread)} bp`)}
                ${row(p.ink2, "Bond index OAS", `${fx(pt.bondIndexOas)} bp`)}
                ${mean != null ? row(p.ink2, `${win} mean ± ${sigma}σ`, `${fx(mean)} (${fx(lo)} to ${fx(hi)})`) : ""}
              </table></div>`;
          },
        },
        xAxis: {
          type: "time",
          axisLine: { lineStyle: { color: p.axis } },
          axisTick: { show: false },
          axisLabel: { color: p.ink2, fontSize: 11, hideOverlap: true },
          splitLine: { show: false },
        },
        yAxis: {
          type: "value",
          scale: true,
          axisLabel: { color: p.ink2, fontSize: 11 },
          splitLine: { lineStyle: { color: p.line } },
        },
        series: [
          {
            type: "line",
            showSymbol: false,
            lineStyle: { width: 2, color: p.ink },
            itemStyle: { color: p.ink },
            data: points.map((pt) => [pt.date, pt.basis]),
            markArea:
              lo != null && hi != null
                ? { silent: true, itemStyle: { color: p.axis, opacity: 0.25 }, data: [[{ yAxis: lo }, { yAxis: hi }]] }
                : undefined,
            markLine: {
              silent: true,
              symbol: "none",
              label: { show: false },
              data: [
                ...(mean != null ? [{ yAxis: mean, lineStyle: { color: p.ink2, type: "dashed" as const, width: 1 } }] : []),
                ...rolls.map((d) => ({ xAxis: d, lineStyle: { color: p.axis, type: "dotted" as const, width: 1 } })),
              ],
            },
          },
        ],
      } as echarts.EChartsOption,
      { notMerge: true },
    );
  }, [points, name, win, sigma, theme]);

  const z = zScore(name, win);
  return (
    <div className="issuer">
      <div className="issuer-head">
        <div>
          <b>{name.company}</b> <span className="muted">{name.family} · {ratingLabel(name.bondRating)} · {sectorLabel(name.bondSector)}</span>
        </div>
        <div className="issuer-nums">
          <span>{signed(name.basis)} bp</span>
          <span className={z != null && z > 0 ? "zpos" : "zneg"}>{z == null ? "–" : `${signed(z, 1)}σ`}</span>
        </div>
      </div>
      <div className="issuer-chart">
        {/* ECharts owns this element's contents; keep React children out of it. */}
        <div ref={el} className="issuer-canvas" />
        {!points && <span className="muted loading">Loading history…</span>}
      </div>
    </div>
  );
}

// ---------- Main ----------
export default function Basis() {
  const [date, setDate] = useState(DEFAULT_DATE);
  const [data, setData] = useState<BasisResponse | null>(null);
  const [status, setStatus] = useState<{ text: string; err: boolean }>({ text: "Loading basis…", err: false });
  const [win, setWin] = useState<BasisWindow>("1y");
  const [sigma, setSigma] = useState(2);
  const [family, setFamily] = useState<Family>("all");
  const [sectors, setSectors] = useState<Set<string>>(() => new Set(GROUPS.map((g) => g.key)));
  const [ratings, setRatings] = useState<Set<string>>(() => new Set(RATINGS.map((r) => r.key)));
  const [minCds, setMinCds] = useState(0);
  const [dislocatedOnly, setDislocatedOnly] = useState(true);
  const [query, setQuery] = useState("");
  const [series, setSeries] = useState<Record<string, BasisPoint[]>>({});
  const [seriesKey, setSeriesKey] = useState("");
  const [theme, setTheme] = useState(0);

  const rangeEl = useRef<HTMLDivElement>(null);
  const rangeChart = useRef<echarts.EChartsType | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const ctrl = new AbortController();
    setStatus({ text: `Querying BigQuery for ${date}…`, err: false });
    fetch(`/api/basis?date=${date}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
        return body as BasisResponse;
      })
      .then((body) => {
        setData(body);
        setSeries({});
        setSeriesKey("");
        setStatus(
          body.names.length
            ? { text: `${body.names.length} paired bond–CDS names on ${prettyDate(body.date)}`, err: false }
            : { text: `No paired names on or before ${date}.`, err: true },
        );
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setData(null);
        setStatus({ text: `Couldn't load basis data: ${e.message}`, err: true });
      });
    return () => ctrl.abort();
  }, [date]);

  useEffect(() => {
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const bump = () => setTheme((t) => t + 1);
    mq.addEventListener("change", bump);
    return () => mq.removeEventListener("change", bump);
  }, []);

  const names = useMemo(() => data?.names ?? [], [data]);

  const { list, counts, scored } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const counts = { sector: {} as Record<string, number>, rating: {} as Record<string, number>, family: { IG: 0, HY: 0 } as Record<string, number> };
    const list: BasisName[] = [];
    let scored = 0;
    for (const n of names) {
      const z = zScore(n, win);
      if (z == null) continue;
      scored++;
      if (n.cds < minCds) continue;
      if (dislocatedOnly && Math.abs(z) < sigma) continue;
      const g = groupOf(n.bondSector);
      const rb = ratingBucket(n.bondRating);
      counts.family[n.family]++;
      if (family !== "all" && n.family !== family) continue;
      counts.sector[g] = (counts.sector[g] || 0) + 1;
      counts.rating[rb] = (counts.rating[rb] || 0) + 1;
      if (!sectors.has(g) || !ratings.has(rb)) continue;
      if (q && !`${n.company} ${n.cdsTicker} ${n.bondTicker} ${n.bondDesc}`.toLowerCase().includes(q)) continue;
      list.push(n);
    }
    list.sort((a, b) => b.basis - a.basis); // largest basis first
    return { list, counts, scored };
  }, [names, win, sigma, minCds, dislocatedOnly, family, sectors, ratings, query]);

  const highlights = useMemo(
    () => [...list].sort((a, b) => Math.abs(zScore(b, win) ?? 0) - Math.abs(zScore(a, win) ?? 0)).slice(0, 4),
    [list, win],
  );

  // Fetch history for the names on screen (first MAX_CHARTS).
  const charted = list.slice(0, MAX_CHARTS);
  const wantKey = data ? `${data.date}|${win}|${charted.map((n) => n.redCode).join(",")}` : "";
  useEffect(() => {
    if (!data || !charted.length || wantKey === seriesKey) return;
    const missing = charted.filter((n) => !series[`${win}:${n.redCode}`]);
    if (!missing.length) {
      setSeriesKey(wantKey);
      return;
    }
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      fetch(`/api/basis/series?date=${data.date}&window=${win}&reds=${missing.map((n) => n.redCode).join(",")}`, { signal: ctrl.signal })
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
          return body as BasisSeriesResponse;
        })
        .then((body) => {
          setSeries((prev) => {
            const next = { ...prev };
            for (const n of missing) next[`${win}:${n.redCode}`] = body.series[n.redCode] ?? [];
            return next;
          });
          setSeriesKey(wantKey);
        })
        .catch((e: Error) => {
          if (e.name !== "AbortError") setStatus({ text: `Couldn't load history: ${e.message}`, err: true });
        });
    }, 250);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [wantKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Top chart: each name's normal range (mean ± kσ) with today's basis.
  useEffect(() => {
    if (!rangeEl.current) return;
    if (!rangeChart.current) rangeChart.current = echarts.init(rangeEl.current, null, { renderer: "canvas" });
    const c = rangeChart.current;
    c.resize();
    const p = palette();
    const rows = [...list].reverse(); // ECharts category axis runs bottom-up; largest basis on top
    const cats = rows.map((n) => n.company);
    const band = rows.map((n, i) => {
      const { mean, std } = n.stats[win];
      return [i, (mean as number) - sigma * (std as number), (mean as number) + sigma * (std as number), mean as number];
    });
    const now = rows.map((n) => {
      const z = zScore(n, win) as number;
      return { value: [n.basis, n.company], name: n.redCode, itemStyle: { color: z > 0 ? p.above : p.below } };
    });
    const byRed = new Map(rows.map((n) => [n.redCode, n]));

    c.setOption(
      {
        animation: false,
        grid: { left: 150, right: 24, top: 30, bottom: 30 },
        tooltip: {
          trigger: "item",
          confine: true,
          ...tipBox(p.bg, p.line, p.ink),
          formatter: (prm: unknown) => {
            const d = prm as { dataIndex: number; seriesIndex: number; name?: string };
            const n = d.seriesIndex === 1 ? byRed.get(String(d.name)) : rows[d.dataIndex];
            if (!n) return "";
            const s = n.stats[win];
            const z = zScore(n, win);
            return `<div style="font-size:13px;line-height:1.4;max-width:320px;white-space:normal">
              <div style="font-weight:700;font-size:15px">${esc(n.company)}</div>
              <div style="color:${p.ink2}">${esc(n.cdxIndex) || n.family} · CDS ${esc(n.cdsTicker)} ${esc(n.cdsTier)} · ${esc(sectorLabel(n.bondSector))}</div>
              <div style="color:${p.ink2};margin:4px 0 6px">5y benchmark: <b style="color:${p.ink}">${esc(n.bondDesc)}</b> (${esc(n.bondCusip)})</div>
              <table style="border-collapse:collapse;width:100%">
                ${row(p.ink2, "Basis (CDS − bond)", `<b>${signed(n.basis)} bp</b>`)}
                ${row(p.ink2, `Z-score (${win})`, `<b>${signed(z, 2)}σ</b>`)}
                ${row(p.ink2, `${win} mean / std`, `${fx(s.mean)} / ${fx(s.std, 1)} bp (${s.n} days)`)}
                ${row(p.ink2, "5y CDS", `${fx(n.cds)} bp`)}
                ${row(p.ink2, "Bond OAS", `${fx(n.bondOas)} bp`)}
                ${row(p.ink2, "Bond price", fx(n.bondPrice, 2))}
                ${row(p.ink2, "Bond rating / CDS rating", `${esc(ratingLabel(n.bondRating))} / ${esc(n.cdsRating) || "–"}`)}
                ${row(p.ink2, "Bond maturity", `${fx(n.bondMaturityYrs, 1)} yrs`)}
                ${row(p.ink2, "Outstanding", `$${fx(n.bondOutstandingBn, 2)}bn`)}
                ${row(p.ink2, `${esc(n.cdxIndex) || "CDX"} index`, `${fx(n.cdxSpread)} bp`)}
              </table></div>`;
          },
        },
        xAxis: {
          type: "value",
          name: "Basis (bp)",
          nameLocation: "middle",
          nameGap: 22,
          nameTextStyle: { color: p.ink2, fontSize: 12 },
          axisLabel: { color: p.ink2, fontSize: 11 },
          splitLine: { lineStyle: { color: p.line } },
        },
        yAxis: {
          type: "category",
          data: cats,
          axisLabel: { color: p.ink, fontSize: 12, width: 140, overflow: "truncate" },
          axisTick: { show: false },
          axisLine: { lineStyle: { color: p.axis } },
        },
        series: [
          {
            type: "custom",
            data: band,
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            renderItem: ((_params: unknown, api: any) => {
              const y = api.value(0) as number;
              const a = api.coord([api.value(1), y]);
              const b = api.coord([api.value(2), y]);
              const m = api.coord([api.value(3), y]);
              const h = 10;
              return {
                type: "group",
                children: [
                  { type: "rect", shape: { x: a[0], y: a[1] - h / 2, width: Math.max(1, b[0] - a[0]), height: h, r: 3 }, style: { fill: p.axis, opacity: 0.45 } },
                  { type: "rect", shape: { x: m[0] - 1, y: m[1] - h / 2 - 2, width: 2, height: h + 4 }, style: { fill: p.ink2 } },
                ],
              };
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
            }) as any,
            encode: { x: [1, 2, 3], y: 0 },
          },
          { type: "scatter", data: now, symbolSize: 11, itemStyle: { borderColor: p.bg, borderWidth: 2 }, z: 3 },
        ],
      } as echarts.EChartsOption,
      { notMerge: true },
    );
  }, [list, win, sigma, theme]);

  useEffect(() => {
    if (!rangeEl.current) return;
    const ro = new ResizeObserver(() => rangeChart.current?.resize());
    ro.observe(rangeEl.current);
    return () => {
      ro.disconnect();
      rangeChart.current?.dispose();
      rangeChart.current = null;
    };
  }, []);

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };
  const clearAll = () => {
    setFamily("all");
    setSectors(new Set(GROUPS.map((g) => g.key)));
    setRatings(new Set(RATINGS.map((r) => r.key)));
    setMinCds(0);
    setSigma(2);
    setDislocatedOnly(true);
    setQuery("");
  };

  return (
    <>
      <div className={status.err ? "status err" : "status"}>{status.text}</div>

      <div className="ctl">
        <div className="grp">
          <span>Norm period</span>
          <div className="seg">
            {BASIS_WINDOWS.map((w) => (
              <button key={w} id={`w${w}`} aria-pressed={win === w} onClick={() => setWin(w)}>{w}</button>
            ))}
          </div>
        </div>
        <div className="grp">
          <span>Dislocation threshold</span>
          <div className="seg">
            {SIGMAS.map((s) => (
              <button key={s} id={`sig${s}`} aria-pressed={sigma === s} onClick={() => setSigma(s)}>{s}σ</button>
            ))}
          </div>
        </div>
        <div className="grp">
          <span>As of</span>
          <input id="asof" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grp">
          <span>Min CDS spread (bp)</span>
          <input id="mincds" type="number" min={0} step={5} value={minCds} onChange={(e) => setMinCds(Math.max(0, parseFloat(e.target.value) || 0))} />
        </div>
        <div className="grp">
          <span>Company or ticker</span>
          <input id="q" className="search" type="search" placeholder="e.g. Boeing" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <label className="check">
          <input id="disloc" type="checkbox" checked={dislocatedOnly} onChange={(e) => setDislocatedOnly(e.target.checked)} />
          Dislocated only
        </label>
        <button className="reset" onClick={clearAll}>Clear all filters</button>
      </div>

      <div className="lbl">Index</div>
      <div className="seg grade">
        {([["all", "All"], ["IG", `CDX IG (${counts.family.IG})`], ["HY", `CDX HY (${counts.family.HY})`]] as const).map(([k, l]) => (
          <button key={k} id={`fam-${k}`} aria-pressed={family === k} onClick={() => setFamily(k)}>{l}</button>
        ))}
      </div>
      <div className="lbl">Sector</div>
      <div className="chips">
        {GROUPS.map((g) => (
          <button key={g.key} id={`sec-${g.key}`} className="chip" aria-pressed={sectors.has(g.key)} onClick={() => toggle(sectors, g.key, setSectors)}>
            <i style={{ background: `var(${g.color})` }} />
            {g.name}
            <b>{counts.sector[g.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="lbl">Bond rating</div>
      <div className="chips">
        {RATINGS.map((r) => (
          <button key={r.key} id={`rat-${r.key}`} className="chip" aria-pressed={ratings.has(r.key)} onClick={() => toggle(ratings, r.key, setRatings)}>
            {r.name}
            <b>{counts.rating[r.key] || 0}</b>
          </button>
        ))}
      </div>

      {names.length > 0 && (
        <>
          <h2>Most dislocated</h2>
          {highlights.length ? (
            <div className="figs">
              {highlights.map((n, i) => {
                const z = zScore(n, win) as number;
                const s = n.stats[win];
                return (
                  <div key={n.redCode} className={i === 0 ? "fig key" : "fig"}>
                    <div className="n">{signed(z, 1)}σ</div>
                    <div className="t">
                      <b>{n.company}</b>: basis {signed(n.basis)} bp vs {win} norm {signed(s.mean)} bp
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="note">No names meet these filters.</p>
          )}
          <p className="note">
            Basis = 5y CDS spread − OAS of the ~5y benchmark bond. {dislocatedOnly ? `Showing names ${sigma}σ or more from their ${win} mean` : `Showing all names with enough ${win} history`}: {list.length} of {scored}.
            {" "}Names need {MIN_OBS[win]}+ paired days in the period to be scored.
          </p>
        </>
      )}

      <h2>Basis against its normal range</h2>
      <p className="note">Shaded bar: {win} mean ± {sigma}σ, with the mean marked. Dot: basis on {prettyDate(data?.date)}, red above the range, blue below. Largest basis at the top.</p>
      <div ref={rangeEl} className="range-chart" style={{ height: Math.max(160, list.length * 26 + 70) }} />

      {list.length > 0 && (
        <>
          <h2>History by issuer</h2>
          <p className="note">
            Daily basis over the {win} period, largest basis first. Shaded band: mean ± {sigma}σ; dashed line: mean; dotted verticals: the paired 5y benchmark bond rolled. Hover for the bond paired on each day.
            {list.length > MAX_CHARTS && ` Showing the first ${MAX_CHARTS} of ${list.length}; narrow the filters to see others.`}
          </p>
          <div className="issuers">
            {charted.map((n) => (
              <IssuerChart key={n.redCode} name={n} points={series[`${win}:${n.redCode}`]} win={win} sigma={sigma} theme={theme} />
            ))}
          </div>
        </>
      )}
    </>
  );
}
