// "Guardar flujo" (02-12-2026): guarda la secuencia de la campaña para reutilizarla al crear otra.
import { useState } from "react";
import { BookmarkPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { LiStep } from "@/lib/linkedin";
import { saveFlow, type FlowChannel } from "@/lib/saved-flows";

export function SaveFlowButton({ channel, steps, defaultName, problem }: {
  channel: FlowChannel; steps: LiStep[]; defaultName: string; problem?: string | null;
}) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const empty = !steps.length;

  const save = async () => {
    if (!user || !name.trim() || saving) return;
    setSaving(true);
    try {
      await saveFlow(user.id, channel, name, steps);
      toast.success("Flujo guardado", { description: "Te saldrá en «Tus flujos guardados» al crear una campaña." });
      setOpen(false);
    } catch (e) {
      toast.error(`No se pudo guardar el flujo: ${(e as Error).message}`);
    } finally { setSaving(false); }
  };

  return (
    <>
      <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl" disabled={empty}
        title={empty ? "Añade al menos un paso" : undefined}
        onClick={() => { setName(defaultName.slice(0, 80)); setOpen(true); }}>
        <BookmarkPlus className="h-4 w-4" /> Guardar flujo
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogTitle className="text-lg font-bold">Guardar flujo</DialogTitle>
          <DialogDescription>
            Se guardan los {steps.length} paso{steps.length === 1 ? "" : "s"} con sus textos y esperas. Al crear una campaña te saldrá en «Tus flujos guardados».
          </DialogDescription>
          {problem && <p className="text-xs text-amber-700 dark:text-amber-400">Ojo: {problem} Se guarda igualmente y lo podrás completar en la nueva campaña.</p>}
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus placeholder="Nombre del flujo"
            onKeyDown={(e) => { if (e.key === "Enter") void save(); }} className="h-11 rounded-xl" aria-label="Nombre del flujo" />
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={() => void save()} disabled={!name.trim() || saving} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BookmarkPlus className="h-4 w-4" />} Guardar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
