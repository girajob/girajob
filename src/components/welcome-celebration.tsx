import type { ReactNode } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { MascotCelebrate } from "@/components/mascot-pose";

/** First registration done: the mascot celebrates once, then the next step. */
export function WelcomeCelebration({ title, text, children, onClose }: { title: string; text: string; children: ReactNode; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm text-center">
        <MascotCelebrate className="mx-auto -mb-2 w-44" />
        <DialogTitle className="text-2xl font-extrabold">{title}</DialogTitle>
        <DialogDescription>{text}</DialogDescription>
        <div className="flex flex-col gap-2">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
