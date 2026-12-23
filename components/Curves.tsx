"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  CDS_GROUPS,
  CDS_RATINGS,
  CURVE_MIN_OBS,
  CURVE_WINDOWS,
  cdsGroupOf,
  cdsRatingBucket,
  curveZ,
  type CurveName,
  type CurvePoint,
  type CurveSeriesResponse,
  type CurvesResponse,
  type CurveWindow,
} from "@/lib/curves";

const DEFAULT_DATE = "2026-09-04";
const SIGMAS = [1.5, 2, 2.5, 3];
const MAX_CHARTS = 40;
type Grade = "all" | "IG" | "HY";
type Coupon = "all" | "100" | "500";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fx = (x: number | null | undefined, d = 2) => (x == null ? "–" : x.toFixed(d));
const signed = (x: number | null | undefined, d = 2) =>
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
const palette = () => ({
  ink: cssColor("--ink"), ink2: cssColor("--ink2"), line: cssColor("--line"), axis: cssColor("--axis"), bg: cssColor("--bg"),
  above: cssColor("--s8"), below: cssColor("--s1"),
});
const tipBox = (bg: string, line: string, ink: string) => ({
  backgroundColor: bg, borderColor: line, textStyle: { color: ink },
  extraCssText: "box-shadow:0 6px 24px rgba(0,0,0,.15);border-radius:8px;padding:12px 14px",
});
const row = (ink2: string, a: string, v: string) =>
  `<tr><td style="color:${ink2};padding:1px 12px 1px 0">${a}</td><td style="text-align:right">${v}</td></tr>`;

