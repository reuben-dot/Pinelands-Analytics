"use client";

import { useEffect, useMemo, useState } from "react";
import {
  GRADE_TENOR,
  GROUPS,
  MOVE_WINDOWS,
  RATINGS,
  groupOf,
  ratingBucket,
  ratingLabel,
  sectorLabel,
  type Grade,
  type MoveWindow,
  type Mover,
  type MoversResponse,
} from "@/lib/bonds";

const DEFAULT_DATE = "2026-09-04";
const TENORS = [5, 10, 30];
const TOP_N = 25;
type Measure = "spread" | "price";

const fx = (x: number | null, d = 1) => (x == null ? "–" : x.toFixed(d));
const signed = (x: number | null, d = 1) => (x == null ? "–" : `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(d)}`);
const prettyDate = (s?: string) =>
  s ? new Date(`${s}T12:00:00`).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" }) : "–";

export default function Movers() {
  const [date, setDate] = useState(DEFAULT_DATE);
  const [data, setData] = useState<MoversResponse | null>(null);
  const [status, setStatus] = useState<{ text: string; err: boolean }>({ text: "Loading bonds…", err: false });
  const [win, setWin] = useState<MoveWindow>(5);
  const [measure, setMeasure] = useState<Measure>("spread");
  const [sectors, setSectors] = useState<Set<string>>(() => new Set(GROUPS.map((g) => g.key)));
  const [ratings, setRatings] = useState<Set<string>>(() => new Set(RATINGS.map((r) => r.key)));
  const [tenors, setTenors] = useState<Set<string>>(() => new Set(TENORS.map(String)));
  const [otrOnly, setOtrOnly] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const ctrl = new AbortController();
    setStatus({ text: `Querying BigQuery for ${date}…`, err: false });
    fetch(`/api/movers?date=${date}`, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
        return body as MoversResponse;
      })
      .then((body) => {
        setData(body);
        setStatus(
          body.bonds.length
            ? { text: `${body.bonds.length.toLocaleString()} bonds on ${prettyDate(body.date)}`, err: false }
            : { text: `No bonds found on or before ${date}.`, err: true },
        );
      })
      .catch((e: Error) => {
        if (e.name === "AbortError") return;
        setData(null);
        setStatus({ text: `Couldn't load bonds: ${e.message}`, err: true });
      });
    return () => ctrl.abort();
  }, [date]);

  const bonds = useMemo(() => data?.bonds ?? [], [data]);
  const move = (b: Mover) => (measure === "spread" ? b.dOas[win] : b.dPrice[win]);

  const { list, counts } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const counts = { sector: {} as Record<string, number>, rating: {} as Record<string, number>, tenor: {} as Record<string, number> };
    const list: Mover[] = [];
    for (const b of bonds) {
      if (otrOnly && !b.onTheRun) continue;
      const g = groupOf(b.sector);
      const rb = ratingBucket(b.rating);
      const tn = String(b.tenor);
      counts.sector[g] = (counts.sector[g] || 0) + 1;
      counts.rating[rb] = (counts.rating[rb] || 0) + 1;
      counts.tenor[tn] = (counts.tenor[tn] || 0) + 1;
      if (!sectors.has(g) || !ratings.has(rb) || !tenors.has(tn)) continue;
      if (q && !`${b.ticker} ${b.issuer} ${b.description}`.toLowerCase().includes(q)) continue;
      if ((measure === "spread" ? b.dOas[win] : b.dPrice[win]) == null) continue;
      list.push(b);
    }
    return { list, counts };
  }, [bonds, otrOnly, sectors, ratings, tenors, query, measure, win]);

  // Spread: widening is the adverse move. Price: a fall is.
  const ranked = useMemo(() => [...list].sort((a, b) => (move(b) as number) - (move(a) as number)), [list, measure, win]); // eslint-disable-line react-hooks/exhaustive-deps
  const up = ranked.slice(0, TOP_N).filter((b) => (move(b) as number) > 0);
  const down = [...ranked].reverse().slice(0, TOP_N).filter((b) => (move(b) as number) < 0);
  const adverse = measure === "spread" ? up : down;
  const favourable = measure === "spread" ? down : up;

  const stats = useMemo(() => {
    const v = list.map((b) => move(b) as number).sort((a, b) => a - b);
    const median = v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null;
    return { n: v.length, median, ups: v.filter((x) => x > 0).length, downs: v.filter((x) => x < 0).length };
  }, [list, measure, win]); // eslint-disable-line react-hooks/exhaustive-deps

  const allTenors = () => new Set(TENORS.map(String));
  const ratingsOf = (g: Grade) => new Set(RATINGS.filter((r) => r.grade === g).map((r) => r.key));
  const sameSet = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every((x) => b.has(x));
  const grade: Grade | "all" | null =
    ratings.size === RATINGS.length ? "all" : sameSet(ratings, ratingsOf("IG")) ? "IG" : sameSet(ratings, ratingsOf("HY")) ? "HY" : null;
  const pickGrade = (g: Grade | "all") => {
    if (g === "all") {
      setRatings(new Set(RATINGS.map((r) => r.key)));
      setTenors(allTenors());
    } else {
      setRatings(ratingsOf(g));
      setTenors(new Set([String(GRADE_TENOR[g])]));
      setMeasure(g === "IG" ? "spread" : "price");
    }
  };
  const toggle = (set: Set<string>, key: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    apply(next);
  };
  const clearAll = () => {
    setSectors(new Set(GROUPS.map((g) => g.key)));
    setRatings(new Set(RATINGS.map((r) => r.key)));
    setTenors(allTenors());
    setMeasure("spread");
    setOtrOnly(true);
    setQuery("");
  };

  const unit = measure === "spread" ? "bp" : "pts";
  const label =
    measure === "spread"
      ? { adverse: "Widened most", favourable: "Tightened most", now: "OAS", d: "OAS change" }
      : { adverse: "Fell most", favourable: "Rose most", now: "Price", d: "Price change" };
  const since = prettyDate(data?.dates?.[win]);

  const table = (title: string, rows: Mover[], tone: "adverse" | "favourable") => {
    const max = Math.max(1e-9, ...rows.map((b) => Math.abs(move(b) as number)));
    return (
      <div className="mover-block">
        <h2>{title}</h2>
        {rows.length === 0 ? (
          <p className="note">No bonds moved this way with these filters.</p>
        ) : (
          <div className="scroll">
            <table className="stack">
              <thead>
                <tr>
                  <th className="plain">Ticker</th>
                  <th className="plain">Bond</th>
                  <th className="plain">Rating</th>
                  <th className="plain">Sector</th>
                  <th className="plain num">{label.now}</th>
                  <th className="plain num">{label.d}</th>
                  <th className="plain num">{measure === "spread" ? "Price chg" : "OAS chg"}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((b) => {
                  const g = GROUPS.find((x) => x.key === groupOf(b.sector));
                  const m = move(b) as number;
                  return (
                    <tr key={b.cusip}>
                      <td data-l="Ticker"><b>{b.ticker}</b></td>
                      <td data-l="Bond" title={b.issuer}>{b.description}</td>
                      <td data-l="Rating">{ratingLabel(b.rating)}</td>
                      <td data-l="Sector"><span className="dot" style={{ background: `var(${g?.color})` }} />{sectorLabel(b.sector)}</td>
                      <td data-l={label.now} className="num">{measure === "spread" ? fx(b.oas, 0) : fx(b.price, 2)}</td>
                      <td data-l={label.d} className="num move">
                        <span className={`bar ${tone}`} style={{ width: `${(Math.abs(m) / max) * 100}%` }} />
                        <b>{signed(m, measure === "spread" ? 0 : 2)}</b>
                      </td>
                      <td data-l={measure === "spread" ? "Price chg" : "OAS chg"} className="num muted">
                        {measure === "spread" ? signed(b.dPrice[win], 2) : signed(b.dOas[win], 0)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      <div className={status.err ? "status err" : "status"}>{status.text}</div>

      <div className="ctl">
        <div className="grp">
          <span>Period (trading days)</span>
          <div className="seg">
            {MOVE_WINDOWS.map((w) => (
              <button key={w} id={`p${w}`} aria-pressed={win === w} onClick={() => setWin(w)}>
                {w}d
              </button>
            ))}
          </div>
        </div>
        <div className="grp">
          <span>Measure</span>
          <div className="seg">
            <button id="m-spread" aria-pressed={measure === "spread"} onClick={() => setMeasure("spread")}>Spread</button>
            <button id="m-price" aria-pressed={measure === "price"} onClick={() => setMeasure("price")}>Price</button>
          </div>
        </div>
        <div className="grp">
          <span>As of</span>
          <input id="asof" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
        <div className="grp">
          <span>Ticker or issuer</span>
          <input id="q" className="search" type="search" placeholder="e.g. AAPL" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <label className="check">
          <input id="otr" type="checkbox" checked={otrOnly} onChange={(e) => setOtrOnly(e.target.checked)} />
          On-the-run only
        </label>
        <button className="reset" onClick={clearAll}>Clear all filters</button>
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
      <div className="lbl">Grade</div>
      <div className="seg grade">
        {([["all", "All"], ["IG", "Investment grade"], ["HY", "High yield"]] as const).map(([k, l]) => (
          <button key={k} id={`grade-${k}`} aria-pressed={grade === k} onClick={() => pickGrade(k)}>{l}</button>
        ))}
      </div>
      <div className="lbl">Rating</div>
      <div className="chips">
        {RATINGS.map((r) => (
          <button key={r.key} id={`rat-${r.key}`} className="chip" aria-pressed={ratings.has(r.key)} onClick={() => toggle(ratings, r.key, setRatings)}>
            {r.name}
            <b>{counts.rating[r.key] || 0}</b>
          </button>
        ))}
      </div>
      <div className="lbl">Benchmark tenor</div>
      <div className="chips">
        {TENORS.map((t) => (
          <button key={t} id={`ten-${t}`} className="chip" aria-pressed={tenors.has(String(t))} onClick={() => toggle(tenors, String(t), setTenors)}>
            {t}y
            <b>{counts.tenor[String(t)] || 0}</b>
          </button>
        ))}
      </div>

      {bonds.length > 0 && (
        <>
          <div className="figs">
            <div className="fig key">
              <div className="n">{signed(stats.median, measure === "spread" ? 1 : 2)} {unit}</div>
              <div className="t">median {measure === "spread" ? "spread" : "price"} change, {win} trading days</div>
            </div>
            <div className="fig"><div className="n">{stats.n.toLocaleString()}</div><div className="t">bonds compared</div></div>
            <div className="fig">
              <div className="n">{(measure === "spread" ? stats.ups : stats.downs).toLocaleString()}</div>
              <div className="t">{measure === "spread" ? "widened" : "fell"}</div>
            </div>
            <div className="fig">
              <div className="n">{(measure === "spread" ? stats.downs : stats.ups).toLocaleString()}</div>
              <div className="t">{measure === "spread" ? "tightened" : "rose"}</div>
            </div>
          </div>
          <p className="note">
            {prettyDate(data?.date)} against {since}, {win} trading days earlier. {measure === "spread" ? "OAS change in basis points; positive means wider." : "Price change in points."} Top {TOP_N} each way.
          </p>
          <div className="movers">
            {table(label.adverse, adverse, "adverse")}
            {table(label.favourable, favourable, "favourable")}
          </div>
        </>
      )}
    </>
  );
}
