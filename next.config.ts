import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    // pin the project root (a stray lockfile in the home folder otherwise confuses root detection)
    root: import.meta.dirname,
  },
};

export default nextConfig;
