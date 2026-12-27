import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Pin the workspace root: a stray C:\Users\daniel\package-lock.json otherwise
  // makes Turbopack infer the home dir as root, which breaks CSS hot-reload.
  turbopack: {
    root: process.cwd(),
  },
  // Bundle the sql.js wasm into the gear route's serverless function so the
  // gear-asset DB (dye colors) works on Vercel.
  outputFileTracingIncludes: {
    "/api/destiny/catalog": ["./src/lib/planner/catalog.json.gz"],
    "/api/render/character": ["./node_modules/sql.js/dist/sql-wasm.wasm"],
    "/api/render/gear/*": ["./node_modules/sql.js/dist/sql-wasm.wasm"],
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

export default nextConfig;
