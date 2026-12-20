import { useState } from "react";
import { PushPromptCard } from "@/components/PushPrompt";

/* Sólo en desarrollo: el aviso «Activar avisos de interesados» sobre una página cualquiera. */
export default function Aviso() {
  const [install, setInstall] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <div className="min-h-screen bg-background p-8 text-foreground">
      <h1 className="text-2xl font-bold">Aviso de interesados</h1>
      <div className="mt-4 flex gap-2">
        <button className="rounded-lg border border-border px-3 py-1.5" onClick={() => setInstall((v) => !v)}>{install ? "Ver normal" : "Ver iPhone sin instalar"}</button>
        <button className="rounded-lg border border-border px-3 py-1.5" onClick={() => document.documentElement.classList.toggle("dark")}>Día / noche</button>
      </div>
      <PushPromptCard install={install} busy={busy} onEnable={() => { setBusy(true); setTimeout(() => setBusy(false), 1500); }} onSnooze={() => {}} />
    </div>
  );
}
