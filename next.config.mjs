const allowedFrameAncestors = process.env.ALLOWED_FRAME_ANCESTORS?.trim();
const frameAncestors = allowedFrameAncestors ? `frame-ancestors ${allowedFrameAncestors}` : "frame-ancestors 'none'";

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  typedRoutes: true,
  // content/ читается через fs в server components и route handlers;
  // без этого файла могут не попасть в serverless-трейс.
  outputFileTracingIncludes: {
    "/**/*": ["./content/**/*"]
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          ...(allowedFrameAncestors ? [] : [{ key: "X-Frame-Options", value: "DENY" }]),
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Content-Security-Policy", value: `${frameAncestors}; base-uri 'self'; object-src 'none'` }
        ]
      }
    ];
  }
};

export default nextConfig;
