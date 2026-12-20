import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ExternalLink, KeyRound, Loader2, Unplug } from "lucide-react";
import { CalendlyLogo } from "./CalendlyLogo";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/* Calendly en Configuración › Perfil (04-12-2026). El token se pega aquí, va directo a la función
   `calendly` y nunca vuelve al navegador: después solo se ve la cuenta conectada. */

export interface CalendlyStatus {
  connected: boolean;
  email?: string | null;
  name?: string | null;
  timezone?: string | null;
  scheduling_url?: string | null;
  event_type_uri?: string | null;
  event_type_name?: string | null;
  auto_book?: boolean;
  event_types?: { uri: string; name: string; duration: number; is_paid: boolean; kind: string; questions: number }[];
  error?: string;
}

export async function calendlyCall<T = CalendlyStatus>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("calendly", { body });
  if (error) {
    // El cuerpo del 400 trae el motivo en castellano.
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* nada */ }
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as T;
}

export function CalendlyCard() {
  const [st, setSt] = useState<CalendlyStatus | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<null | "connect" | "save" | "off">(null);

  const load = useCallback(async () => {
    try { setSt(await calendlyCall({ action: "status" })); } catch (e: any) { setSt({ connected: false, error: e.message }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const connect = async () => {
    if (!token.trim()) return;
    setBusy("connect");
    try { setSt(await calendlyCall({ action: "connect", token: token.trim() })); setToken(""); toast.success("Calendly conectado"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const save = async (patch: Record<string, unknown>) => {
    setBusy("save");
    try { setSt(await calendlyCall({ action: "settings", ...patch })); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const disconnect = async () => {
    if (!window.confirm("¿Desconectar Calendly? Se borra el token guardado y deja de agendar desde el Unibox.")) return;
    setBusy("off");
    try { setSt(await calendlyCall({ action: "disconnect" })); toast.success("Calendly desconectado"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="font-display"><CalendlyLogo size={34} /></CardTitle>
          {st?.connected ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
          ) : st ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">Sin conectar</span>
          ) : null}
        </div>
        <CardDescription className="pt-1">
          Agenda la reunión directamente desde el Unibox cuando un lead la pide: sin que tenga que abrir tu enlace.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!st ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
        ) : !st.connected ? (
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="calendly-token">Token personal de Calendly</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="calendly-token" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="Pega aquí tu token" className="flex-1" />
                <Button onClick={connect} disabled={!token.trim() || busy === "connect"} className="gap-2">
                  {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />} Conectar
                </Button>
              </div>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              En Calendly: <b>Integraciones › API y webhooks › Tokens de acceso personal › Generar nuevo token</b>.
              Se guarda solo en el servidor y no se vuelve a mostrar. Para agendar por API hace falta un plan de pago de Calendly (Standard o superior).{" "}
              <a href="https://calendly.com/integrations/api_webhooks" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                Abrir Calendly <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">Conectado{st.name ? ` como ${st.name}` : ""}</p>
                <p className="truncate text-xs text-muted-foreground">{st.email}{st.timezone ? ` · ${st.timezone}` : ""}</p>
              </div>
              <Button variant="outline" size="sm" onClick={disconnect} disabled={busy === "off"} className="gap-1.5">
                {busy === "off" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />} Desconectar
              </Button>
            </div>

            <div className="space-y-2">
              <Label>Tipo de reunión que se agenda</Label>
              <Select value={st.event_type_uri || ""} onValueChange={(v) => save({ event_type_uri: v })} disabled={busy === "save"}>
                <SelectTrigger aria-label="Tipo de reunión"><SelectValue placeholder="Elige un tipo de evento" /></SelectTrigger>
                <SelectContent>
                  {(st.event_types || []).map((e) => (
                    <SelectItem key={e.uri} value={e.uri} disabled={e.is_paid}>
                      {e.name} · {e.duration} min{e.questions ? ` · ${e.questions} pregunta${e.questions === 1 ? "" : "s"}` : ""}{e.is_paid ? " (de pago, no se puede)" : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3">
              <div className="space-y-1">
                <Label htmlFor="calendly-auto" className="text-sm font-semibold">Agendar solo desde el Unibox</Label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Cuando llega una respuesta «Interesado» que pide reunión, la agenda en tu Calendly con el correo de quien escribe:
                  a la hora que dijo si está libre (o la más cercana) o, si no dijo ninguna, en tu primer hueco libre.
                  Añade como invitados a las personas en copia y responde las preguntas del formulario.
                  Después deja en el Unibox el correo para que acepte la invitación: <b>solo tienes que darle a Enviar</b>.
                </p>
              </div>
              <Switch id="calendly-auto" checked={!!st.auto_book} onCheckedChange={(v) => save({ auto_book: v })} disabled={busy === "save" || !st.event_type_uri} />
            </div>
            <p className="text-xs text-muted-foreground">Aunque esté apagado, en cada conversación del Unibox tienes el botón «Reservar Calendly»: con un clic reserva la reunión y le envía el correo para que acepte.</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
