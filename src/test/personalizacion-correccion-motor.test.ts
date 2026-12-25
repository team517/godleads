import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import * as ai from "../../supabase/functions/_shared/personalize-ai";
import * as review from "../../supabase/functions/_shared/personalize-review";

/* El motor de Personalización entero (process-personalization) contra una base de mentira y una IA
   de mentira: sin saldo no se pierde ningún lead, la corrección rehace los fallidos y revisa el resto. */

const RUTA = resolve(__dirname, "../../supabase/functions/process-personalization/index.ts");
type Fila = Record<string, any>;
let jobs: Fila[] = [], rows: Fila[] = [];
let handler: (r: Request) => Promise<Response>;
let ia: (sistema: string, usuario: string) => { status?: number; texto: string };
let llamadas = 0, enVuelo = 0, maxEnVuelo = 0;

function consulta(tabla: Fila[]) {
  const f: ((r: Fila) => boolean)[] = []; let op = "select", valor: Fila = {}, cuenta = false, lim = Infinity; const orden: string[] = [];
  const q: any = {
    select(_c: string, o?: any) { if (o?.count) cuenta = true; return q; },
    update(v: Fila) { op = "update"; valor = v; return q; },
    eq(k: string, v: any) { f.push((r) => (r[k] ?? null) === v); return q; },
    neq(k: string, v: any) { f.push((r) => r[k] !== v); return q; },
    is(k: string, v: any) { f.push((r) => (r[k] ?? null) === v); return q; },
    in(k: string, v: any[]) { f.push((r) => v.includes(r[k])); return q; },
    gt(k: string, v: any) { f.push((r) => r[k] > v); return q; },
    gte(k: string, v: any) { f.push((r) => r[k] != null && r[k] >= v); return q; },
    not(k: string) { f.push((r) => r[k] != null); return q; },
    or() { f.push((r) => ["pending", "sin_monedas"].includes(r.status)); return q; },
    order(k: string) { orden.push(k); return q; },
    limit(n: number) { lim = n; return q; },
    maybeSingle() { return q.then((r: any) => ({ ...r, data: r.data[0] ?? null })); },
    then(a: any, b: any) {
      const hit = tabla.filter((r) => f.every((x) => x(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, valor));
      const out = [...hit].sort((x, y) => { for (const k of orden) if ((x[k] ?? 0) !== (y[k] ?? 0)) return (x[k] ?? 0) < (y[k] ?? 0) ? -1 : 1; return 0; }).slice(0, lim);
      return Promise.resolve({ data: structuredClone(out), error: null, count: cuenta ? hit.length : null }).then(a, b);
    },
  };
  return q;
}
const db = { from: (t: string) => consulta(t === "personalization_csv_jobs" ? jobs : rows), auth: { admin: { getUserById: async () => ({ data: { user: { email: "a@b.c" } } }) } } };

beforeAll(() => {
  const js = ts.transpileModule(readFileSync(RUTA, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mod: Record<string, any> = {
    "http/server.ts": { serve: (h: any) => { handler = h; } }, "supabase-js": { createClient: () => db },
    "cron-auth.ts": { cronOrServiceAuthorised: () => true }, "personalize-ai.ts": ai, "personalize-review.ts": review,
    "ai-key.ts": { resolveAiKeyForUser: async () => ({ source: "platform" }) },
    "coins.ts": { cobrarMonedas: async () => ({ ok: true }), devolverMonedas: async () => {}, costePersonalizar: () => 0, devolucionPersonalizar: () => 0 },
  };
  const pedir = (id: string) => { const k = Object.keys(mod).find((x) => id.includes(x)); if (!k) throw new Error(id); return mod[k]; };
  new Function("require", "exports", "module", "Deno", js)(pedir, {}, { exports: {} }, { env: { get: (k: string) => (k === "ANTHROPIC_API_KEY" ? undefined : "x") } });
});

beforeEach(() => {
  llamadas = enVuelo = maxEnVuelo = 0;
  vi.stubGlobal("setTimeout", ((fn: any, ms: number) => (ms >= 30_000 ? 0 : (queueMicrotask(fn), 0))) as any);
  vi.stubGlobal("fetch", async (_u: string, init: any) => {
    llamadas++; enVuelo++; maxEnVuelo = Math.max(maxEnVuelo, enVuelo);
    const m = JSON.parse(init.body).messages, r = ia(m[0].content, m[1].content);
    await Promise.resolve(); enVuelo--;
    return new Response(r.status ? r.texto : JSON.stringify({ choices: [{ message: { content: r.texto } }] }), { status: r.status || 200 });
  });
  jobs = [{ id: "j", user_id: "u", prompt: "Escribe a {nombre}", provider: "deepseek", storage: "rows", status: "pending", total: 0, done: 0, ok: 0, failed: 0, coins_charged: 0, coins_settled: true, rev_todos: false, updated_at: "1" }];
  rows = [];
});
const pasada = async () => (await handler(new Request("http://x", { method: "POST", body: "{}" }))).json();
const lead = (idx: number, extra: Fila = {}) => rows.push({ job_id: "j", idx, data: { nombre: `Ana${idx}` }, message: null, error: null, done: false, attempts: 0, revisar: false, ...extra });
const esCorrector = (s: string) => s === review.REVIEW_SYSTEM;
const corrige = (o: Fila) => Object.assign(jobs[0], { rev_desde: "2000", ...o });

describe("motor de personalización", () => {
  it("sin saldo en la IA no se gasta ningún intento: la lista espera y sigue sola al recargar", async () => {
    for (let i = 0; i < 20; i++) lead(i);
    ia = () => ({ status: 402, texto: '{"error":{"message":"Insufficient Balance"}}' });
    for (let i = 0; i < 6; i++) await pasada();
    expect(jobs[0]).toMatchObject({ status: "pending", aviso: "ia_sin_saldo", failed: 0 });
    expect(rows.every((r) => !r.done && r.attempts === 0 && !r.error)).toBe(true);
    expect(llamadas).toBeLessThanOrEqual(10); // 5 la primera vez y 1 de prueba en cada pasada
    ia = (_s, u) => ({ texto: `Texto para ${u.match(/Ana\d+/)![0]}` });
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", ok: 20, failed: 0, aviso: null });
    expect(rows[7].message).toBe("Texto para Ana7");
  });

  it("saturada: baja el ritmo y vuelve a por los mismos leads, sin errores ni repetidos", async () => {
    for (let i = 0; i < 12; i++) lead(i);
    let n = 0;
    ia = (_s, u) => (n++ < 4 ? { status: 429, texto: "Too many requests" } : { texto: `Hola ${u.match(/Ana\d+/)![0]}` });
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", ok: 12, failed: 0 });
    expect(rows.every((r) => r.message === `Hola ${r.data.nombre}` && r.attempts === 1)).toBe(true);
  });

  it("un fallo de verdad sigue contando y a la cuarta queda en error", async () => {
    lead(0);
    ia = () => ({ status: 400, texto: "bad request" });
    for (let i = 0; i < 4; i++) await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", failed: 1 });
    expect(rows[0].error).toContain("400");
  });

  it("corrección de la lista entera: rehace los fallidos, arregla los malos y no toca los buenos", async () => {
    corrige({ rev_todos: true, rev_total: 4 });
    lead(0, { revision: "rehacer" });
    lead(1, { done: true, message: "Hola Ana1, todo correcto por aquí." });
    lead(2, { done: true, message: "Hola Pedro, esto es de otro lead." });
    lead(3, { done: true, message: "Hola Ana3, somos [empresa] y queremos hablar." });
    ia = (s, u) => {
      if (!esCorrector(s)) return { texto: `Escrito para ${u.match(/Ana\d+/)![0]}` };
      const texto = u.split("<TEXTO>")[1];
      if (texto.includes("Pedro")) return { texto: JSON.stringify({ ok: false, motivo: "el nombre no era el suyo", texto: "Hola Ana2, esto es de otro lead." }) };
      return { texto: '{"ok": true}' }; // al del hueco también le dice que está bien: el comprobador no se fía
    };
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", ok: 4, failed: 0, rev_hechos: 4, rev_rehechos: 1, rev_corregidos: 2, rev_fallos: 0, rev_todos: false });
    expect(rows.map((r) => r.revision)).toEqual(["rehecho", "ok", "corregido", "corregido"]);
    expect(rows[1].message).toBe("Hola Ana1, todo correcto por aquí.");
    expect(rows[2]).toMatchObject({ message: "Hola Ana2, esto es de otro lead.", antes: "Hola Pedro, esto es de otro lead.", revision_nota: "el nombre no era el suyo" });
    expect(rows[3].message).toBe("Escrito para Ana3");
    llamadas = 0; jobs[0].status = "pending"; await pasada();
    expect(llamadas).toBe(0); // no se repite sola
  });

  it("sólo los elegidos: los demás ni se miran", async () => {
    corrige({ rev_total: 1 });
    for (let i = 0; i < 5; i++) lead(i, { done: true, message: `Hola Ana${i}, qué tal va todo.`, revisar: i === 3 });
    ia = () => ({ texto: '{"ok":true}' });
    await pasada();
    expect(llamadas).toBe(1);
    expect(rows.filter((r) => r.revisado_at).map((r) => r.idx)).toEqual([3]);
    expect(jobs[0]).toMatchObject({ status: "completed", rev_hechos: 1 });
  });

  it("si la IA se queda sin saldo a mitad de la revisión, los textos siguen y continúa luego", async () => {
    corrige({ rev_todos: true, rev_total: 10 });
    for (let i = 0; i < 10; i++) lead(i, { done: true, message: `Hola Ana${i}, qué tal va todo.` });
    let n = 0;
    ia = () => (n++ < 5 ? { texto: '{"ok":true}' } : { status: 402, texto: "Insufficient Balance" });
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "pending", aviso: "ia_sin_saldo", rev_hechos: 5, ok: 10 });
    expect(rows.every((r) => r.done && r.message)).toBe(true);
    ia = () => ({ texto: '{"ok":true}' });
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", rev_hechos: 10, aviso: null });
  });

  it("lista entera que aún se está generando: los nuevos también se revisan y el contador cuadra", async () => {
    corrige({ rev_todos: true, rev_total: 150 });
    for (let i = 0; i < 150; i++) lead(i, i < 20 ? { done: true, message: `Hola Ana${i}, qué tal va todo.` } : {});
    ia = (s, u) => ({ texto: esCorrector(s) ? '{"ok":true}' : `Hola ${u.match(/Ana\d+/)![0]}, qué tal` });
    await pasada();
    expect(jobs[0]).toMatchObject({ status: "pending", rev_hechos: 0, done: 140 });
    for (let i = 0; i < 3; i++) await pasada();
    expect(jobs[0]).toMatchObject({ status: "completed", ok: 150, rev_hechos: 150 });
  });

  it("si el corrector contesta mal, el texto que había no se pierde", async () => {
    corrige({ rev_todos: true, rev_total: 1 });
    lead(0, { done: true, message: "Hola Ana0, qué tal va todo." });
    ia = () => ({ texto: "no es json" });
    await pasada();
    expect(rows[0]).toMatchObject({ message: "Hola Ana0, qué tal va todo.", revision: "fallo", done: true });
    expect(jobs[0]).toMatchObject({ status: "completed", rev_fallos: 1 });
  });

  it("Parar a mitad de la corrección la para", async () => {
    corrige({ rev_todos: true, rev_total: 30 });
    for (let i = 0; i < 30; i++) lead(i, { done: true, message: `Hola Ana${i}, qué tal va todo.` });
    let n = 0;
    ia = () => { if (++n === 8) jobs[0].status = "cancelled"; return { texto: '{"ok":true}' }; };
    await pasada();
    expect(jobs[0].status).toBe("cancelled");
    expect(llamadas).toBeLessThanOrEqual(10);
  });
});

describe("comprobador y lectura del corrector", () => {
  it("ve huecos, markdown, datos rotos y párrafos repetidos; no molesta con textos buenos", () => {
    for (const t of ["Hola {first_name}, qué tal", "Hola {{nombre}}", "Hi [First Name],", "Esto es **importante** hoy", "Hola undefined, qué tal", "Como IA no puedo hacerlo", ""]) expect(review.defectosDe(t), t).not.toHaveLength(0);
    const p = "Este párrafo tiene más de sesenta letras para que cuente como repetido.";
    expect(review.defectosDe(`${p}\n\n${p}`)).toHaveLength(1);
    for (const t of ["Hallo Frau Müller, null Risiko für Sie.", "<p style=\"color:red\">Hola Ana</p>", "Precio (IVA incl.) [1] y listo", "Hi Robert, I'm Erik.\n\nBest regards\nErik\nOnePulso"]) expect(review.defectosDe(t), t).toEqual([]);
  });
  it("entiende el JSON aunque venga con adornos y rechaza lo demás", () => {
    expect(review.leerVeredicto('```json\n{"ok":true}\n```')).toEqual({ ok: true });
    expect(review.leerVeredicto('{"ok":false,"motivo":"x","texto":"a\\n\\nb"}')).toEqual({ ok: false, motivo: "x", texto: "a\n\nb" });
    for (const t of ["", "vale", '{"ok":false}', '{"ok":false,"texto":" "}']) expect(review.leerVeredicto(t)).toBeNull();
  });
  it("no acepta una corrección que se come medio correo", () => {
    expect(review.aceptable("corto", "x".repeat(400))).toBe(false);
    expect(review.aceptable("y".repeat(390), "x".repeat(400))).toBe(true);
  });
  it("el corrector recibe enteros los datos que usa el prompt y no los de relleno", () => {
    const d = review.datosParaRevisar("Hola {nombre} de {Mi Empresa}", { id: "9", mi_empresa: "Acme", nombre: "Ana", ciudad: "Vigo", vacio: "" });
    expect(d).toBe("- mi_empresa: Acme\n- nombre: Ana\n- ciudad: Vigo");
  });
});
