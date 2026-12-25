import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { PERSONALIZE_SYSTEM, promptForLead, generatePersonalized, tipoFalloIa } from "../_shared/personalize-ai.ts";
import { REVIEW_SYSTEM, defectosDe, revisarTexto } from "../_shared/personalize-review.ts";
import { resolveAiKeyForUser } from "../_shared/ai-key.ts";
import { cobrarMonedas, devolverMonedas, costePersonalizar, devolucionPersonalizar } from "../_shared/coins.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

/** Cuántas personalizaciones lleva a la vez una misma pasada (cada una con 5 leads en vuelo). */
const MAX_JOBS = 4;
const CONCURRENCY = 5;
const MAX_MS = 90_000;
const MAX_ROWS = 120;
/** Un trabajo "running" sin avanzar en este tiempo se da por parado y se puede retomar. Un grupo de
 *  5 leads puede tardar más de un minuto si la IA va lenta; con 60 s otro proceso lo daba por
 *  muerto y se ponía a generar los mismos leads a la vez. */
const STALE_MS = 120_000;
/** Pasadas en las que se reintenta un lead al que le falla la IA antes de darlo por error. Cada
 *  pasada ya hace 3 intentos seguidos, así que un lead sólo queda en error tras 12 intentos. */
const MAX_INTENTOS = 4;
/** Lo que hace falta del trabajo para procesarlo — SIN sus celdas pesadas (rows / results). */
const JOB_COLS = "id, user_id, prompt, provider, storage, total, done, ok, failed, coins_charged, coins_ok_base, coins_settled, aviso, rev_todos, rev_desde, rev_total";

