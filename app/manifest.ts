import type { MetadataRoute } from "next";

/** Lets phones install LedgeWise as an app (own icon, no browser bars). See components/install-app.tsx. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "LedgeWise",
    short_name: "LedgeWise",
    description: "Private books for the turmeric business",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
