const configuredSiteUrl = process.env.KEJA_CANONICAL_SITE_URL
  ?? "https://cribwave.com";

export const SITE_URL = new URL(configuredSiteUrl).origin;
