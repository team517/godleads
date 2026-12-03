// "Habla con ventas" (03-12-2026): debajo de los planes, para quien necesita algo a medida (más
// volumen, pool dedicado, marca blanca, ingeniero asignado). Abre la agenda del equipo.
import { ArrowRight, Headset } from "lucide-react";
import { DEMO_URL } from "@/lib/landing-links";

export function TalkToSales({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-col gap-3 rounded-2xl border border-border/70 bg-muted/30 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5 ${className}`}>
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Headset className="h-5 w-5" /></span>
        <div className="min-w-0">
          <div className="font-display text-[16px] font-semibold tracking-[-0.02em] text-foreground">Enterprise · a medida</div>
          <p className="text-[13.5px] leading-snug text-muted-foreground">Más volumen, pool de envío dedicado, marca blanca e ingeniero asignado. Te preparamos un plan para tu equipo.</p>
        </div>
      </div>
      <a href={DEMO_URL} target="_blank" rel="noopener noreferrer"
        className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-[14px] font-semibold text-foreground transition hover:border-primary/50 hover:text-primary">
        Habla con ventas <ArrowRight className="h-4 w-4" />
      </a>
    </div>
  );
}
