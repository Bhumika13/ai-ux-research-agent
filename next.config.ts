
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",

  // Keep ffmpeg-static external to the server bundle.
  serverExternalPackages: ["ffmpeg-static"],

  outputFileTracingIncludes: {
    "/api/files/[id]/process": [
      "./node_modules/ffmpeg-static/ffmpeg",
    ],
  },
};

export default nextConfig;
