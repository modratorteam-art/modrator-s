import { BRAND } from "@/lib/brand";

export function BrandLogo({
  className = "",
  imageClassName = "",
}: {
  className?: string;
  imageClassName?: string;
  compact?: boolean;
  lightText?: boolean;
}) {
  return <img src={BRAND.logo} alt="Modrator" className={`${className} ${imageClassName}`} />;
}
