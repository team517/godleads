import { useState } from "react";
import { ArrowRight, Eye, EyeOff, KeyRound, Loader2, Lock, Network, ShieldCheck, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { liCall } from "@/lib/linkedin";

/**
 * Primera vez en /linkedin: pide la clave de la API V2 de Unipile. La función la comprueba contra
 * Unipile antes de guardarlos y la clave nunca vuelve al navegador.
 */
export function LinkedInSetup({ onDone }: { onDone: () => void }) {
  const [key, setKey] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const r = await liCall<{ webhooks: number; webhook_errors?: string[]; unclaimed: number }>("save_key", { api_key: key });
      setKey("");
      if (r.webhook_errors?.length) toast.warning("Clave guardada. Los avisos de Unipile no se han podido activar: las respuestas se detectarán igual, algo más tarde.");
      else toast.success("LinkedIn activado en Funnyleads", { description: r.unclaimed ? `Hay ${r.unclaimed} cuenta(s) de LinkedIn ya conectada(s) en Unipile: impórtalas desde la pantalla siguiente.` : "Ahora conecta tu cuenta de LinkedIn." });
      onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto grid max-w-5xl gap-6 p-4 md:grid-cols-[1.05fr_1fr] md:p-8">
      <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-primary/5 to-transparent p-6 md:p-8">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl" aria-hidden />
        <span className="inline-flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
          <Network className="h-5 w-5" />
        </span>
        <h1 className="mt-5 text-3xl font-light tracking-tight">Activa LinkedIn en Funnyleads</h1>
        <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
          Funnyleads habla con LinkedIn a través de Unipile. Pon la clave una sola vez, como administrador: después cada usuario conecta su LinkedIn con un clic y crea sus secuencias.
        </p>
        <ul className="mt-6 space-y-3 text-sm">
          {[
            { icon: KeyRound, t: "Clave de la plataforma (solo tú, una vez)", d: "La usan por debajo todas las cuentas. Nadie más la ve." },
            { icon: Network, t: "Cada usuario conecta su LinkedIn", d: "Pulsa Conectar e inicia sesión en una página segura. Su contraseña no pasa por Funnyleads." },
            { icon: Workflow, t: "Crean sus campañas", d: "Contactos, secuencia y lanzar." },
          ].map(({ icon: Icon, t, d }, i) => (
            <li key={t} className="flex gap-3">
              <span className="mt-0.5 flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border bg-background text-xs font-semibold text-primary">{i + 1}</span>
              <span><span className="flex items-center gap-1.5 font-medium text-foreground"><Icon className="h-3.5 w-3.5 text-primary" />{t}</span><span className="text-muted-foreground">{d}</span></span>
            </li>
          ))}
        </ul>
      </div>

      <form onSubmit={save} className="flex flex-col justify-center rounded-2xl border bg-card p-6 shadow-sm md:p-8">
        <h2 className="text-lg font-medium">Conecta Unipile <span className="ml-1 rounded bg-muted px-1.5 py-0.5 align-middle text-[10px] font-semibold text-muted-foreground">API V2</span></h2>
        <p className="mt-1 text-sm text-muted-foreground">
          En <b className="text-foreground">dashboardv2.unipile.com</b>, dentro de tu aplicación, ve a <b className="text-foreground">API Keys</b> y crea una clave (mejor global, para que vea todas tus cuentas). Solo se enseña una vez: cópiala y pégala aquí.
        </p>
        <div className="mt-5 space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="li-key">Clave de API de Unipile</Label>
            <div className="relative">
              <Input id="li-key" type={show ? "text" : "password"} value={key} onChange={(e) => setKey(e.target.value)} placeholder="Pega aquí tu clave" autoComplete="off" spellCheck={false} className="pr-10" required />
              <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground" aria-label={show ? "Ocultar clave" : "Ver clave"}>
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          {error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full gap-2" disabled={saving || !key.trim()}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            {saving ? "Comprobando con Unipile…" : "Conectar"}
          </Button>
        </div>
        <div className="mt-5 space-y-2 border-t pt-4 text-xs text-muted-foreground">
          <p className="flex items-start gap-2"><Lock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> La clave se guarda solo en el servidor. No se vuelve a enseñar ni se puede leer desde el navegador.</p>
          <p className="flex items-start gap-2"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> Antes de guardarla se comprueba que Unipile la acepta.</p>
        </div>
      </form>
    </div>
  );
}
