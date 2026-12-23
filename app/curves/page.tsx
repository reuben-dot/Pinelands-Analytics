import type { Metadata } from "next";
import Link from "next/link";
import Curves from "@/components/Curves";

export const metadata: Metadata = { title: "CDS curves · Pinelands Analytics" };

export default function Page() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
          <Link href="/" className="back">← All analyses</Link>
          <h1>CDS curves</h1>
          <p className="sub">
            Single-name CDS curve steepness: 5y minus 2y points upfront against 5y points upfront, and each name&apos;s
            slope through time, most dislocated against its own history first.
          </p>
          <Curves />
        </div>
      </section>
    </main>
  );
}
