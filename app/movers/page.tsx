import type { Metadata } from "next";
import Link from "next/link";
import Movers from "@/components/Movers";

export const metadata: Metadata = { title: "Top movers · Pinelands Analytics" };

export default function Page() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
          <Link href="/" className="back">← All analyses</Link>
          <h1>Top movers</h1>
          <p className="sub">
            Corporate bonds with the biggest moves over 5, 10, 20 or 60 trading days — spread change for investment
            grade, price change for high yield.
          </p>
          <Movers />
        </div>
      </section>
    </main>
  );
}
