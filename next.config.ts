import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // Prisma must stay external to the server bundle.
  serverExternalPackages: ["@prisma/client", "bcryptjs"],
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "assets.leetcode.com" },
      { protocol: "https", hostname: "leetcode.com" },
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          {
            // Next.js needs 'unsafe-inline' for its injected style and
            // hydration bootstrap, so this is not a maximal CSP. What it does
            // buy is the part that matters most here: no third-party script
            // origin, no framing, no form posting to another origin, and no
            // base-href rewrite — so an injected tag cannot exfiltrate a
            // session or a Drive response to somewhere else.
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              // @vercel/analytics and @vercel/speed-insights (app/layout.tsx)
              // resolve differently per build, verified by loading each one in
              // a browser:
              //   dev        -> https://va.vercel-scripts.com/v1/*.debug.js
              //   production -> /_vercel/insights/script.js (same origin)
              // So the CDN origin is a development-only need, and allowing a
              // third-party script origin in production would widen the policy
              // for no one. curl showed none of this: a blocked script fails
              // only client-side.
              process.env.NODE_ENV === "production"
                ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
                : "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://va.vercel-scripts.com",
              "style-src 'self' 'unsafe-inline'",
              "img-src 'self' data: blob: https://assets.leetcode.com https://leetcode.com",
              "font-src 'self' data:",
              // Entra sign-in and the LeetCode GraphQL endpoint.
              // Analytics beacons post same-origin in production too
              // (/_vercel/insights/event), so only Entra and LeetCode need
              // naming there.
              process.env.NODE_ENV === "production"
                ? "connect-src 'self' https://login.microsoftonline.com https://leetcode.com"
                : "connect-src 'self' https://login.microsoftonline.com https://leetcode.com https://va.vercel-scripts.com https://vitals.vercel-insights.com",
              "frame-ancestors 'none'",
              "form-action 'self' https://login.microsoftonline.com",
              "base-uri 'self'",
              "object-src 'none'",
              ...(process.env.NODE_ENV === "production"
                ? ["upgrade-insecure-requests"]
                : []),
            ].join("; "),
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          ...(process.env.NODE_ENV === "production"
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains; preload",
                },
              ]
            : []),
        ],
      },
    ];
  },
};

export default nextConfig;