type Results = Record<string, { message: string; error?: string }>;
type Fila = { idx: number; data: Record<string, any>; attempts?: number; revision?: string | null; message?: string | null; esperas?: number };
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const reqBody = await req.json().catch(() => ({}));
  let onlyUser: string | null = null;
  if (!cronOrServiceAuthorised(req, reqBody)) {
    const user = await userFromRequest(req);
    if (!user) return unauthorized(corsHeaders);
    onlyUser = user.id; // el botón de Personalización empuja SUS trabajos, no los de otros
  }
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const deepseekKey = Deno.env.get("DEEPSEEK_API_KEY");
  const claudeKey = Deno.env.get("ANTHROPIC_API_KEY");
  const jobs = () => db.from("personalization_csv_jobs");
  const ahora = () => new Date().toISOString();

  /** Al acabar o pararse una lista pagada: devuelve lo que no salió bien (una sola vez). */
  const liquidar = async (jobId: string) => {
    const { data: j } = await jobs().select("user_id, ok, coins_charged, coins_ok_base, coins_settled, status").eq("id", jobId).maybeSingle();
    if (!j || (j as any).coins_settled || !((j as any).coins_charged > 0)) return;
    if (!["completed", "cancelled", "error"].includes((j as any).status)) return;
    // Se marca primero (si dos procesos llegan a la vez, sólo uno devuelve).
    const { data: marcado } = await jobs().update({ coins_settled: true }).eq("id", jobId).eq("coins_settled", false).select("id");
    if (!marcado?.length) return;
    const hechos = Math.max(0, Number((j as any).ok || 0) - Number((j as any).coins_ok_base || 0));
    const devolver = devolucionPersonalizar(Number((j as any).coins_charged), hechos);
    if (devolver > 0) {
      const { data: u } = await db.auth.admin.getUserById((j as any).user_id);
      await devolverMonedas(db, (j as any).user_id, String(u?.user?.email || "").toLowerCase(), devolver);
    }
  };

  /** Una tanda de UN trabajo: hasta 120 leads o 90 s. Devuelve cómo ha quedado. */
  const procesar = async (job: any) => {
    // Monedas (13-11-2026): con clave de IA propia o siendo del equipo / cliente gestionado, gratis;
    // si no, la IA de la plataforma a 0,75 monedas por lead: la LISTA ENTERA se cobra al empezar
    // (atómico) y al terminar se devuelve lo que no salió bien. Sin monedas, "sin_monedas" y sigue
    // sola en cuanto haya saldo.
    const { data: dueno } = await db.auth.admin.getUserById(job.user_id);
    const email = String(dueno?.user?.email || "").toLowerCase();
    const aiKey = await resolveAiKeyForUser(db as any, job.user_id, email);
    const propia = aiKey !== "needs_key" && aiKey.source === "user" ? aiKey : null;
    const cobra = aiKey === "needs_key";
    const provider = !propia && job.provider === "claude" && claudeKey ? "claude" : "deepseek";
    if (provider === "deepseek" && !(propia?.apiKey || deepseekKey)) {
      await jobs().update({ status: "error", updated_at: ahora() }).eq("id", job.id);
      return { job_id: job.id, error: "DEEPSEEK_API_KEY missing" };
    }
    const system = PERSONALIZE_SYSTEM;
    const motor = {
      provider: provider as "claude" | "deepseek", deepseekKey: propia?.apiKey || deepseekKey, claudeKey: propia ? undefined : claudeKey,
      ...(propia ? { baseUrl: propia.baseUrl, model: propia.model } : {}), sabeEsperar: true,
    };
    const gen = (p: string) => generatePersonalized({ ...motor, system, userPrompt: p, temperature: 0.7, retries: 2 });
    /** El corrector: lee el texto y contesta en JSON si está bien o cómo queda arreglado. */
    const corrector = (p: string) => generatePersonalized({ ...motor, system: REVIEW_SYSTEM, userPrompt: p, temperature: 0, maxTokens: 2000, retries: 0, json: true });
    const porFilas = job.storage === "rows";

    // ── De dónde salen los leads pendientes y dónde se guarda cada mensaje ──
    let pendientes: Fila[] = [];
    let total = Number(job.total) || 0;
    const results: Results = {};              // sólo trabajos antiguos (todo en una celda)
    let done = Number(job.done) || 0, ok = Number(job.ok) || 0, failed = Number(job.failed) || 0;

    if (porFilas) {
      // Cada lead es una fila: se piden sólo los que faltan, y sólo los de esta tanda.
      // Primero los que nunca se han intentado; los que fallaron, después (no frenan al resto).
      const { data, error } = await db.from("personalization_csv_rows").select("idx, data, attempts, revision")
        .eq("job_id", job.id).eq("done", false)
        .order("attempts", { ascending: true }).order("idx", { ascending: true }).limit(MAX_ROWS);
      if (error) throw new Error(error.message);
      pendientes = (data || []) as Fila[];
    } else {
      const { data: pesado } = await jobs().select("rows, results").eq("id", job.id).maybeSingle();
      const rows: { __idx: number; [k: string]: any }[] = Array.isArray((pesado as any)?.rows) ? (pesado as any).rows : [];
      Object.assign(results, (pesado as any)?.results || {});
      total = rows.length;
      pendientes = rows.filter((r) => !(String(r.__idx) in results)).map(({ __idx, ...data }) => ({ idx: __idx, data }));
    }

    /** Recuento exacto (trabajos por filas: se cuenta en la tabla; antiguos: en la celda). */
    const recontar = async () => {
      if (!porFilas) {
        done = Object.keys(results).length;
        ok = Object.values(results).filter((x) => x.message && !x.error).length;
        failed = Object.values(results).filter((x) => x.error).length;
        return;
      }
      const cuenta = async (q: any) => (await q).count || 0;
      const base = () => db.from("personalization_csv_rows").select("idx", { count: "exact", head: true }).eq("job_id", job.id);
      [total, done, failed] = await Promise.all([cuenta(base()), cuenta(base().eq("done", true)), cuenta(base().eq("done", true).not("error", "is", null))]);
      ok = done - failed;
    };

    // ── Corrección (26-12-2026): rehacer los que fallaron y revisar los que ya están escritos ──
    const corrige = porFilas && job.rev_total != null;
    const filas = () => db.from("personalization_csv_rows");
    /** Los que esperan revisión: los elegidos a mano y, si se pidió la lista entera, todos los no revisados. */
    const porRevisar = (q: any) => {
      const b = q.eq("job_id", job.id).eq("done", true).is("error", null);
      return job.rev_todos ? b.is("revisado_at", null) : b.eq("revisar", true);
    };
    /** Cómo va la corrección, contado en la tabla. `faltan` = 0 cuando no hay nada que revisar. */
    const recontarRevision = async (): Promise<{ faltan: number; campos: Record<string, number> }> => {
      if (!corrige) return { faltan: 0, campos: {} };
      const cuenta = async (q: any) => { const { count, error } = await q; if (error) throw new Error(error.message); return count || 0; };
      const hechas = (estado: string) => cuenta(filas().select("idx", { count: "exact", head: true }).eq("job_id", job.id).gte("revisado_at", job.rev_desde).eq("revision", estado));
      const [revisar, rehacer, corregidos, rehechos, fallos] = await Promise.all([
        cuenta(porRevisar(filas().select("idx", { count: "exact", head: true }))),
        cuenta((() => {
          const q = filas().select("idx", { count: "exact", head: true }).eq("job_id", job.id).eq("done", false);
          return job.rev_todos ? q : q.eq("revision", "rehacer"); // lista entera: también los que aún se escriben
        })()),
        hechas("corregido"), hechas("rehecho"), hechas("fallo"),
      ]);
      return { faltan: revisar, campos: { rev_hechos: Math.max(0, Number(job.rev_total) - revisar - rehacer), rev_corregidos: corregidos, rev_rehechos: rehechos, rev_fallos: fallos } };
    };

    // Cobro de la lista entera, una sola vez (lo que queda por hacer cuando empieza).
    if (cobra && job.coins_charged == null) {
      await recontar();
      const porHacer = Math.max(0, total - ok);
      const importe = costePersonalizar(porHacer);
      const cobro = await cobrarMonedas(db, job.user_id, email, importe);
      if (!cobro.ok) {
        await jobs().update({ status: "sin_monedas", done, ok, failed, total, updated_at: ahora() }).eq("id", job.id).neq("status", "cancelled");
        return { job_id: job.id, sin_monedas: true, required: cobro.required, available: cobro.available };
      }
      job.coins_charged = cobro.gratis ? 0 : importe;
      job.coins_ok_base = ok;
      await jobs().update({ coins_charged: job.coins_charged, coins_ok_base: ok, updated_at: ahora() }).eq("id", job.id);
    }

    const startMs = Date.now();
    let processed = 0;
    /** Por qué se ha parado la tanda, si es la IA la que no puede (no es culpa de ningún lead). */
    let aviso: string | null = null;
    /** Cuántos a la vez. Si la última vez la IA no podía, se prueba con uno antes de lanzar el resto. */
    let aLaVez = job.aviso ? 1 : CONCURRENCY;

    /**
     * Recorre una cola de leads por grupos. `hacer` devuelve lo que hay que apuntar de cada uno y
     * `apuntar` lo guarda. Devuelve "parar" si han parado o borrado la lista.
     * Sin saldo → se corta y la lista espera. Saturada → el lead vuelve a la cola y se va más despacio.
     */
    const recorrer = async <R>(cola: Fila[], hacer: (r: Fila) => Promise<R>, apuntar: (hechos: { r: Fila; s: PromiseSettledResult<R> }[]) => Promise<void>): Promise<"parar" | null> => {
      while (cola.length && !aviso && processed < MAX_ROWS && (Date.now() - startMs) < MAX_MS) {
        // Respect a Stop pressed mid-run: re-read status each group (~5 rows apart) and, if the
        // user cancelled, save whatever is done and BAIL — without ever writing "running" again.
        // This clobber (progress write resurrecting a cancelled job) was why "Parar" no paraba.
        const { data: cur } = await jobs().select("status").eq("id", job.id).maybeSingle();
        if (!cur || (cur as any).status === "cancelled") return "parar";
        const chunk = cola.splice(0, aLaVez);
        const settled = await Promise.allSettled(chunk.map(hacer));
        const hechos: { r: Fila; s: PromiseSettledResult<R> }[] = [];
        let saturada = false;
        settled.forEach((s, j) => {
          const tipo = s.status === "rejected" ? tipoFalloIa(s.reason) : null;
          if (!tipo) { hechos.push({ r: chunk[j], s }); return; }
          if (tipo === "saldo") aviso = propia ? "clave_sin_saldo" : "ia_sin_saldo";
          else if (tipo === "clave") aviso = propia ? "clave_mala" : "ia_sin_saldo";
          else {
            saturada = true;
            chunk[j].esperas = (chunk[j].esperas || 0) + 1;
            if (chunk[j].esperas! >= 5) aviso = aviso || "ia_saturada"; else cola.push(chunk[j]);
          }
        });
        if (hechos.length) { await apuntar(hechos); processed += hechos.length; }
        if (saturada && !aviso) { aLaVez = Math.max(1, Math.floor(aLaVez / 2)); await esperar(2000 + Math.random() * 2000); }
        else if (aLaVez < CONCURRENCY) aLaVez++;
      }
      return null;
    };
    const cortar = async () => {
      const { data: cur } = await jobs().select("status").eq("id", job.id).maybeSingle();
      if (!cur) return { job_id: job.id, deleted: true }; // lo han borrado del registro a mitad
      await recontar();
      const rev = await recontarRevision();
      await jobs().update({ ...(porFilas ? {} : { results }), done, ok, failed, ...rev.campos, updated_at: ahora() }).eq("id", job.id).eq("status", "cancelled");
      return { job_id: job.id, cancelled: true };
    };

    // 1) Los que faltan por escribir. UN lead = UNA llamada a la IA con SUS datos.
    const escribir = async (r: Fila) => {
      const texto = await gen(promptForLead(job.prompt, r.data));
      // Al rehacer uno que falló se comprueba que no traiga huecos ni restos; si los trae, otra vez.
      return r.revision === "rehacer" && defectosDe(texto).length ? await gen(promptForLead(job.prompt, r.data)) : texto;
    };
    if (await recorrer(pendientes, escribir, async (hechos) => {
      const salidas = hechos.map(({ r, s }) => {
        const intentos = (r.attempts || 0) + 1;
        const error = s.status === "fulfilled" ? null : String((s as PromiseRejectedResult).reason).slice(0, 200);
        return {
          idx: r.idx, intentos, rehacer: r.revision === "rehacer",
          message: s.status === "fulfilled" ? s.value : "",
          error,
          // Un fallo NO cierra el lead: se queda pendiente y se reintenta en otra pasada.
          cerrado: !error || intentos >= MAX_INTENTOS,
        };
      });
      if (porFilas) {
        await Promise.all(salidas.map((o) =>
          filas().update({
            message: o.message, error: o.error, done: o.cerrado, attempts: o.intentos,
            ...(o.rehacer && o.cerrado ? { revision: o.error ? null : "rehecho", revisado_at: o.error ? null : ahora() } : {}),
          }).eq("job_id", job.id).eq("idx", o.idx)));
        done += salidas.filter((o) => o.cerrado).length;
        failed += salidas.filter((o) => o.cerrado && o.error).length;
        ok = done - failed;
      } else {
        for (const o of salidas) results[String(o.idx)] = o.error ? { message: "", error: o.error } : { message: o.message };
        await recontar();
      }
      // Progreso tras cada grupo → se ve en vivo y aguanta una caída.
      // `.neq(cancelled)` so a Stop that lands during the await above is never overwritten.
      await jobs().update({
        ...(porFilas ? {} : { results }), done, ok, failed, total,
        status: "running", ...(job.aviso ? { aviso: null } : {}),
        updated_at: ahora(),
      }).eq("id", job.id).neq("status", "cancelled");
    })) return await cortar();

    // 2) Los que hay que revisar: con lo que quede de tanda. El texto que hay no se toca hasta tener
    //    uno mejor, así que la lista se puede descargar o enviar mientras tanto.
    if (corrige && !aviso && processed < MAX_ROWS && (Date.now() - startMs) < MAX_MS) {
      const { data, error } = await porRevisar(filas().select("idx, data, message")).order("idx", { ascending: true }).limit(MAX_ROWS - processed);
      if (error) throw new Error(error.message);
      let hechosTanda = 0;
      const { campos } = await recontarRevision();
      if (await recorrer((data || []) as Fila[], (r) => revisarTexto({
        prompt: job.prompt, data: r.data, texto: r.message || "", preguntar: corrector, rehacer: () => gen(promptForLead(job.prompt, r.data)),
      }), async (hechos) => {
        await Promise.all(hechos.map(({ r, s }) => {
          const v = s.status === "fulfilled" ? s.value : { estado: "fallo" as const, nota: "la IA no contestó" };
          return filas().update({
            revisar: false, revisado_at: ahora(), revision: v.estado,
            revision_nota: v.estado === "ok" ? null : v.nota,
            ...(v.estado === "corregido" ? { message: v.texto, antes: r.message || "" } : {}),
          }).eq("job_id", job.id).eq("idx", r.idx).eq("done", true);
        }));
        hechosTanda += hechos.length;
        await jobs().update({ status: "running", rev_hechos: (campos.rev_hechos || 0) + hechosTanda, ...(job.aviso ? { aviso: null } : {}), updated_at: ahora() })
          .eq("id", job.id).neq("status", "cancelled");
      })) return await cortar();
    }

    await recontar(); // el número exacto, por si otro proceso tocó el mismo trabajo
    const rev = await recontarRevision();
    if (total > 0 && done >= total && rev.faltan === 0) {
      await jobs().update({ status: "completed", done, ok, failed, total, ...rev.campos, rev_todos: false, aviso: null, updated_at: ahora() }).eq("id", job.id).neq("status", "cancelled");
      await liquidar(job.id);
    } else {
      // Tanda terminada y quedan leads: se SUELTA el trabajo (pending) para que la siguiente pasada
      // lo coja ya. Si se quedara en "running" habría que esperar a que se diera por parado.
      await jobs().update({ status: "pending", done, ok, failed, total, ...rev.campos, aviso, updated_at: ahora() }).eq("id", job.id).eq("status", "running");
    }
    if (aviso) return { job_id: job.id, processed, done, total, aviso };
    return { job_id: job.id, processed, done, total };
  };

  try {
    // Listas pagadas que se pararon o acabaron sin liquidar (p. ej. paradas desde la página).
    {
      let q = jobs().select("id").in("status", ["cancelled", "completed", "error"]).gt("coins_charged", 0).eq("coins_settled", false).limit(10);
      if (onlyUser) q = q.eq("user_id", onlyUser);
      const { data: porLiquidar } = await q;
      for (const r of porLiquidar || []) await liquidar((r as any).id);
    }
    // Candidatos: pendientes, o "running" que llevan parados demasiado (→ se retoman). Se miran
    // primero los que más llevan esperando, así varias personalizaciones avanzan a la par.
    // ("uploading" = todavía se están subiendo sus leads: no se toca.)
    const staleIso = new Date(Date.now() - STALE_MS).toISOString();
    // "sin_monedas": se vuelve a intentar en cada pasada; en cuanto haya saldo, sigue solo.
    const disponible = `status.eq.pending,status.eq.sin_monedas,and(status.eq.running,updated_at.lt.${staleIso})`;
    let q = jobs().select("id").or(disponible).order("updated_at", { ascending: true }).limit(MAX_JOBS);
    if (onlyUser) q = q.eq("user_id", onlyUser);
    const { data: candidatos } = await q;
    if (!candidatos?.length) return json({ ok: true, idle: true });

    // La reserva es ATÓMICA: cada trabajo lo consigue UN solo proceso (el cron y el botón de la
    // página pueden llegar a la vez). Los que ya tiene otro proceso se dejan pasar.
    const tandas = await Promise.all(candidatos.map(async ({ id }: { id: string }) => {
      const { data: claimed } = await jobs()
        .update({ status: "running", updated_at: ahora() })
        .eq("id", id).or(disponible)
        .select(JOB_COLS);
      const job = claimed?.[0];
      if (!job) return null;
      try { return await procesar(job); }
      catch (e) {
        // Que un fallo no deje el trabajo "running" dos minutos: se suelta para reintentar.
        await jobs().update({ status: "pending", updated_at: ahora() }).eq("id", id).eq("status", "running");
        return { job_id: id, error: e instanceof Error ? e.message : "error" };
      }
    }));
    const hechas = tandas.filter(Boolean);
    if (!hechas.length) return json({ ok: true, idle: true, taken: true });
    return json({ ok: true, jobs: hechas, ...(hechas.length === 1 ? hechas[0] : {}) });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : "error" });
  }
});
