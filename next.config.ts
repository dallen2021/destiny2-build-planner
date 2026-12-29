import type { NextConfig } from "next";
import { PHASE_PRODUCTION_BUILD } from "next/constants";
import { buildCatalog } from "./src/lib/planner/catalog";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Pin the workspace root: a stray C:\Users\daniel\package-lock.json otherwise
  // makes Turbopack infer the home dir as root, which breaks CSS hot-reload.
  turbopack: {
    root: process.cwd(),
  },
  outputFileTracingIncludes: {
    "/api/destiny/catalog": [
      "./src/lib/planner/catalog.json.gz",
      "./build/catalog.sqlite",
    ],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "www.bungie.net",
      },
    ],
  },
};

export default function config(phase: string): NextConfig {
  // Turbopack traces route dependencies during compilation. Generate the
  // public index before that starts, including on clean deployment builds.
  if (phase === PHASE_PRODUCTION_BUILD) buildCatalog();
  return nextConfig;
}
