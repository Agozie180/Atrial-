import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Atrial",
    short_name: "Atrial",
    description: "Your health. Your schedule. Your peace of mind.",
    id: "/", start_url: "/", scope: "/", display: "standalone",
    background_color: "#FFFFFF", theme_color: "#FFFFFF",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
