import { useState, type ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Download, X } from "lucide-react";

/**
 * Opens a photo or PDF over the current screen, with a "Fechar" button.
 * Files are served from our own domain, so a new-tab link opened inside the installed app (PWA) covered the app
 * with no way back. Always use this instead of <a target="_blank"> for documents, selfies and attachments.
 */
export function FileViewer({ url, pdf = false, title = "Arquivo", className, children }: {
  url: string; pdf?: boolean; title?: string; className?: string; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
      <DialogPrimitive.Trigger asChild>
        <button type="button" className={className ?? "block text-left"} title={`Abrir ${title.toLowerCase()}`}>{children}</button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/90" />
        <DialogPrimitive.Content aria-describedby={undefined} className="fixed inset-0 z-50 flex flex-col outline-none"
          style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
          <div className="flex items-center gap-2 px-3 py-2 text-white">
            <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</DialogPrimitive.Title>
            <a href={url} download className="inline-flex items-center gap-1 rounded-full px-3 py-2 text-sm font-semibold hover:bg-white/10"><Download className="size-4" /> Baixar</a>
            <DialogPrimitive.Close className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-sm font-bold text-black"><X className="size-4" /> Fechar</DialogPrimitive.Close>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-2" onClick={(e) => { if (e.target === e.currentTarget) setOpen(false); }}>
            {pdf
              ? <iframe src={url} title={title} className="h-full w-full rounded-lg bg-white" />
              : <img src={url} alt={title} className="max-h-full max-w-full object-contain" />}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
