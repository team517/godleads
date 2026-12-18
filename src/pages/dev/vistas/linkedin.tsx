import { useState } from "react";
import { Route, Routes, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { LinkedInList, type DayUsage } from "@/components/linkedin/LinkedInList";
import { LinkedInTemplates } from "@/components/linkedin/LinkedInTemplates";
import { LinkedInWizard } from "@/components/linkedin/LinkedInWizard";
import { LinkedInCampaignView } from "@/components/linkedin/LinkedInCampaignView";
import type { LiStats } from "@/components/linkedin/stats";
import { FLOW_TEMPLATES, type LiAccount, type LiCampaign, type LiStep } from "@/lib/linkedin";

/* Sólo en desarrollo: LinkedIn con datos de ejemplo (los del diseño, inventados) para compararlo con
   capturas/LinkedIn*.jpg. /_diseno/vista/linkedin?p=lista|plantillas|cuenta|leads|workflow|limites|revisar|detalle */

const noop = () => undefined;
const acc = (id: string, name: string, username: string, premium: boolean, inv: number): LiAccount => ({
  id, unipile_account_id: `u-${id}`, name, username, picture_url: null, status: "ok", daily_invites: inv, daily_messages: 50, daily_visits: 80,
  send_start_hour: 9, send_end_hour: 18, timezone: "Europe/Madrid", send_days: [1, 2, 3, 4, 5], paused_until: null, pause_reason: null,
  last_action_at: null, weekly_invites: 100, is_premium: premium, daily_follows: 30, weekly_follows: 100,
});
const ACCOUNTS = [acc("lucia", "Lucía Romero", "lucia-romero-demo", true, 25), acc("marc", "Marc Ferrer", "marc-ferrer-demo", false, 20)];
const USAGE: Record<string, DayUsage> = {
  lucia: { invite: 18, message: 32, visit: 41, inviteWeek: 74, follow: 0, followWeek: 0 },
  marc: { invite: 12, message: 21, visit: 30, inviteWeek: 52, follow: 0, followWeek: 0 },
};
const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
const camp = (id: string, name: string, status: LiCampaign["status"], account: string, ago: number): LiCampaign => ({
  id, name, status, account_id: account, withdraw_after_days: 21, launched_at: status === "draft" ? null : day(ago), created_at: day(ago + 1), updated_at: day(1),
});
const CAMPS: LiCampaign[] = [
  camp("c1", "SaaS Founders · LinkedIn", "active", "lucia", 12), camp("c2", "Agencias Barcelona", "active", "lucia", 9),
  camp("c3", "CEOs eCommerce · Multicanal", "active", "marc", 8), camp("c4", "Reactivar contactos 2025", "active", "lucia", 20),
  camp("c5", "Webinar Growth · Marzo", "paused", "marc", 30), camp("c6", "Fintech Madrid", "completed", "marc", 60),
  camp("c7", "Directores de marketing · Q1", "draft", "lucia", 0),
];
const st = (id: string, total: number, done: number, inv: number, acc: number, rep: number): LiStats => ({
  campaign_id: id, total, queued: total - done, invited: inv, accepted: acc, replied: rep, finished: 0, not_accepted: 0, failed: 0,
  invites_sent: inv, messages_sent: Math.round(acc * 1.6), emails_sent: id === "c3" ? 64 : 0, whatsapp_sent: 0, follows_sent: 0,
} as LiStats);
const STATS = new Map<string, LiStats>([
  ["c1", st("c1", 300, 186, 186, 74, 21)], ["c2", st("c2", 200, 68, 68, 36, 9)], ["c3", st("c3", 250, 120, 120, 43, 14)],
  ["c4", st("c4", 420, 310, 0, 0, 37)], ["c5", st("c5", 150, 90, 90, 46, 22)], ["c6", st("c6", 300, 300, 300, 124, 33)], ["c7", st("c7", 0, 0, 0, 0, 0)],
]);
const FLOWS = new Map<string, { name: string; invite: boolean }>([
  ["c1", { name: "Conectar y conversar", invite: true }], ["c2", { name: "Conectar y conversar", invite: true }], ["c3", { name: "LinkedIn + Email", invite: true }],
  ["c4", { name: "Reactivar contactos", invite: false }], ["c5", { name: "Invitación sin nota", invite: true }], ["c6", { name: "Conectar y conversar", invite: true }],
  ["c7", { name: "Desde cero", invite: false }],
]);
const LIVE = [
  { kind: "visit", title: "Perfil visitado", sub: "Álvaro M. · CEO en Kubbo" },
  { kind: "invite", title: "Invitación enviada", sub: "“Hola Sara, vi que lideras el equipo de ventas…”" },
  { kind: "accepted", title: "Invitación aceptada", sub: "Javier O. · Head of Sales en Lumbra" },
  { kind: "message", title: "Mensaje enviado", sub: "“Gracias por aceptar, Javier. ¿Te cuento…”" },
  { kind: "reply", title: "¡Ha respondido!", sub: "“Suena interesante, ¿hablamos el jueves?”" },
];
const FACES = ["Laura Martín", "Javier Ortega", "Sofía Navarro", "Pablo Ruiz", "Elena Castro"].map((name) => ({ name, pic: null }));
const tplSteps = (id: string): LiStep[] => (FLOW_TEMPLATES.find((t) => t.id === id)?.steps || FLOW_TEMPLATES[0].steps).map((s, i) => ({ ...s, step_order: i }));

function Vista() {
  const [params, setParams] = useSearchParams();
  const p = params.get("p") || "lista";
  const go = (np: string) => setParams({ p: np });
  const [stepIdx, setStepIdx] = useState<number | null>(null);
  const wizardStep = stepIdx ?? ({ cuenta: 1, leads: 2, workflow: 3, mensaje: 3, limites: 4, revisar: 5 } as Record<string, number>)[p];
  const flow = params.get("f") || "conexion";

  if (p === "plantillas") return <LinkedInTemplates saved={[]} onBack={() => go("lista")} onUse={() => go("cuenta")} />;
  if (wizardStep) {
    return (
      <LinkedInWizard campaign={camp("c7", "SaaS Founders · LinkedIn", "draft", "lucia", 0)} template={null} accounts={ACCOUNTS}
        step={wizardStep} onStep={setStepIdx} onBack={() => go("plantillas")} backLabel="Plantillas" onCreated={noop} onChanged={noop}
        onLaunched={() => go("detalle")} onConnect={noop} onChangeTemplate={() => go("plantillas")}
        sample={{ steps: tplSteps(flow), leads: 248, faces: FACES }} />
    );
  }
  if (p === "detalle") {
    return (
      <LinkedInCampaignView campaign={CAMPS[0]} accounts={ACCOUNTS} stats={STATS.get("c1")!} justLaunched onBack={() => go("lista")} onChanged={noop}
        onEdit={(n) => setStepIdx(n)} sample={{ steps: tplSteps("conexion"), visits: 214, invToday: 18 }} />
    );
  }
  return (
    <LinkedInList accounts={ACCOUNTS} usage={USAGE} campaigns={CAMPS} stats={STATS} flows={FLOWS} followIds={new Set()}
      onCreate={() => go("plantillas")} onOpen={(c) => go(c.launched_at ? "detalle" : "workflow")} onConnect={noop} onAccounts={noop}
      onPause={noop} onDelete={noop} liveEvents={params.get("vivo") === "0" ? [] : LIVE} />
  );
}

export default function LinkedInVista() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="*" element={<div className="lkd-page" style={{ minHeight: "100%", background: "#FAFAFA" }}><Vista /></div>} />
      </Route>
    </Routes>
  );
}
