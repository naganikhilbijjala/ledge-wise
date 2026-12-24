/** @type {import('next').NextConfig} */
const nextConfig = {
  // Enable React strict mode for better debugging
  reactStrictMode: true,
  // Always put page tags in <head>. By default Next streams them into <body> on live pages, and
  // Chrome ignores the app manifest there, so phones could not install the app.
  htmlLimitedBots: /.*/,
};

export default nextConfig;
