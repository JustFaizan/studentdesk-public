import logoUrl from "@/assets/studentdesk-logo.png";
import { cn } from "@/lib/utils";

interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({ className }: BrandLogoProps) {
  return (
    <img
      src={logoUrl}
      alt="StudentDesk"
      className={cn("h-16 max-h-18 w-auto object-contain", className)}
    />
  );
}