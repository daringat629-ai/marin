/** @type {import('next').NextConfig} */
const security = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Content-Security-Policy", value: "default-src 'self'; script-src 'self' 'unsafe-inline' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://t.me https://*.telegram.org https://*.cdn-telegram.org https://*.telesco.pe https://*.telegram-cdn.org; connect-src 'self'; frame-ancestors https://web.telegram.org https://*.telegram.org 'self'" },
];
export default {
  output: "standalone",
  poweredByHeader: false,
  experimental: { serverComponentsExternalPackages: ["@prisma/client", "grammy"] },
  async headers() { return [{ source: "/:path*", headers: security }]; },
};
