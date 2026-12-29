import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // Pin the workspace root: a stray C:\Users\daniel\package-lock.json otherwise
  // makes Turbopack infer the home dir as root, which breaks CSS hot-reload.
  turbopack: {
    root: process.cwd(),
  },
  outputFileTracingIncludes: {
    "/api/destiny/catalog": ["./src/lib/planner/catalog.json.gz"],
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
