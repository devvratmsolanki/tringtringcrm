import type { NextConfig } from 'next';

const prod = process.env.NODE_ENV === 'production';
// No nonces: Next's own inline bootstrap scripts need 'unsafe-inline' (see docs: guides/content-security-policy, "Without Nonces").
// Everything is served from this origin; no third-party scripts, fonts or frames.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${prod ? '' : " 'unsafe-eval'"}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(prod ? ['upgrade-insecure-requests'] : []),
].join('; ');

const config: NextConfig = {
  experimental: { serverActions: { bodySizeLimit: '100mb' } }, // the onboarding form uploads recordings
  // onboarding.<domain>/<client link> serves the client's form (the SOP's subdomain link).
  rewrites: async () => [
    { source: '/:token', has: [{ type: 'host', value: 'onboarding\\..*' }], destination: '/onboarding/:token' },
    // The client's documents and delivery pack under the same link. Next's own paths and /onboarding itself are left alone.
    { source: '/:token((?!_next|api|onboarding)[^/]+)/:rest(docs/[^/]+|pack|quote)', has: [{ type: 'host', value: 'onboarding\\..*' }], destination: '/onboarding/:token/:rest' },
  ],
  headers: async () => [{
    source: '/(.*)',
    headers: [
      { key: 'Content-Security-Policy', value: csp },
      { key: 'X-Frame-Options', value: 'DENY' },
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' }, // client links carry their token in the path: never send it to other sites
      { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
      ...(prod ? [{ key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' }] : []),
    ],
  }],
  poweredByHeader: false,
};
export default config;
