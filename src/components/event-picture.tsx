import { useMediaUrl } from "@/lib/media";
import { cn } from "@/lib/utils";

/** The event's picture, or the GiraJob symbol on a soft purple tile when the event has none. */
export function EventPicture({ banner, className }: { banner: string | null | undefined; className?: string }) {
  const url = useMediaUrl(banner);
  return url ? <img src={url} alt="" loading="lazy" className={cn("object-cover", className)} />
    : <span aria-hidden="true" className={cn("grid place-items-center bg-primary-soft", className)}><img src="/icon-192.png" alt="" className="size-3/5 rounded-xl" /></span>;
}
