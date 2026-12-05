// Flujos guardados (02-12-2026): la secuencia de una campaña (pasos, textos y esperas) guardada por el
// usuario para reutilizarla al crear otra campaña del mismo canal.
import { supabase } from "@/integrations/supabase/client";
import type { FlowTemplate, LiStep, StepKind } from "@/lib/linkedin";

export type FlowChannel = "linkedin" | "whatsapp";
export interface SavedFlow { id: string; name: string; steps: LiStep[]; created_at: string }
export const SAVED_PREFIX = "saved:";
export const SCRATCH_ID = "desde-cero";

/** Solo lo que hace falta para rehacer la secuencia (sin ids de la campaña de origen). */
export function cleanSteps(steps: LiStep[]): LiStep[] {
  return steps.map((s, i) => ({
    step_order: i, kind: s.kind as StepKind, delay_days: Math.max(0, Math.min(60, Math.round(Number(s.delay_days) || 0))),
    body: String(s.body || ""), subject: String(s.subject || ""),
  }));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = () => (supabase as any).from("saved_flows");

export async function listSavedFlows(channel: FlowChannel): Promise<SavedFlow[]> {
  const { data, error } = await db().select("id, name, steps, created_at").eq("channel", channel).order("created_at", { ascending: false }).limit(50);
  if (error) throw new Error(error.message);
  return ((data || []) as SavedFlow[]).map((f) => ({ ...f, steps: cleanSteps(Array.isArray(f.steps) ? f.steps : []) }));
}

export async function saveFlow(userId: string, channel: FlowChannel, name: string, steps: LiStep[]): Promise<void> {
  const clean = cleanSteps(steps);
  if (!clean.length) throw new Error("La secuencia no tiene pasos.");
  const { error } = await db().insert({ user_id: userId, channel, name: name.trim().slice(0, 80), steps: clean });
  if (error) throw new Error(error.message);
}

export async function removeSavedFlow(id: string): Promise<void> {
  const { error } = await db().delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** Flujo guardado → tarjeta del selector de flujos. */
export function savedToTemplate(f: SavedFlow): FlowTemplate {
  // WhatsApp quitado (05-12-2026): un flujo guardado con paso de WhatsApp se usa sin ese paso.
  const steps = f.steps.filter((s) => s.kind !== "whatsapp").map((s, i) => ({ ...s, step_order: i }));
  return { id: SAVED_PREFIX + f.id, name: f.name, badge: "Guardado", description: "Tu flujo guardado, con sus textos y esperas.", steps };
}
