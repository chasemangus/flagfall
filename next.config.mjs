/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // No ESLint config ships with the project; type-checking still runs during `next build`.
  eslint: { ignoreDuringBuilds: true },
};

export default nextConfig;
