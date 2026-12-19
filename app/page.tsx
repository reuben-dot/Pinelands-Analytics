import BondChart from "@/components/BondChart";

export default function Page() {
  return (
    <main>
      <section className="band">
        <div className="wrap">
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
