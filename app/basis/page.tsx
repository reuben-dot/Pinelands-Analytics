import type { Metadata } from "next";
import Link from "next/link";
import Basis from "@/components/Basis";

export const metadata: Metadata = { title: "Bond–CDS basis · Pinelands Analytics" };

export default function Page() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
          <Link href="/" className="back">← All analyses</Link>
          <h1>Bond–CDS basis</h1>
          <p className="sub">
            CDX IG and HY names where the basis between 5y CDS and the ~5y benchmark bond has moved furthest from its
            norm over 6m, 1y or 2y.
          </p>
          <Basis />
        </div>
      </section>
    </main>
  );
}
