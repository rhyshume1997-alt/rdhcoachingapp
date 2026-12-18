import { THEME_COLORS } from "@/lib/theme";
import type { MetadataRoute } from "next";

/** Lets clients put the app on their home screen. On iPhone that's also what allows notifications. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "RDH Coaching",
    short_name: "RDH",
    start_url: "/", // live mode sends "/" on to /app
    scope: "/",
    display: "standalone",
    background_color: THEME_COLORS.light,
    theme_color: THEME_COLORS.light,
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
