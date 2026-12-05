// Conectar WhatsApp sin salir de Funnyleads (02-12-2026). QR propio (se renueva solo si caduca) o código
// por número de teléfono. Por detrás, la cuenta queda en la conexión de la plataforma; el usuario no ve nada más.
import { useCallback, useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { CheckCircle2, Loader2, QrCode, RefreshCw, Smartphone, X } from "lucide-react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { waCall, type WaAccount } from "@/lib/whatsapp";
import type { Plazas } from "@/lib/channel-seats";
import { ExtraSeatOffer } from "./ExtraSeatOffer";

type Step = { seats?: Plazas; step: string; intent_id?: string; qrcode?: string; type?: string; code?: string | null; message?: string; retryable?: boolean; accounts?: WaAccount[] };
type Phase = "starting" | "qr" | "pairing" | "loading" | "connected" | "error" | "phone_form";
const MAX_AUTO_REFRESH = 5; // ~4 min de QR renovándose solo; luego se pide pulsar "Generar otro"

export function ConnectWhatsAppDialog({ open, onOpenChange, onConnected, onFallback, limit }: {
  open: boolean; onOpenChange: (v: boolean) => void; onConnected: (accounts: WaAccount[]) => void; onFallback?: () => void;
  /** Plan sin hueco (03-12-2026): primero se ofrece añadir un número extra. */
  limit?: Plazas | null;
}) {
  const [offer, setOffer] = useState<Plazas | null>(null);
  const [mode, setMode] = useState<"qr" | "phone">("qr");
  const [phase, setPhase] = useState<Phase>("starting");
  const [qrImg, setQrImg] = useState<string | null>(null);
  const [pairing, setPairing] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);          // cada intento tiene su número: cerrar o reempezar corta el anterior
  const refreshes = useRef(0);

  const draw = useCallback(async (code: string) => {
    try { setQrImg(await QRCode.toDataURL(code, { width: 300, margin: 1, errorCorrectionLevel: "M", color: { dark: "#0F172B", light: "#FFFFFF" } })); }
    catch { setQrImg(null); }
  }, []);

  const waitLoop = useCallback(async (intentId: string, myRun: number, m: "qr" | "phone") => {
    // Cada vuelta espera hasta ~60 s a que el usuario escanee / meta el código. Si el servidor contesta
    // al momento, se espera un poco antes de volver a preguntar; y como mucho 6 minutos en total.
    const t0 = Date.now();
    while (run.current === myRun) {
      if (Date.now() - t0 > 6 * 60_000) { setError("Está tardando demasiado. Genera otro código."); setPhase("error"); return; }
      let r: Step;
      const t = Date.now();
      try { r = await waCall<Step>("auth_wait", { intent_id: intentId }); }
      catch (e) { if (run.current !== myRun) return; setError((e as Error).message); setPhase("error"); return; }
      if (run.current !== myRun) return;
      if (r.step !== "connected" && Date.now() - t < 2_000) { await new Promise((res) => setTimeout(res, 2_000)); if (run.current !== myRun) return; }
      if (r.step === "connected") {
        setPhase("connected");
        toast.success("WhatsApp conectado");
        onConnected(r.accounts || []);
        return;
      }
      if (r.step === "qr" && r.qrcode) { await draw(r.qrcode); setPhase("qr"); if (r.intent_id) intentId = r.intent_id; continue; }
      if (r.step === "checkpoint") {
        if (r.type === "PAIRING_CODE" && r.code) { setPairing(String(r.code)); setPhase("pairing"); continue; }
        if (r.type === "LOADING") { setPhase("loading"); continue; }
        if (r.type === "PROCESS_STOPPED") { setError("No se ha podido completar la conexión. Vuelve a intentarlo."); setPhase("error"); return; }
        setPhase("loading"); continue;
      }
      if (r.step === "error") {
        if (r.code === "waiting") continue;
        if (r.code === "expired") {
          // Nadie escaneó a tiempo: se pide otro QR solo, sin que el usuario tenga que hacer nada.
          if (m === "qr" && refreshes.current < MAX_AUTO_REFRESH) { refreshes.current++; void start("qr", myRun); return; }
          setError(m === "qr" ? "El código QR ha caducado." : "El código ha caducado."); setPhase("error"); return;
        }
        setError(r.message || "No se ha podido conectar."); setPhase("error"); return;
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draw, onConnected]);

  const start = useCallback(async (m: "qr" | "phone", reuseRun?: number) => {
    const myRun = reuseRun ?? ++run.current;
    setError(null); setPairing(null);
    if (!reuseRun) setQrImg(null);
    setPhase("starting");
    let r: Step;
    try { r = await waCall<Step>("auth_start", m === "phone" ? { mode: "phone", phone } : { mode: "qr" }); }
    catch (e) { if (run.current === myRun) { setError((e as Error).message); setPhase("error"); } return; }
    if (run.current !== myRun) return;
    if (r.step === "error" && r.code === "limite_cuentas" && r.seats) { setOffer(r.seats); return; }
    if (r.step === "error") { setError(r.message || "No se ha podido empezar."); setPhase(m === "phone" ? "phone_form" : "error"); return; }
    if (r.step === "qr" && r.qrcode && r.intent_id) { await draw(r.qrcode); setPhase("qr"); void waitLoop(r.intent_id, myRun, m); return; }
    if (r.step === "checkpoint" && r.intent_id) {
      if (r.type === "PAIRING_CODE" && r.code) { setPairing(String(r.code)); setPhase("pairing"); }
      else setPhase("loading");
      void waitLoop(r.intent_id, myRun, m);
      return;
    }
    setError("No se ha podido empezar la conexión."); setPhase("error");
  }, [draw, phone, waitLoop]);

  // Al abrir: QR directamente. Al cerrar: se corta lo que estuviera esperando.
  useEffect(() => {
    if (open) { refreshes.current = 0; setMode("qr"); if (limit) setOffer(limit); else { setOffer(null); void start("qr"); } }
    else run.current++;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const switchMode = (m: "qr" | "phone") => {
    if (m === mode) return;
    run.current++; setMode(m); setError(null);
    if (m === "qr") { refreshes.current = 0; void start("qr"); } else setPhase("phone_form");
  };

  const pairingPretty = pairing ? pairing.replace(/[^A-Za-z0-9]/g, "").replace(/(.{4})(?=.)/g, "$1-") : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[640px] gap-0 overflow-hidden rounded-[24px] p-0 [&>button.absolute]:hidden">
        <div className="flex items-start justify-between gap-4 border-b border-border/60 px-6 py-5">
          <div>
            <DialogTitle className="text-[20px] font-extrabold tracking-tight text-foreground">Conecta tu WhatsApp</DialogTitle>
            <DialogDescription className="text-[13.5px] text-muted-foreground">Mejor con un número de trabajo. Tarda menos de un minuto.</DialogDescription>
          </div>
          <button onClick={() => onOpenChange(false)} aria-label="Cerrar" className="flex h-9 w-9 items-center justify-center rounded-xl border border-border/60 hover:bg-muted"><X className="h-4 w-4" /></button>
        </div>

        {phase !== "connected" && !offer && (
          <div className="flex gap-1.5 px-6 pt-4">
            {([["qr", "Escanear QR", QrCode], ["phone", "Con mi número", Smartphone]] as const).map(([k, label, Icon]) => (
              <button key={k} type="button" onClick={() => switchMode(k)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors ${mode === k ? "bg-[#E8F8EE] text-[#128C4A] dark:bg-green-500/15 dark:text-green-300" : "text-muted-foreground hover:bg-muted"}`}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
        )}

        <div className="px-6 py-5">
          {offer ? (
            <ExtraSeatOffer seats={offer} buy={() => waCall<{ seats: Plazas }>("buy_seat")}
              onBought={() => { setOffer(null); refreshes.current = 0; setMode("qr"); void start("qr"); }} />
          ) : phase === "connected" ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center">
              <CheckCircle2 className="h-14 w-14 text-[#25D366]" />
              <h3 className="text-[19px] font-extrabold text-foreground">¡WhatsApp conectado!</h3>
              <p className="max-w-sm text-[14px] text-muted-foreground">Ya puedes crear campañas y ver tus chats en el Unibox. Por seguridad, empezará a enviar a las 24 h.</p>
              <button type="button" onClick={() => onOpenChange(false)} className="mt-2 rounded-xl bg-[#25D366] px-5 py-2.5 text-[14px] font-bold text-white hover:brightness-105">Listo</button>
            </div>
          ) : mode === "qr" ? (
            <div className="grid items-center gap-6 sm:grid-cols-[1fr_auto]">
              <ol className="space-y-3 text-[14px] text-foreground">
                {["Abre WhatsApp en tu móvil", "Toca ⋮ Menú (o Ajustes) › Dispositivos vinculados", "Pulsa «Vincular un dispositivo»", "Apunta la cámara a este código"].map((t, i) => (
                  <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E8F8EE] text-[12px] font-bold text-[#128C4A] dark:bg-green-500/15 dark:text-green-300">{i + 1}</span>{t}</li>
                ))}
              </ol>
              <div className="relative mx-auto flex h-[220px] w-[220px] items-center justify-center rounded-2xl border border-border/60 bg-white p-2 shadow-sm">
                {qrImg && (phase === "qr" || phase === "starting") ? <img src={qrImg} alt="Código QR para vincular WhatsApp" className={`h-full w-full ${phase === "starting" ? "opacity-30" : ""}`} /> : null}
                {(phase === "starting" || phase === "loading") && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[13px] font-medium text-slate-600">
                    <Loader2 className="h-7 w-7 animate-spin text-[#25D366]" />{phase === "loading" ? "Conectando…" : "Preparando el código…"}
                  </div>
                )}
                {phase === "error" && (
                  <div className="flex flex-col items-center gap-2 px-3 text-center text-[13px] text-slate-600">
                    {error}
                    <button type="button" onClick={() => { refreshes.current = 0; void start("qr"); }} className="inline-flex items-center gap-1.5 rounded-lg bg-[#25D366] px-3 py-1.5 text-[13px] font-semibold text-white"><RefreshCw className="h-3.5 w-3.5" /> Generar otro</button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {(phase === "phone_form" || phase === "error") && (
                <>
                  <p className="text-[14px] text-muted-foreground">Escribe el número de WhatsApp con el prefijo del país. Te daremos un código para meterlo en WhatsApp.</p>
                  <div className="flex gap-2">
                    <Input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="34 612 345 678" inputMode="tel" className="h-11 text-[15px]" />
                    <button type="button" onClick={() => void start("phone")} disabled={phone.replace(/\D/g, "").length < 8}
                      className="shrink-0 rounded-xl bg-[#25D366] px-4 text-[14px] font-bold text-white disabled:opacity-50">Recibir código</button>
                  </div>
                  {error && <p className="text-[13px] text-destructive">{error}</p>}
                </>
              )}
              {(phase === "starting" || (phase === "loading" && !pairing)) && <div className="flex items-center gap-2 py-6 text-[14px] text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin text-[#25D366]" /> Preparando el código…</div>}
              {(phase === "pairing" || phase === "loading") && pairing && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-border/60 bg-muted/30 py-5 text-center">
                    <div className="text-[12.5px] font-medium text-muted-foreground">Tu código</div>
                    <div className="mt-1 font-mono text-[32px] font-extrabold tracking-[0.15em] text-foreground">{pairingPretty}</div>
                  </div>
                  <ol className="space-y-2 text-[14px] text-foreground">
                    {["En el móvil: WhatsApp › Dispositivos vinculados › Vincular un dispositivo", "Toca «Vincular con el número de teléfono»", "Escribe este código"].map((t, i) => (
                      <li key={t} className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E8F8EE] text-[12px] font-bold text-[#128C4A]">{i + 1}</span>{t}</li>
                    ))}
                  </ol>
                  <div className="flex items-center gap-2 text-[13px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin text-[#25D366]" /> Esperando a que lo metas…</div>
                </div>
              )}
            </div>
          )}
        </div>

        {phase !== "connected" && !offer && onFallback && (
          <div className="border-t border-border/60 px-6 py-3 text-center">
            <button type="button" onClick={onFallback} className="text-[12.5px] font-medium text-muted-foreground underline-offset-2 hover:underline">¿Problemas? Conectar desde la página segura</button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
