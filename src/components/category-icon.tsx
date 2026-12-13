import {
  ArrowLeftRight, Baby, Briefcase, Car, CircleEllipsis, Clapperboard, Coffee, Dumbbell, Fuel, Gift,
  GraduationCap, HeartPulse, House, PawPrint, Plane, Receipt, Repeat, Shirt, ShoppingBag, ShoppingBasket,
  Smartphone, Tag, Utensils, Wallet, type LucideIcon,
} from "lucide-react";

/** Icon names allowed for categories (kept in sync with CATEGORY_ICONS in validation.ts). */
export const CATEGORY_ICON_MAP: Record<string, LucideIcon> = {
  tag: Tag,
  utensils: Utensils,
  "shopping-basket": ShoppingBasket,
  fuel: Fuel,
  "shopping-bag": ShoppingBag,
  receipt: Receipt,
  repeat: Repeat,
  clapperboard: Clapperboard,
  "heart-pulse": HeartPulse,
  "graduation-cap": GraduationCap,
  "arrow-left-right": ArrowLeftRight,
  wallet: Wallet,
  "circle-ellipsis": CircleEllipsis,
  home: House,
  car: Car,
  plane: Plane,
  gift: Gift,
  baby: Baby,
  dumbbell: Dumbbell,
  coffee: Coffee,
  shirt: Shirt,
  smartphone: Smartphone,
  "paw-print": PawPrint,
  briefcase: Briefcase,
};

export function CategoryIcon({ icon, color, size = "md" }: { icon?: string | null; color?: string | null; size?: "sm" | "md" }) {
  const Icon = CATEGORY_ICON_MAP[icon ?? "tag"] ?? Tag;
  const box = size === "sm" ? "size-7 rounded-lg" : "size-9 rounded-xl";
  const glyph = size === "sm" ? "size-3.5" : "size-4.5";
  return (
    <span
      className={`grid shrink-0 place-items-center ${box}`}
      style={{ backgroundColor: `${color ?? "#94a3b8"}22`, color: color ?? "#94a3b8" }}
      aria-hidden
    >
      <Icon className={glyph} />
    </span>
  );
}
