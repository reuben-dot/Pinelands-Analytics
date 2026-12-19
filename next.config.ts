import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The BigQuery client is server-only; keep it out of the client bundle.
  serverExternalPackages: ["@google-cloud/bigquery"],
};

export default nextConfig;
