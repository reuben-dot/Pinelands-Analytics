import type { Metadata } from "next";
import Link from "next/link";
import BondChart from "@/components/BondChart";

export const metadata: Metadata = { title: "Bond relative value · Pinelands Analytics" };

export default function Page() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
          <Link href="/" className="back">← All analyses</Link>
          <h1>Bond relative value</h1>
          <p className="sub">
            On-the-run 5, 10 and 30-year benchmark bonds. Z-score against the benchmark index on the x axis, the
            bond&apos;s own spread percentile on the y axis.
          </p>
          <BondChart />
        </div>
      </section>
    </main>
  );
}
