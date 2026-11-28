import { useState } from "react";
import { BellRing, Eye, EyeOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { liCall } from "@/lib/linkedin";

/**
 * Sólo administrador: activar los avisos al instante de Unipile (mensajes nuevos, invitaciones
 * aceptadas, estado de la cuenta). Unipile sólo deja crear el endpoint de avisos con una clave de
 * SERVICIO, distinta de la clave normal de cuentas.
 */
export function ServiceKeyCard({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await liCall("save_service_key", { service_key: key });
      setKey("");
      toast.success("Avisos al instante activados", { description: "Los mensajes y las invitaciones aceptadas llegarán en el momento." });
      onDone();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="rounded-2xl border border-amber-300/70 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-500/10 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300"><BellRing className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-amber-950 dark:text-amber-100">Activa los avisos al instante <span className="ml-1 rounded bg-amber-200/70 px-1.5 py-0.5 align-middle text-[10px] font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-200">Solo administrador</span></p>
          <p className="mt-0.5 text-sm text-amber-900/80 dark:text-amber-200/80">
            Sin ellos, las respuestas y las invitaciones aceptadas se detectan con retraso y la Unibox de LinkedIn no recibe los mensajes nuevos solos.
            En <b>dashboardv2.unipile.com</b> › tu aplicación › <b>API Keys</b> › <b>Service Keys</b> › <b>Create Service Key</b>, cópiala (solo se enseña una vez) y pégala aquí.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Input type={show ? "text" : "password"} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Pega la clave de servicio" autoComplete="off" spellCheck={false} className="bg-background pr-10" required />
              <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label={show ? "Ocultar clave" : "Ver clave"}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <Button type="submit" disabled={saving || !key.trim()} className="gap-1.5">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />} Activar avisos
            </Button>
          </div>
          <p className="mt-2 text-[11px] text-amber-900/70 dark:text-amber-200/70">Se guarda solo en el servidor y solo se usa para crear y quitar el endpoint de avisos.</p>
        </div>
      </div>
    </form>
  );
}
