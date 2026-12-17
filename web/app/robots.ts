import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/siteConfig";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: [
        "/admin",
        "/dashboard",
        "/landlord",
        "/caretaker",
        "/tenant",
        "/notifications",
        "/saved",
        "/saved-searches",
        "/cart",
        "/post",
      ],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
