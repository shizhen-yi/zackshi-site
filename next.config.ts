import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  turbopack: {
    rules: {
      "*.mp3": { type: "asset" },
      "*.ogg": { type: "asset" },
      "*.wav": { type: "asset" },
    },
  },
  webpack(config, { dev }) {
    const recordings = /[/\\]world[/\\]adventure[/\\]recordings[/\\]/;
    const introPreview = /[/\\]docs[/\\]intro-audio[/\\]intro-preview\.wav$/;
    config.module.rules.push({
      include: dev ? [recordings, introPreview] : recordings,
      test: /\.(?:mp3|ogg|wav)$/,
      type: "asset/resource",
      generator: { filename: "static/media/[name].[contenthash:8][ext]" },
    });
    return config;
  },
  async redirects() {
    return [
      {
        source: "/:path(.*)",
        has: [{ type: "host", value: "www\\.zackshi\\.online" }],
        destination: "https://zackshi.online/:path",
        permanent: true,
      },
    ];
  },
  images: {
    formats: ["image/avif", "image/webp"],
  },
};

export default withNextIntl(nextConfig);
