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
      { src: "/icons/royal/icon-192.png?v=2", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/royal/icon-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/royal/icon-maskable-512.png?v=2", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
