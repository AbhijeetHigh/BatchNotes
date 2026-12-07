import type { NextConfig } from "next";

const backendOrigin = (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
const isStaticExport = process.env.NETLIFY === "true" || process.env.STATIC_EXPORT === "true";

const nextConfig: NextConfig = isStaticExport
  ? {
      output: "export",
      trailingSlash: true,
      images: {
        unoptimized: true,
      },
    }
  : {
      async rewrites() {
        return [
          {
            source: "/api/v1/:path*",
            destination: `${backendOrigin}/api/v1/:path*`,
          },
        ];
      },
    };

export default nextConfig;
