import Link from "next/link";

const ANALYSES = [
  {
    href: "/relative-value",
    title: "Bond relative value",
    text: "Every on-the-run benchmark bond on one four-quadrant map: z-score against its index against its own spread percentile, over 3m, 6m or 1y.",
    art: (
      <svg viewBox="0 0 160 100" aria-hidden="true">
        <line x1="80" y1="6" x2="80" y2="94" className="ax" />
        <line x1="6" y1="50" x2="154" y2="50" className="ax" />
        {[
          [30, 22, "--s1"], [48, 70, "--s2"], [62, 36, "--s3"], [96, 28, "--s4"], [118, 18, "--s1"], [104, 66, "--s6"],
          [132, 40, "--s7"], [40, 84, "--s8"], [88, 80, "--s3"], [70, 58, "--s5"], [140, 74, "--s2"], [24, 46, "--s6"],
        ].map(([x, y, c], i) => (
          <circle key={i} cx={x as number} cy={y as number} r="4.5" style={{ fill: `var(${c})` }} />
        ))}
      </svg>
    ),
  },
  {
    href: "/movers",
    title: "Top movers",
    text: "The bonds that moved most over 5, 10, 20 or 60 trading days, ranked both ways — spread for investment grade, price for high yield.",
    art: (
      <svg viewBox="0 0 160 100" aria-hidden="true">
        {[118, 96, 80, 62, 44].map((w, i) => (
          <rect key={`a${i}`} x="10" y={8 + i * 9} width={w} height="6" rx="2" className="up" />
        ))}
        {[104, 86, 66, 50, 34].map((w, i) => (
          <rect key={`b${i}`} x="10" y={56 + i * 9} width={w} height="6" rx="2" className="down" />
        ))}
      </svg>
    ),
  },
  {
    href: "/basis",
    title: "Bond–CDS basis",
    text: "CDX names whose bond–CDS basis sits 2+ standard deviations from its 6m, 1y or 2y norm, with each issuer's basis history and the bond paired on every date.",
    art: (
      <svg viewBox="0 0 160 100" aria-hidden="true">
        <rect x="6" y="36" width="148" height="28" rx="3" className="band" />
        <line x1="6" y1="50" x2="154" y2="50" className="ax" strokeDasharray="4 3" />
        <polyline
          points="6,52 20,48 34,55 48,46 62,51 76,44 90,49 104,40 118,30 132,22 146,16 154,12"
          className="ln"
        />
        <circle cx="154" cy="12" r="5" style={{ fill: "var(--s8)" }} />
      </svg>
    ),
  },
  {
    href: "/curves",
    title: "CDS curves",
    text: "Every single-name CDS curve on one chart: 5y points upfront against 5y minus 2y, with each name's slope history ranked by how far it sits from its own norm.",
    art: (
      <svg viewBox="0 0 160 100" aria-hidden="true">
        <line x1="6" y1="94" x2="154" y2="94" className="ax" />
        <line x1="6" y1="6" x2="6" y2="94" className="ax" />
        {[
          [18, 82, "--s1"], [28, 78, "--s3"], [38, 74, "--s2"], [50, 70, "--s4"], [60, 62, "--s1"], [72, 60, "--s6"],
          [84, 50, "--s5"], [96, 46, "--s2"], [110, 36, "--s7"], [124, 30, "--s3"], [138, 20, "--s6"], [66, 40, "--s2"],
        ].map(([x, y, c], i) => (
          <circle key={i} cx={x as number} cy={y as number} r="4.5" style={{ fill: `var(${c})` }} />
        ))}
      </svg>
    ),
  },
];

export default function Home() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
          <h1>Pinelands Analytics - Home Page</h1>
          <p className="sub">All analyses based on proprietary Pinelands Google Cloud Storage and BigQuery data. Last good market date: 4 Sep 2026.</p>
          <div className="cards">
            {ANALYSES.map((a) => (
              <Link key={a.href} href={a.href} className="card">
                <div className="art">{a.art}</div>
                <h2>{a.title}</h2>
                <p>{a.text}</p>
                <span className="go">Open →</span>
              </Link>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
