import { useEffect, useRef, useState } from "react";
import { CambioCard, MiniPantalla, PermisoCard, tiempoDe, type PasoVivo } from "@/components/funny-ia/FunnyHace";
import { enInfinitivo, escenaDe, textoPaso } from "../../../../supabase/functions/_shared/funny-hace";
import { QuienEnviaDialog } from "@/components/campaigns/VersionSenders";
import "@/components/funny-ia/funny-ia.css";

/* Sólo desarrollo: Funny haciendo cosas, con datos inventados. /_diseno/vista/funny-hace  (?n=3 deja quieta la escena 3) */
const C = { campana: "Clínicas · Madrid", posicion: 1 };
const COSAS: [string, Record<string, unknown>][] = [
  ["ver_campana", {}],
  ["crear_variante", { asunto: "Una idea para {{company_name}}", cuerpo: "Hola {{first_name}},\n\nHe visto que en {{company_name}} seguís buscando pacientes nuevos por recomendación.\n\nAyudamos a clínicas como la vuestra a llenar las horas vacías de la semana sin gastar más en anuncios.\n\n¿Te cuento cómo en 10 minutos?\n\n{{SenderFirstName}}" }],
  ["asignar_version", { repartos: [{ version: "A", personas: ["Carla"] }, { version: "B", personas: ["Carol", "Lucía"] }] }],
  ["organizar_cuentas", { poner_etiquetas: ["Clínicas"], quitar_etiquetas: ["Sin usar"], con_etiqueta: "Madrid" }],
  ["ajustar_campana", { limite_diario: 80, hora_inicio: 9, hora_fin: 14, dias: ["mon", "tue", "wed", "thu"], parar_al_responder: true }],
  ["organizar_carpetas", { carpeta: "Salud", campaign_ids: ["x"] }],
  ["crear_agente", { nombre: "Agente clínicas", objetivo: "Conseguir reunión", instrucciones: "Contesta corto y cercano. Resuelve la duda y propón dos huecos para una llamada de 15 minutos." }],
  ["crear_campana", { nombre: "Dentistas", pasos: [{ asunto: "Agenda llena", cuerpo: "Hola {{first_name}}, una idea rápida…" }, { cuerpo: "¿Lo viste, {{first_name}}?" }, { cuerpo: "Último correo, ¿lo dejamos aquí?" }] }],
  ["descargar_leads", { nombre: "Clínicas Madrid", cargos: ["Director general", "Gerente"], ubicaciones: ["Madrid, Spain"], sectores: ["clínica dental"], cantidad: 2000 }],
  ["mover_leads", { cantidad: 500 }],
  ["mover_contacto_crm", { nombre: "Ana Ejemplo", etapa: "reunion" }],
];
const PASOS: PasoVivo[] = COSAS.map(([t, a], i) => ({ id: `p${i}`, texto: textoPaso(t, a, C), escena: escenaDe(t, a, C), escribe: i > 0, ok: true }));

const GENTE = ["Carla", "Carol", "Lucía", "Marc", "Nora"];
const CUENTAS = Array.from({ length: 62 }, (_, i) => { const n = GENTE[i % 5 === 4 ? i % 5 : i % 4]; return { id: `a${i}`, email: `${n.toLowerCase().replace("í", "i")}${i}@muestra.test`, first_name: n, tags: [i % 2 ? "Madrid" : "Clínicas"] }; });

export default function FunnyHaceVista() {
  const fijo = new URLSearchParams(location.search).get("n");
  const [va, setVa] = useState(fijo ? Number(fijo) : 0);
  const [estado, setEstado] = useState<Record<string, string>>({});
  const [perm, setPerm] = useState<"pide" | "dado" | "no">("pide");
  const t = useRef<number>();
  useEffect(() => { if (fijo) return; t.current = window.setTimeout(() => setVa((v) => (v + 1) % PASOS.length), tiempoDe(PASOS[va]) + 700); return () => clearTimeout(t.current); }, [va, fijo]);
  const accion = async (id: string, a: string) => setEstado((p) => ({ ...p, [id]: a === "undo" ? "undone" : a === "cancel" ? "cancelled" : "applied" }));
  return (
    <div className="gp" style={{ height: "auto", margin: 0, overflow: "visible" }}>
      <div className="gp-col" style={{ width: "100%" }}>
        {location.search.includes("quien") && <QuienEnviaDialog open onOpenChange={() => {}} slot={1} cuentas={CUENTAS} otros={{ con: [2], sin: [3] }} onSave={async () => true}
          versiones={[{ slot: 0, label: "A", body: "a", senders: { names: ["Carla"] } }, { slot: 1, label: "B", body: "b", senders: { names: ["Carol"] } }]} />}
        <MiniPantalla pasos={PASOS} va={va} pensando={false} />
        <PermisoCard card={{ type: "permiso", estado: perm, campana_id: null, pasos: PASOS.slice(1, 4).map((p) => ({ texto: enInfinitivo(p.texto), escena: p.escena })) }} busy={false} onDecide={(d) => setPerm(d === "no" ? "no" : "dado")} />
        <CambioCard card={{ type: "cambio", change_id: "a", campaign_id: "x", summary: "Cada cuenta envía su versión en 3 mensajes de «Clínicas · Madrid»", lineas: ["Versión A: Carla · 12 cuentas", "Versión B: Carol y Lucía · 20 cuentas"] }} estado={estado.a} onAccion={accion} />
        <CambioCard card={{ type: "cambio", change_id: "b", campaign_id: "x", summary: "Versión B creada en el mensaje 1", letra: "B", posicion: 1, asunto: "Una idea para {{company_name}}", cuerpo: "Hola {{first_name}},\n\nuna idea rápida…" }} estado={estado.b} onAccion={accion} />
        <CambioCard card={{ type: "pendiente", change_id: "c", summary: "Agente «Agente clínicas» se enciende", aviso: "A partir de ahora contestará a tus leads. Confírmalo tú.", lineas: ["Responde en: «Clínicas · Madrid»"] }} estado={estado.c} onAccion={accion} />
      </div>
    </div>
  );
}
