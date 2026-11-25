import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["playwright", "playwright-core", "@libsql/client"],
};

export default nextConfig;
