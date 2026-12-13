import { useMediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

/** The event's picture; without one, the company logo on a white tile; without that, the GiraJob symbol filling the tile. */
export function EventPicture({ banner, logo, className }: { banner: string | null | undefined; logo?: string | null | undefined; className?: string }) {
  const bannerUrl = useMediaUrl(banner);
  const logoUrl = useMediaUrl(banner ? null : logo);
  if (bannerUrl) return <img src={bannerUrl} alt="" loading="lazy" className={cn("object-cover", className)} />;
  if (logoUrl) return <span aria-hidden="true" className={cn("grid place-items-center border bg-white p-2", className)}><img src={logoUrl} alt="" loading="lazy" className="max-h-full max-w-full object-contain" /></span>;
  return <img src="/icon-512.png" alt="" aria-hidden="true" className={cn("object-cover", className)} />;
}
