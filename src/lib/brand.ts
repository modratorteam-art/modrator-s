// Brand images live in the repo (src/assets/brand) and are bundled into the app build,
// so they ship with the code to any host and never depend on the database or an external CDN.
import icon from "@/assets/brand/modrator-icon.png";
import logo from "@/assets/brand/modrator-logo.png";

export const BRAND = {
  icon,
  logo,
  favicon: "/favicon.png",
} as const;
