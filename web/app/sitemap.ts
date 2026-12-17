import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/siteConfig";

const publicRoutes = [
  "/",
  "/homes",
  "/services",
  "/search",
  "/directory",
  "/jobs",
  "/neighborhoods",
  "/insights",
  "/financing",
  "/community",
  "/bookings",
  "/terms",
  "/privacy",
];

export default function sitemap(): MetadataRoute.Sitemap {
  return publicRoutes.map((route) => ({
    url: `${SITE_URL}${route}`,
    changeFrequency: route === "/" ? "daily" : "weekly",
    priority: route === "/" ? 1 : 0.7,
  }));
}