function NameChart({ n, points, win, sigma, theme }: { n: CurveName; points?: CurvePoint[]; win: CurveWindow; sigma: number; theme: number }) {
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
    const { mean, std } = n.stats[win];
    const lo = mean != null && std != null ? mean - sigma * std : null;
    const hi = mean != null && std != null ? mean + sigma * std : null;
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
              <div style="font-weight:700">${esc(n.ticker)} · ${esc(n.name)}</div>
              <div style="color:${p.ink2};margin-bottom:6px">${prettyDate(pt.date)} · ${pt.coupon}bp coupon</div>
              <table style="border-collapse:collapse;width:100%">
                ${row(p.ink2, "5y − 2y upfront", `<b>${signed(pt.slope)} pts</b>`)}
                ${row(p.ink2, "5y upfront", `${signed(pt.u5)} pts`)}
                ${row(p.ink2, "2y upfront", `${signed(pt.u2)} pts`)}
                ${row(p.ink2, "5y spread", `${fx(pt.s5, 0)} bp`)}
                ${row(p.ink2, "2y spread", `${fx(pt.s2, 0)} bp`)}
                ${mean != null ? row(p.ink2, `${win} mean ± ${sigma}σ`, `${fx(mean)} (${fx(lo)} to ${fx(hi)})`) : ""}
              </table></div>`;
          },
        },
        xAxis: { type: "time", axisLine: { lineStyle: { color: p.axis } }, axisTick: { show: false }, axisLabel: { color: p.ink2, fontSize: 11, hideOverlap: true }, splitLine: { show: false } },
        yAxis: { type: "value", scale: true, axisLabel: { color: p.ink2, fontSize: 11 }, splitLine: { lineStyle: { color: p.line } } },
        series: [
          {
            type: "line",
            showSymbol: false,
            lineStyle: { width: 2, color: p.ink },
            itemStyle: { color: p.ink },
            data: points.map((pt) => [pt.date, pt.slope]),
            markArea: lo != null && hi != null ? { silent: true, itemStyle: { color: p.axis, opacity: 0.25 }, data: [[{ yAxis: lo }, { yAxis: hi }]] } : undefined,
            markLine: mean != null ? { silent: true, symbol: "none", label: { show: false }, data: [{ yAxis: mean, lineStyle: { color: p.ink2, type: "dashed", width: 1 } }] } : undefined,
          },
        ],
      } as echarts.EChartsOption,
      { notMerge: true },
    );
  }, [points, n, win, sigma, theme]);

  const z = curveZ(n, win);
  return (
    <div className="issuer">
      <div className="issuer-head">
        <div>
          <b>{n.ticker}</b> <span className="muted">{n.name} · {n.rating || "NR"} · {n.sector}</span>
        </div>
        <div className="issuer-nums">
          <span>{signed(n.slope)} pts</span>
          <span className={z != null && z > 0 ? "zpos" : "zneg"}>{z == null ? "–" : `${signed(z, 1)}σ`}</span>
        </div>
      </div>
      <div className="issuer-chart">
        <div ref={el} className="issuer-canvas" />
        {!points && <span className="muted loading">Loading history…</span>}
      </div>
    </div>
  );
}

export default function Curves() {
  const [date, setDate] = useState(DEFAULT_DATE);
  const [data, setData] = useState<CurvesResponse | null>(null);
  const [status, setStatus] = useState<{ text: string; err: boolean }>({ text: "Loading CDS curves…", err: false });
  const [win, setWin] = useState<CurveWindow>("2y");
  const [sigma, setSigma] = useState(2);
  const [grade, setGrade] = useState<Grade>("all");
  const [coupon, setCoupon] = useState<Coupon>("all");
  const [sectors, setSectors] = useState<Set<string>>(() => new Set(CDS_GROUPS.map((g) => g.key)));
  const [ratings, setRatings] = useState<Set<string>>(() => new Set(CDS_RATINGS.map((r) => r.key)));
  const [minSpread, setMinSpread] = useState(0);
  const [query, setQuery] = useState("");
  const [dislocatedOnly, setDislocatedOnly] = useState(true);
  const [series, setSeries] = useState<Record<string, CurvePoint[]>>({});
  const [seriesKey, setSeriesKey] = useState("");
  const [theme, setTheme] = useState(0);
  const scatterEl = useRef<HTMLDivElement>(null);
  const scatter = useRef<echarts.EChartsType | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const ctrl = new AbortController();
    setStatus({ text: `Querying BigQuery for ${date}…`, err: false });
    fetch(`/api/curves?date=${date}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
        return body as CurvesResponse;
      })
      .then((body) => {
        setData(body);
        setSeries({});
        setSeriesKey("");
        setStatus(
          body.names.length
            ? { text: `${body.names.length} CDS names with 2y and 5y quotes on ${prettyDate(body.date)}`, err: false }
            : { text: `No CDS curves on or before ${date}.`, err: true },
        );
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setData(null);
        setStatus({ text: `Couldn't load CDS curves: ${e.message}`, err: true });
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

  // Filters shared by the scatter and the time series.
  const { list, counts } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const counts = { sector: {} as Record<string, number>, rating: {} as Record<string, number> };
    const list: CurveName[] = [];
    for (const n of names) {
      if ((n.s5 ?? 0) < minSpread) continue;
      if (coupon !== "all" && String(n.coupon) !== coupon) continue;
      const rb = cdsRatingBucket(n.rating);
      const g = cdsGroupOf(n.sector);
      const gr = CDS_RATINGS.find((r) => r.key === rb)?.grade;
      if (grade !== "all" && gr !== grade) continue;
      counts.sector[g] = (counts.sector[g] || 0) + 1;
      counts.rating[rb] = (counts.rating[rb] || 0) + 1;
      if (!sectors.has(g) || !ratings.has(rb)) continue;
      if (q && !`${n.ticker} ${n.name}`.toLowerCase().includes(q)) continue;
      list.push(n);
    }
    return { list, counts };
  }, [names, minSpread, coupon, grade, sectors, ratings, query]);

  // Time series: most dislocated vs own history first.
  const ranked = useMemo(() => {
    const scored = list.filter((n) => curveZ(n, win) != null);
    const kept = dislocatedOnly ? scored.filter((n) => Math.abs(curveZ(n, win) as number) >= sigma) : scored;
    return kept.sort((a, b) => Math.abs(curveZ(b, win) as number) - Math.abs(curveZ(a, win) as number));
  }, [list, win, sigma, dislocatedOnly]);
  const dislocatedReds = useMemo(
    () => new Set(list.filter((n) => Math.abs(curveZ(n, win) ?? 0) >= sigma).map((n) => n.redCode)),
    [list, win, sigma],
  );

  const charted = ranked.slice(0, MAX_CHARTS);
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
      fetch(`/api/curves/series?date=${data.date}&window=${win}&reds=${missing.map((n) => n.redCode).join(",")}`, { signal: ctrl.signal })
        .then(async (r) => {
          const body = await r.json();
          if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
          return body as CurveSeriesResponse;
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

  // Scatter: x = 5y points upfront, y = 5y − 2y.
  useEffect(() => {
    if (!scatterEl.current) return;
    if (!scatter.current) scatter.current = echarts.init(scatterEl.current, null, { renderer: "canvas" });
    const c = scatter.current;
    const p = palette();
    const colors: Record<string, string> = {};
    CDS_GROUPS.forEach((g) => (colors[g.key] = cssColor(g.color)));
    const tip = (n: CurveName) => {
      const z = curveZ(n, win);
      const s = n.stats[win];
      return `<div style="font-size:13px;line-height:1.4;max-width:300px;white-space:normal">
        <div style="font-weight:700;font-size:15px">${esc(n.ticker)} · ${esc(n.name)}</div>
        <div style="color:${p.ink2};margin:2px 0 6px">${esc(n.sector)} · Markit implied ${esc(n.rating || "NR")} · ${n.coupon}bp coupon</div>
        <table style="border-collapse:collapse;width:100%">
          ${row(p.ink2, "5y upfront", `<b>${signed(n.u5)} pts</b>`)}
          ${row(p.ink2, "5y − 2y upfront", `<b>${signed(n.slope)} pts</b>`)}
          ${row(p.ink2, "2y upfront", `${signed(n.u2)} pts`)}
          ${row(p.ink2, "5y / 2y spread", `${fx(n.s5, 0)} / ${fx(n.s2, 0)} bp`)}
          ${row(p.ink2, `Slope z-score (${win})`, `${signed(z, 2)}σ`)}
          ${row(p.ink2, `${win} slope mean / std`, `${fx(s.mean)} / ${fx(s.std)} pts`)}
          ${row(p.ink2, "Quote depth (5y)", fx(n.depth, 0))}
        </table></div>`;
    };
    const series = CDS_GROUPS.filter((g) => sectors.has(g.key)).map((g) => ({
      name: g.name,
      type: "scatter" as const,
      symbolSize: 8,
      itemStyle: { color: colors[g.key], opacity: 0.9, borderColor: p.bg, borderWidth: 1 },
      emphasis: { scale: 1.5 },
      label: {
        show: true,
        position: "right" as const,
        distance: 3,
        color: p.ink2,
        fontSize: 11,
        formatter: (prm: { data?: unknown }) => (prm.data as { n: CurveName }).n.ticker,
      },
      labelLayout: { hideOverlap: true },
      data: list
        .filter((n) => cdsGroupOf(n.sector) === g.key)
        .map((n) =>
          dislocatedReds.has(n.redCode)
            ? { value: [n.u5, n.slope], n, symbolSize: 12, itemStyle: { borderColor: p.ink, borderWidth: 2 } }
            : { value: [n.u5, n.slope], n },
        ),
    }));
    c.setOption(
      {
        animation: false,
        grid: { left: 54, right: 24, top: 20, bottom: 56 },
        tooltip: {
          trigger: "item",
          confine: true,
          ...tipBox(p.bg, p.line, p.ink),
          formatter: (prm: unknown) => {
            const d = (prm as { data?: { n?: CurveName } }).data;
            return d?.n ? tip(d.n) : "";
          },
        },
        xAxis: {
          type: "value", scale: true, name: "5y points upfront", nameLocation: "middle", nameGap: 32,
          nameTextStyle: { color: p.ink2, fontSize: 13 }, axisLine: { lineStyle: { color: p.axis } }, axisTick: { show: false },
          axisLabel: { color: p.ink2 }, splitLine: { lineStyle: { color: p.line } },
        },
        yAxis: {
          type: "value", scale: true, name: "5y − 2y upfront (pts)", nameLocation: "middle", nameGap: 38,
          nameTextStyle: { color: p.ink2, fontSize: 13 }, axisLine: { lineStyle: { color: p.axis } }, axisTick: { show: false },
          axisLabel: { color: p.ink2 }, splitLine: { lineStyle: { color: p.line } },
        },
        series,
      } as echarts.EChartsOption,
      { notMerge: true },
    );
  }, [list, win, sectors, dislocatedReds, theme]);

  useEffect(() => {
    if (!scatterEl.current) return;
    const ro = new ResizeObserver(() => scatter.current?.resize());
    ro.observe(scatterEl.current);
    return () => {
      ro.disconnect();
      scatter.current?.dispose();
      scatter.current = null;
    };
  }, []);

  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };
  const pickGrade = (g: Grade) => {
    setGrade(g);
    setRatings(new Set(CDS_RATINGS.filter((r) => g === "all" || r.grade === g).map((r) => r.key)));
  };
  const clearAll = () => {
    setGrade("all");
    setCoupon("all");
    setSectors(new Set(CDS_GROUPS.map((g) => g.key)));
    setRatings(new Set(CDS_RATINGS.map((r) => r.key)));
    setMinSpread(0);
    setSigma(2);
    setDislocatedOnly(true);
    setQuery("");
  };

  return (
    <>
      <div className={status.err ? "status err" : "status"}>{status.text}</div>

      <div className="ctl">
        <div className="grp">
          <span>History period</span>
          <div className="seg">
            {CURVE_WINDOWS.map((w) => (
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
          <span>Min 5y spread (bp)</span>
          <input id="minspread" type="number" min={0} step={5} value={minSpread} onChange={(e) => setMinSpread(Math.max(0, parseFloat(e.target.value) || 0))} />
        </div>
        <div className="grp">
          <span>Ticker or name</span>
          <input id="q" className="search" type="search" placeholder="e.g. LLY" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="reset" onClick={clearAll}>Clear all filters</button>
      </div>

      <div className="lbl">Grade (Markit implied rating)</div>
      <div className="seg grade">
        {([["all", "All"], ["IG", "Investment grade"], ["HY", "High yield"]] as const).map(([k, l]) => (
          <button key={k} id={`grade-${k}`} aria-pressed={grade === k} onClick={() => pickGrade(k)}>{l}</button>
        ))}
      </div>
      <div className="lbl">Running coupon</div>
      <div className="seg grade">
        {([["all", "All"], ["100", "100bp"], ["500", "500bp"]] as const).map(([k, l]) => (
          <button key={k} id={`cpn-${k}`} aria-pressed={coupon === k} onClick={() => setCoupon(k)}>{l}</button>
        ))}
      </div>
      <div className="lbl">Sector</div>
      <div className="chips">
        {CDS_GROUPS.map((g) => (
          <button key={g.key} id={`sec-${g.key}`} className="chip" aria-pressed={sectors.has(g.key)} onClick={() => toggle(sectors, g.key, setSectors)}>
            <i style={{ background: `var(${g.color})` }} />
            {g.name}
            <b>{counts.sector[g.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="lbl">Rating</div>
      <div className="chips">
        {CDS_RATINGS.map((r) => (
          <button key={r.key} id={`rat-${r.key}`} className="chip" aria-pressed={ratings.has(r.key)} onClick={() => toggle(ratings, r.key, setRatings)}>
            {r.name}
            <b>{counts.rating[r.key] || 0}</b>
          </button>
        ))}
      </div>

      <h2>Curve steepness against level</h2>
      <p className="note">
        Each dot is a name on {prettyDate(data?.date)}: 5y points upfront across, 5y minus 2y points upfront up. Larger dots with a dark ring are
        {` ${sigma}σ`}+ from their own {win} slope history. Hover for details. {list.length} names shown.
      </p>
      <div ref={scatterEl} className="chart" role="img" aria-label="Scatter of CDS names by 5y upfront and 5y minus 2y upfront" />

      {names.length > 0 && (
        <>
          <h2>5y − 2y through time</h2>
          <div className="ctl" style={{ marginTop: 0 }}>
            <label className="check">
              <input id="disloc" type="checkbox" checked={dislocatedOnly} onChange={(e) => setDislocatedOnly(e.target.checked)} />
              Dislocated only ({sigma}σ+)
            </label>
          </div>
          <p className="note">
            Most dislocated against its own {win} history first. Shaded band: mean ± {sigma}σ; dashed line: mean. Names need {CURVE_MIN_OBS[win]}+ days
            of both legs in the period. {ranked.length} names
            {ranked.length > MAX_CHARTS ? `; showing the first ${MAX_CHARTS}, narrow the filters to see others` : ""}.
          </p>
          {charted.length ? (
            <div className="issuers">
              {charted.map((n) => (
                <NameChart key={n.redCode} n={n} points={series[`${win}:${n.redCode}`]} win={win} sigma={sigma} theme={theme} />
              ))}
            </div>
          ) : (
            <p className="note">No names meet these filters.</p>
          )}
        </>
      )}
    </>
  );
}
