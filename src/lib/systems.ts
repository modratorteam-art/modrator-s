// Business systems registry. Each system owns its own data, settings, workflows and rules.
// Records that belong to one system carry a `system` column of type public.business_system.
export type BusinessSystem = "services" | "ecommerce";

export interface SystemTerms {
  item: string;
  items: string;
  order: string;
  orders: string;
}

export interface SystemDefinition {
  id: BusinessSystem;
  name: string;
  label: string;
  description: string;
  terms: SystemTerms;
  /** Which operations table this system uses. */
  operations: "bookings" | "orders";
}

export const SYSTEMS: Record<BusinessSystem, SystemDefinition> = {
  services: {
    id: "services",
    name: "Modrator Services",
    label: "الخدمات",
    description: "محادثات الخدمات والاستفسارات والأسعار والمواعيد والحجوزات",
    terms: { item: "خدمة", items: "الخدمات", order: "حجز", orders: "الحجوزات" },
    operations: "bookings",
  },
  ecommerce: {
    id: "ecommerce",
    name: "Modrator E-commerce",
    label: "المتجر",
    description: "محادثات المنتجات والأسعار والشحن والطلبات",
    terms: { item: "منتج", items: "المنتجات", order: "طلب", orders: "الطلبات" },
    operations: "orders",
  },
};

export const SYSTEM_IDS = Object.keys(SYSTEMS) as BusinessSystem[];

export function isBusinessSystem(v: unknown): v is BusinessSystem {
  return typeof v === "string" && v in SYSTEMS;
}

export function resolveSystem(v: unknown, fallback: BusinessSystem = "services"): BusinessSystem {
  return isBusinessSystem(v) ? v : fallback;
}
