// Lo que pasa cuando llega una descarga de leads pedida desde Funny IA (28-12-2026). Lo llama lead-processing en cada
// vuelta del cron. Aparte para poder probarlo contra la base simulada.
// deno-lint-ignore no-explicit-any
type Any = any;

/** Pedidos que ya han acabado y traen destino (los que hace Funny IA): sus leads entran en la campaña y se avisa en el chat. */
export async function cerrarPedidos(admin: Any): Promise<number> {
  const { data, error: fallo } = await admin.from("lead_processing_jobs").select("id, user_id, status, file_name, campaign_id, chat_id, campaign_added, result_list_id, enriched, error")
    .in("status", ["completed", "failed"]).is("cerrado_at", null).or("campaign_id.not.is.null,chat_id.not.is.null").order("created_at").limit(10);
  if (fallo) { console.error("cerrar pedidos:", fallo.message); return 0; }
  let hechos = 0;
  const limite = Date.now() + 40_000;
  for (const j of (data || []) as Any[]) {
    if (!j.campaign_id && !j.chat_id) continue;   // los pedidos hechos a mano en Procesar siguen como siempre
    try {
      let dentro = Number(j.campaign_added) || 0, nombre = "";
      if (j.status === "completed" && j.campaign_id && j.result_list_id) {
        const { data: c } = await admin.from("campaigns").select("name").eq("id", j.campaign_id).maybeSingle();
        nombre = (c as Any)?.name || "";
        for (;;) {
          if (Date.now() > limite) return hechos;      // sigue en la próxima vuelta: no repite a nadie
          const { data: r, error } = await admin.rpc("list_to_campaign_srv", { p_user: j.user_id, p_list: j.result_list_id, p_campaign: j.campaign_id, p_max: 2000 });
          if (error) throw new Error(error.message);
          const n = Number((r as Any)?.added) || 0;
          if (!n) break;
          dentro += n;
          await admin.from("lead_processing_jobs").update({ campaign_added: dentro }).eq("id", j.id);
        }
      }
      // Sólo avisa quien lo cierra (dos vueltas a la vez no mandan dos mensajes).
      const { data: mio } = await admin.from("lead_processing_jobs").update({ cerrado_at: new Date().toISOString() }).eq("id", j.id).is("cerrado_at", null).select("id");
      if (!(mio as Any[] | null)?.length) continue;
      hechos++;
      if (j.chat_id) {
        const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
        const texto = j.status === "failed" ? `La descarga «${j.file_name}» no ha dado leads: ${j.error || "no se ha podido procesar"} Prueba con más cargos, más zonas o menos filtros y la repito.`
          : nombre ? `Ya están: ${num(dentro)} leads nuevos dentro de «${nombre}». También los tienes en Listas como «${j.file_name}».`
          : `Ya están: ${num(Number(j.enriched) || 0)} leads en tu lista «${j.file_name}». Dime en qué campaña los meto.`;
        await admin.from("ai_messages").insert({ chat_id: j.chat_id, user_id: j.user_id, role: "assistant", content: texto });
        await admin.from("ai_chats").update({ updated_at: new Date().toISOString() }).eq("id", j.chat_id);
      }
    } catch (e) { console.error("cerrar pedido:", j.id, (e as Error).message); }
  }
  return hechos;
}
