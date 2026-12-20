// «Comprar cuentas» (calcado del diseño CuentasComprar + packs y precio). El precio que se ve es el de
// mailbox-shop-core, el mismo con el que el servidor abre el pago de Stripe.
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  SHOP, domainsNeeded, eur, fillDomains, isValidUsername, mailboxesFor, namesForDomain, packOf, providerForDomain, quote, shop,
  stepsDone, ORDER_STEP_LABELS, type PackId, type Provider, type TeamMember,
} from "@/lib/cuentas-correo";
import { D, FUNNY_ICON, GoogleIcon, Ico, MsIcon } from "./icons";

export type Boot = {
  settings: { sales_enabled: boolean; microsoft_enabled: boolean; prewarmed_enabled: boolean; max_mailboxes_per_order: number };
  keyword: string; reference: string | null; team: TeamMember[];
  owned: { name: string; provider: "google" | "microsoft"; freeSlots: number; usedNames?: string[] }[];
  isAdmin: boolean;
  recommendation: { mailboxes: number; campaign: string | null; target: number } | null;
};

export type OrderFull = {
  id: string; status: string; provider: string; pack: string; prewarmed: boolean; mailbox_count: number; monthly_cents: number;
  one_time_cents: number; checkout_url: string | null; created_at: string; add_to_campaigns: boolean;
  domains: { name: string; dns?: { spf: boolean; dkim: boolean; dmarc: boolean; mx: boolean } | null }[];
};

type Result = { name: string; available: boolean };
type PreDomain = { domainId: string; name: string; mailboxes: { username: string; firstName: string; lastName: string }[] };

const provName = (p: string) => (p === "mix" ? "Google + Microsoft" : p === "microsoft" ? "Microsoft 365" : "Google Workspace");

export default function ComprarCuentas({ boot, order, onGoAcc, onNewOrder, onCancelled }: {
  boot: Boot | null; order: OrderFull | null; onGoAcc: () => void; onNewOrder: () => void; onCancelled: () => void;
}) {
  const s = boot?.settings;
  const [prov, setProv] = useState<Provider>("google");
  const [pack, setPack] = useState<PackId>("single");
  const [qty, setQty] = useState(9);
  const [per, setPer] = useState(SHOP.perDomainDefault);
  const [pre, setPre] = useState(false);
  const [auto, setAuto] = useState(true);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Result[] | null>(null);
  const [preResults, setPreResults] = useState<PreDomain[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [paying, setPaying] = useState(false);
  const firstLoad = useRef(true);

  const owned = useMemo(() => (boot?.owned || []).filter((o) => prov === "mix" || o.provider === prov), [boot, prov]);
  const n = pre ? (pack === "single" ? sel.reduce((t, d) => t + (preResults?.find((p) => p.name === d)?.mailboxes.length || 0), 0) : mailboxesFor(pack, 0)) : mailboxesFor(pack, qty);

  // Cuántos buzones caben en cada dominio elegido (uno suyo, solo sus huecos libres).
  const capOf = (d: string) => {
    const o = owned.find((x) => x.name === d);
    if (pre) return preResults?.find((p) => p.name === d)?.mailboxes.length || 0;
    return o ? Math.min(SHOP.perDomainMax, o.freeSlots) : SHOP.perDomainMax;
  };
  const caps = sel.map(capOf);
  // Al cambiar «Por dominio», quita solos los dominios nuevos que se quedarían sin buzones (nunca los suyos).
  const changePer = (v: number) => {
    setPer(v);
    if (pre) return;
    const cur = [...sel];
    for (let i = cur.length - 1; i >= 0; i--) {
      if (fillDomains(n, v, cur.map((x) => ({ name: x, cap: capOf(x) }))).spare === 0) break;
      if (!owned.find((o) => o.name === cur[i])) cur.splice(i, 1);
    }
    if (cur.length !== sel.length) setSel(cur);
  };
  const fill = pre ? { counts: caps, missing: Math.max(0, n - caps.reduce((a, b) => a + b, 0)), spare: 0 } : fillDomains(n, per, sel.map((name, i) => ({ name, cap: caps[i] })));
  const needed = pre ? null : domainsNeeded(n, per);

  // Los buzones (nombres generados con su equipo, editables).
  const boxes = useMemo(() => {
    let newIdx = 0;
    return sel.flatMap((d, di) => {
      const o = owned.find((x) => x.name === d);
      const p = o ? o.provider : pre ? "google" : providerForDomain(prov, newIdx++);
      if (pre) {
        const pd = preResults?.find((x) => x.name === d);
        return (pd?.mailboxes || []).map((m) => ({ key: `${d}#${m.username}`, domain: d, username: m.username, first: m.firstName, last: m.lastName, p, editable: false }));
      }
      const c = fill.counts[di] || 0;
      return namesForDomain(boot?.team || [], c, o?.usedNames || []).map((m, i) => {
        const key = `${d}#${i}`;
        return { key, domain: d, username: edits[key] ?? m.username, first: m.firstName, last: m.lastName, p, editable: true };
      });
    });
  }, [sel, owned, pre, preResults, prov, fill.counts, boot, edits]);

  const badNames = boxes.filter((b, i) => !isValidUsername(b.username) || boxes.findIndex((x) => x.domain === b.domain && x.username === b.username) !== i);

  const qt = useMemo(() => quote({
    provider: prov, pack, quantity: n, prewarmed: pre,
    domains: sel.map((name, i) => {
      const o = owned.find((x) => x.name === name);
      return { name, owned: !!o, freeSlots: o?.freeSlots, count: fill.counts[i] || 0, prewarmedCount: pre ? caps[i] : undefined };
    }),
  }), [prov, pack, n, pre, sel, owned, fill.counts, caps]);

  const search = async (text: string, autoPick: boolean) => {
    setSearching(true);
    try {
      if (pre) {
        const r = await shop<{ ok: boolean; domains?: PreDomain[]; error?: string }>("search_prewarmed", { q: text });
        if (!r.ok) { toast.error(r.error || "No se pudieron cargar"); return; }
        setPreResults(r.domains || []);
        if (autoPick) {
          const target = pack === "single" ? Math.min(SHOP.singleMax, 9) : mailboxesFor(pack, 0);
          const pick: string[] = []; let sum = 0;
          for (const d of r.domains || []) { if (sum + d.mailboxes.length > target) continue; pick.push(d.name); sum += d.mailboxes.length; if (sum >= target) break; }
          setSel(pick);
        }
        return;
      }
      const r = await shop<{ ok: boolean; domains?: Result[]; error?: string; keyword?: string }>("search_domains", { q: text });
      if (!r.ok) { toast.error(r.error || "No se pudo buscar"); return; }
      setResults(r.domains || []);
      if (autoPick) {
        // Primero sus dominios con huecos (no pagan dominio), luego los libres, hasta que quepan todos.
        const cur = [...sel];
        const pool = [...owned.map((o) => o.name), ...(r.domains || []).filter((d) => d.available && !owned.find((o) => o.name === d.name)).map((d) => d.name)];
        for (const name of pool) {
          if (fillDomains(n, per, cur.map((x) => ({ name: x, cap: capOf(x) }))).missing === 0) break;
          if (!cur.includes(name)) cur.push(name);
        }
        setSel(cur);
        if (fillDomains(n, per, cur.map((x) => ({ name: x, cap: capOf(x) }))).missing > 0) toast.message("No hay más dominios libres con ese nombre: prueba con otra palabra");
      }
    } catch {
      toast.error("No se pudo buscar ahora mismo");
    } finally {
      setSearching(false);
    }
  };

  // Al entrar: dominios parecidos al suyo, y Funny elige los que hacen falta (como el diseño).
  useEffect(() => {
    if (!boot || order || !firstLoad.current) return;
    firstLoad.current = false;
    if (boot.keyword) { setQ(boot.keyword); void search(boot.keyword, true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boot, order]);

  const pickDomain = (name: string) => {
    if (sel.includes(name)) { setSel(sel.filter((x) => x !== name)); return; }
    if (pre) {
      const add = preResults?.find((p) => p.name === name)?.mailboxes.length || 0;
      if (pack !== "single" && n > 0 && caps.reduce((a, b) => a + b, 0) + add > n) { toast.message(`Con ese dominio pasarías de los ${n} buzones del pack`); return; }
      if (pack === "single" && n + add > SHOP.singleMax) { toast.message(`Sueltas: como mucho ${SHOP.singleMax} buzones. Para más, elige un pack.`); return; }
      setSel([...sel, name]); return;
    }
    if (fill.missing === 0) { toast.message("Ya tienes los dominios que hacen falta. Baja «Por dominio» o sube la cantidad para añadir más."); return; }
    setSel([...sel, name]);
  };

  const changePre = (v: boolean) => {
    setPre(v); setSel([]); setEdits({}); setResults(null); setPreResults(null);
    if (v) { setProv("google"); void (async () => { setSearching(true); try { const r = await shop<{ ok: boolean; domains?: PreDomain[] }>("search_prewarmed", { q: "" }); setPreResults(r.domains || []); } finally { setSearching(false); } })(); }
    else if (boot?.keyword) void search(boot.keyword, false);
  };

  const pay = async () => {
    if (!qt.ok || badNames.length || paying) return;
    setPaying(true);
    try {
      const r = await shop<{ ok: boolean; url?: string; error?: string }>("checkout", {
        provider: prov, pack, quantity: n, prewarmed: pre, add_to_campaigns: auto,
        domains: sel.map((name, i) => ({ name, count: fill.counts[i] || 0 })),
        mailboxes: boxes.map((b) => ({ domain: b.domain, username: b.username, first_name: b.first, last_name: b.last })),
      });
      if (!r.ok || !r.url) { toast.error(r.error || "No se pudo abrir el pago"); setPaying(false); return; }
      window.location.href = r.url;
    } catch {
      toast.error("No se pudo abrir el pago"); setPaying(false);
    }
  };

  const cancelOrder = async () => {
    if (!order) return;
    const r = await shop<{ ok: boolean; error?: string }>("cancel_order", { id: order.id }).catch(() => ({ ok: false, error: "No se pudo cancelar" }));
    if (!r.ok) { toast.error(r.error || "No se pudo cancelar"); return; }
    toast.success("Pedido cancelado");
    onCancelled();
  };

  const eta = pre ? "24–72 horas" : "2–3 semanas";
  const sumG = prov !== "microsoft", sumM = prov !== "google";
  const provs: { k: Provider; t: string; s: string; g: boolean; m: boolean; off: boolean }[] = [
    { k: "google", t: "Google Workspace", s: "Ideal si tus leads usan Gmail. Buzones con tu nombre y tu dominio.", g: true, m: false, off: false },
    { k: "microsoft", t: "Microsoft 365", s: "Ideal si tus leads usan Outlook. Más entregabilidad en empresas grandes.", g: false, m: true, off: !s?.microsoft_enabled || pre },
    { k: "mix", t: "Mitad y mitad", s: "Funny reparte cada envío al buzón que mejor llega a cada lead.", g: true, m: true, off: !s?.microsoft_enabled || pre },
  ];
  const domainList: { name: string; sub: string; tag: string; bg: string; fg: string; ok: boolean }[] = pre
    ? (preResults || []).map((d) => ({ name: d.name, sub: `${d.mailboxes.length} buzones ya calentados`, tag: "Pre-calentado", bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)", ok: true }))
    : [
      ...owned.map((o) => ({ name: o.name, sub: `Ya es tuyo · le caben ${o.freeSlots} más`, tag: "Tuyo", bg: "var(--dk-b-eef0ff)", fg: "var(--dk-f-1d33fd)", ok: true })),
      ...(results || []).filter((r) => !owned.find((o) => o.name === r.name)).map((r) => ({
        name: r.name, sub: r.available ? (boot?.reference ? `Parecido a ${boot.reference}` : "Libre para comprar") : "Ya tiene dueño",
        tag: r.available ? "Disponible" : "Ocupado", bg: r.available ? "var(--dk-b-e7f6ee)" : "var(--dk-b-f4f4f7)", fg: r.available ? "var(--dk-f-0c7a4b)" : "var(--dk-f-8a8a96)", ok: r.available,
      })),
    ];
  // Los elegidos siempre a la vista, aunque la búsqueda nueva no los traiga.
  for (const d of sel) if (!domainList.find((x) => x.name === d)) domainList.unshift({ name: d, sub: "Elegido", tag: pre ? "Pre-calentado" : "Disponible", bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)", ok: true });

  if (!boot) return <div className="mc-body"><div className="mc-card mc-shim" style={{ height: 320 }} /></div>;

  return (
    <div style={{ padding: "18px 28px 30px", display: "flex", gap: 18, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 640px", minWidth: 0, display: "flex", flexDirection: "column", gap: 16 }}>
        {!s?.sales_enabled && <div className="mc-note warn">La compra de buzones está parada un momento. Si necesitas cuentas ya, escríbenos por el chat.</div>}

        <div className="mc-card" style={{ padding: "20px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><span className="mc-step">1</span><div><b style={{ fontSize: 17 }}>Elige el proveedor</b><div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Envía desde el mismo tipo de buzón que usa tu cliente: llega mejor a la bandeja.</div></div></div>
          <div className="mc-grid3">
            {provs.map((p) => (
              <button key={p.k} type="button" disabled={p.off} className={prov === p.k ? "mc-prov on" : "mc-prov"} onClick={() => { setProv(p.k); setSel((cur) => cur.filter((d) => !(boot.owned.find((o) => o.name === d && p.k !== "mix" && o.provider !== p.k)))); }}>
                <span className="rd"><Ico d={D.check} s={12} w={3} /></span>
                <span style={{ display: "flex", alignItems: "center", gap: 8, height: 40 }}>
                  {p.g && <span className="mc-logo" style={{ width: 40, height: 40 }}><GoogleIcon s={22} /></span>}
                  {p.m && <span className="mc-logo" style={{ width: 40, height: 40 }}><MsIcon s={19} /></span>}
                </span>
                <b style={{ fontSize: 16 }}>{p.t}</b>
                <span style={{ fontSize: 13.5, color: "var(--dk-f-52525b)", lineHeight: 1.45 }}>{p.s}</span>
                {p.off && !pre ? <span className="mc-chip" style={{ background: "var(--dk-b-f4f4f7)", color: "var(--dk-f-71717a)", alignSelf: "flex-start" }}>Muy pronto</span>
                  : p.k === "mix" && !p.off ? <span className="mc-chip" style={{ background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", alignSelf: "flex-start" }}><img src={FUNNY_ICON} alt="" style={{ width: 16, height: 16, borderRadius: 5 }} />Funny lo recomienda</span> : null}
              </button>
            ))}
          </div>
        </div>

        <div className="mc-card" style={{ padding: "20px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><span className="mc-step">2</span><div><b style={{ fontSize: 17 }}>¿Cuántas cuentas?</b><div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Sueltas hasta {SHOP.singleMax}, o un pack con mejor precio. Pago mensual, cancelas cuando quieras.</div></div></div>
          <div className="mc-grid4">
            <div role="button" tabIndex={0} className={pack === "single" ? "mc-prov on" : "mc-prov"} onClick={() => { setPack("single"); setSel((c) => c); }} onKeyDown={(e) => { if (e.key === "Enter") setPack("single"); }}>
              <span className="rd"><Ico d={D.check} s={12} w={3} /></span>
              <b style={{ fontSize: 16 }}>Sueltas</b>
              <span className="mc-price">{eur(pre ? SHOP.prewarmedMailboxCents : SHOP.singleMailboxCents)} <small>/buzón al mes</small></span>
              {!pre ? (
                <div className="mc-num" onClick={(e) => e.stopPropagation()} style={{ alignSelf: "flex-start" }}>
                  <button type="button" aria-label="Menos buzones" disabled={qty <= 1} onClick={() => { setPack("single"); setQty(Math.max(1, qty - 1)); }}><Ico d={D.minus} s={16} w={2.4} /></button>
                  <b>{qty}</b>
                  <button type="button" aria-label="Más buzones" disabled={qty >= SHOP.singleMax} onClick={() => { setPack("single"); setQty(Math.min(SHOP.singleMax, qty + 1)); }}><Ico d={D.plus} s={16} w={2.4} /></button>
                </div>
              ) : <span style={{ fontSize: 13, color: "var(--dk-f-52525b)" }}>Según los dominios que elijas</span>}
              <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{pre ? "Dominio incluido" : `+ ${eur(SHOP.domainCents)}/mes por dominio`}</span>
            </div>
            {SHOP.packs.map((p) => {
              const cents = pre ? p.mailboxes * SHOP.prewarmedPackMailboxCents : p.cents;
              return (
                <button key={p.id} type="button" className={pack === p.id ? "mc-prov on" : "mc-prov"} onClick={() => { setPack(p.id); if (pre) setSel([]); }}>
                  <span className="rd"><Ico d={D.check} s={12} w={3} /></span>
                  <b style={{ fontSize: 16 }}>{p.name}</b>
                  <span className="mc-price">{eur(cents)} <small>/mes</small></span>
                  <span style={{ fontSize: 13, color: "var(--dk-f-52525b)" }}>{p.mailboxes} buzones · {eur(Math.round(cents / p.mailboxes))}/buzón</span>
                  <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{pre ? "Dominios incluidos" : `${Math.ceil(p.mailboxes / SHOP.perDomainDefault)} dominios incluidos`}</span>
                  {p.id === "pack30" && <span className="mc-chip" style={{ background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", alignSelf: "flex-start" }}>El más elegido</span>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mc-card" style={{ padding: "20px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}><span className="mc-step">3</span><div>
            <b style={{ fontSize: 17 }}>Dominios</b>
            <div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{pre ? "Dominios de Zapmail que llevan semanas calentándose: el nombre ya viene puesto." : `Dominios parecidos al tuyo: si algo falla, ${boot.reference || "tu dominio principal"} queda protegido.`}</div>
          </div></div>
          <form onSubmit={(e) => { e.preventDefault(); void search(q, false); }} style={{ display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 14, padding: "4px 4px 4px 14px", marginTop: 16 }}>
            <Ico d={D.globe} s={17} w={1.9} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={pre ? "Filtra por palabra (opcional)…" : "Busca un dominio o el nombre de tu marca…"} aria-label="Buscar dominio" style={{ flex: 1, border: 0, outline: "none", font: "inherit", fontSize: 15, padding: "9px 0", minWidth: 0 }} />
            <button type="submit" className="fa-b" disabled={searching}>{searching ? <span className="mc-spin" /> : <Ico d={D.search} s={14} w={1.9} />}Buscar</button>
            {!pre && <button type="button" className="fa-b" disabled={searching} onClick={() => void search(q || boot.keyword, true)}><Ico d={D.sparkle} s={14} w={1.9} />Que Funny sugiera</button>}
          </form>
          {!pre && (
            <div className={`mc-note ${fill.missing ? "warn" : fill.spare ? "err" : "info"}`} style={{ marginTop: 12 }}>
              <span style={{ flex: 1 }}>
                {fill.missing
                  ? sel.length < needed!
                    ? <>Para <b>{n} buzones</b> con {per} por dominio necesitas <b>{needed} dominios</b>: te {needed! - sel.length === 1 ? "falta 1" : `faltan ${needed! - sel.length}`}. Máximo {SHOP.perDomainMax} buzones por dominio (Funny recomienda {SHOP.perDomainDefault}).</>
                    : <>Con estos dominios caben {n - fill.missing} de {n} buzones (los tuyos solo admiten sus huecos libres): añade otro dominio o sube «Por dominio».</>
                  : fill.spare
                    ? <>Te {fill.spare === 1 ? "sobra 1 dominio" : `sobran ${fill.spare} dominios`}: quítalo{fill.spare === 1 ? "" : "s"} o sube la cantidad.</>
                    : <>Perfecto: {sel.length} {sel.length === 1 ? "dominio" : "dominios"} para {n} buzones.</>}
              </span>
            </div>
          )}
          <div className="mc-grid2">
            {searching && !domainList.length && Array.from({ length: 6 }).map((_, i) => <div key={i} className="mc-shim" style={{ height: 52, borderRadius: 14 }} />)}
            {domainList.map((d) => {
              const on = sel.includes(d.name);
              return (
                <button key={d.name} type="button" disabled={!d.ok && !on} className={on ? "mc-dom on" : "mc-dom"} onClick={() => pickDomain(d.name)}>
                  <span className="mc-cb"><Ico d={D.check} s={12} w={3} /></span>
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.name}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-8a8a96)" }}>{d.sub}</span></span>
                  <span className="mc-chip" style={{ background: d.bg, color: d.fg }}>{d.tag}</span>
                </button>
              );
            })}
            {!searching && !domainList.length && <div style={{ gridColumn: "1 / -1", fontSize: 14, color: "var(--dk-f-71717a)", padding: "6px 2px" }}>{pre ? "No hay pre-calentados con ese filtro ahora mismo." : "Escribe el nombre de tu marca y pulsa «Buscar»."}</div>}
          </div>
        </div>

        <div className="mc-card" style={{ padding: "20px 22px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <span className="mc-step">4</span>
            <div style={{ flex: 1, minWidth: 200 }}><b style={{ fontSize: 17 }}>Buzones</b><div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{pre ? "Vienen con su nombre: ya llevan semanas enviando y recibiendo." : "Funny crea los nombres con tu equipo. Puedes cambiarlos."}</div></div>
            {!pre && <>
              <span style={{ fontSize: 14, color: "var(--dk-f-52525b)", fontWeight: 600 }}>Por dominio</span>
              <div className="mc-num">
                <button type="button" onClick={() => changePer(Math.max(1, per - 1))} disabled={per <= 1} aria-label="Menos por dominio"><Ico d={D.minus} s={16} w={2.4} /></button>
                <b>{per}</b>
                <button type="button" onClick={() => changePer(Math.min(SHOP.perDomainMax, per + 1))} disabled={per >= SHOP.perDomainMax} aria-label="Más por dominio"><Ico d={D.plus} s={16} w={2.4} /></button>
              </div>
            </>}
          </div>
          <div className="mc-grid3" style={{ gap: 8 }}>
            {(showAll ? boxes : boxes.slice(0, 9)).map((b) => {
              const bad = badNames.includes(b);
              return (
                <label key={b.key} className={bad ? "mc-box bad" : "mc-box"} title={`${b.first} ${b.last}`}>
                  {b.p === "google" ? <GoogleIcon s={15} /> : <MsIcon s={13} />}
                  <span style={{ minWidth: 0, display: "flex", alignItems: "baseline", flex: 1, overflow: "hidden" }}>
                    {b.editable
                      ? <input value={b.username} onChange={(e) => setEdits({ ...edits, [b.key]: e.target.value.toLowerCase().replace(/\s+/g, "") })} aria-label={`Nombre del buzón en ${b.domain}`} style={{ width: `${Math.max(3, b.username.length + 1)}ch`, flex: "0 1 auto" }} />
                      : <b style={{ fontWeight: 700 }}>{b.username}</b>}
                    <span style={{ color: "var(--dk-f-8a8a96)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>@{b.domain}</span>
                  </span>
                </label>
              );
            })}
            {!boxes.length && <div style={{ gridColumn: "1 / -1", fontSize: 14, color: "var(--dk-f-71717a)" }}>Elige los dominios y aquí verás los buzones.</div>}
          </div>
          {boxes.length > 9 && <button type="button" onClick={() => setShowAll(!showAll)} style={{ marginTop: 8, fontSize: 13.5, fontWeight: 700, color: "var(--dk-f-6a1bfd)", background: "none", border: 0, cursor: "pointer", padding: 0 }}>{showAll ? "Ver menos" : `+${boxes.length - 9} buzones más`}</button>}
          {badNames.length > 0 && <div className="mc-note err" style={{ marginTop: 10 }}>Revisa los nombres en rojo: solo letras, números, punto o guion, y sin repetir en el mismo dominio.</div>}
          <div className="mc-grid2" style={{ marginTop: 14 }}>
            {[
              { k: "pre", t: "Pre-calentadas", sub: s?.prewarmed_enabled ? "Envían desde el primer día" : "Muy pronto", d: D.flame, bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-f97316)", on: pre, dis: !s?.prewarmed_enabled, flip: () => changePre(!pre) },
              { k: "auto", t: "Añadir a mis campañas", sub: "Funny las reparte solo al terminar el calentamiento", d: D.bolt, bg: "var(--dk-b-f1eeff)", fg: "var(--dk-f-6a1bfd)", on: auto, dis: false, flip: () => setAuto(!auto) },
            ].map((o) => (
              <div key={o.k} style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid var(--dk-l-ececf2)", borderRadius: 14, padding: "12px 14px" }}>
                <span style={{ width: 34, height: 34, borderRadius: 10, background: o.bg, color: o.fg, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ico d={o.d} s={16} w={2.2} /></span>
                <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{o.t}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{o.sub}</span></span>
                <button type="button" className={o.on ? "ag-sw on" : "ag-sw off"} disabled={o.dis} onClick={o.flip} aria-label={o.t}><i /></button>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div style={{ flex: "0 1 360px", minWidth: 300 }}>
        {!order ? (
          <div className="mc-sum">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <img src={FUNNY_ICON} alt="" style={{ width: 34, height: 34, borderRadius: 10, boxShadow: "0 6px 16px var(--dk-s-00000040)" }} />
              <b style={{ fontSize: 17 }}>Tu pedido</b>
              <span style={{ marginLeft: "auto", display: "inline-flex", gap: 6, background: "var(--dk-b-ffffff)", borderRadius: 999, padding: "5px 9px" }}>{sumG && <GoogleIcon s={15} />}{sumM && <MsIcon s={13} />}</span>
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 18 }}><b style={{ fontSize: 52, letterSpacing: "-.04em", lineHeight: 1 }}>{n}</b><span style={{ fontSize: 16, opacity: 0.85 }}>buzones nuevos</span></div>
            <div style={{ marginTop: 14 }}>
              <div className="ln"><span>Proveedor</span><b>{provName(prov)}</b></div>
              <div className="ln"><span>Dominios</span><b>{sel.length}{qt.ownedDomains ? ` (${qt.ownedDomains} ${qt.ownedDomains === 1 ? "tuyo" : "tuyos"})` : ""}</b></div>
              <div className="ln"><span>Capacidad extra</span><b>+{(n * SHOP.safePerMailboxDay).toLocaleString("es-ES")} emails/día</b></div>
              <div className="ln"><span>Listas en</span><b>{eta}</b></div>
              {qt.lines.map((l) => (
                <div key={l.key} className="ln"><span>{l.label}{l.qty > 1 ? ` · ${l.qty} × ${eur(l.unitCents)}` : ""}</span><b>{eur(l.qty * l.unitCents)}{l.recurring ? "/mes" : ""}</b></div>
              ))}
              <div className="tot"><span>Total al mes</span><b>{eur(qt.monthlyCents)}</b></div>
              {qt.oneTimeCents > 0 && <div style={{ fontSize: 13, opacity: 0.8, textAlign: "right" }}>+ {eur(qt.oneTimeCents)} el primer mes</div>}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, margin: "10px 0 18px" }}>
              {["SPF", "DKIM", "DMARC", "Calentamiento", ...(auto ? ["En tus campañas"] : [])].map((t) => <span key={t} className="mc-pill"><Ico d={D.check} s={11} w={3} />{t}</span>)}
            </div>
            {!qt.ok && sel.length > 0 && <div style={{ fontSize: 13, background: "var(--dk-b-ffffff24)", borderRadius: 12, padding: "9px 12px", marginBottom: 12, lineHeight: 1.4 }}>{qt.errors[0]}</div>}
            <button type="button" className="mc-cta" disabled={!qt.ok || badNames.length > 0 || paying || !s?.sales_enabled} onClick={pay}>
              {paying ? <span className="mc-spin" /> : <Ico d={D.cart} s={17} w={2.2} />}Confirmar pedido
            </button>
            <div style={{ fontSize: 12.5, opacity: 0.75, textAlign: "center", marginTop: 10, lineHeight: 1.45 }}>Pago mensual seguro con Stripe. Cancelas cuando quieras. Nosotros compramos los dominios, ponemos el DNS y encendemos el calentamiento.</div>
          </div>
        ) : (
          <OrderCard order={order} onGoAcc={onGoAcc} onNewOrder={onNewOrder} onCancel={cancelOrder} />
        )}
      </div>
    </div>
  );
}

function OrderCard({ order, onGoAcc, onNewOrder, onCancel }: { order: OrderFull; onGoAcc: () => void; onNewOrder: () => void; onCancel: () => void }) {
  const unpaid = order.status === "awaiting_payment";
  const over = order.status === "cancelled" || order.status === "expired";
  const dnsOk = order.domains.length > 0 && order.domains.every((d) => d.dns && d.dns.spf && d.dns.dkim && d.dns.dmarc);
  const done = stepsDone(order.status, { dns: dnsOk });
  const eta = order.prewarmed ? "24–72 horas" : "2–3 semanas";
  const title = unpaid ? "Falta el pago" : over ? (order.status === "expired" ? "Pago caducado" : "Pedido cancelado") : order.status === "done" ? "Pedido listo" : "Pedido en marcha";
  const sub = (i: number) => {
    if (i === 0 && ["review", "queued", "needs_attention"].includes(order.status)) return "Pago recibido · empezamos en breve";
    if (i === 0) return `${order.domains.length} dominios a tu nombre`;
    if (i === 2) return `${order.mailbox_count} buzones con tus nombres`;
    return ORDER_STEP_LABELS[i][1];
  };
  return (
    <div className="mc-card" style={{ padding: 22, position: "sticky", top: 20, boxShadow: "0 20px 44px var(--dk-s-14143c14)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span className="mc-ok" style={{ width: 46, height: 46, borderRadius: 14, background: unpaid || over ? "linear-gradient(135deg,var(--dk-b-a1a1aa),var(--dk-b-71717a))" : "linear-gradient(135deg,var(--dk-b-22c55e),var(--dk-b-16a34a))", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 10px 22px var(--dk-s-16a34a4d)" }}>
          <Ico d={unpaid ? D.card : over ? D.x : D.check} s={22} w={3} />
        </span>
        <div><b style={{ fontSize: 18 }}>{title}</b><div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{order.mailbox_count} buzones · {eta} · {eur(order.monthly_cents)}/mes</div></div>
      </div>
      {unpaid ? (
        <div style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="mc-note info">Tu pedido está guardado. Termina el pago para que empecemos a montarlo.</div>
          {order.checkout_url && <a className="fa-b p" href={order.checkout_url} style={{ justifyContent: "center", textDecoration: "none" }}><Ico d={D.card} s={15} />Ir al pago</a>}
          <button type="button" className="fa-b" style={{ justifyContent: "center" }} onClick={onCancel}>Cancelar pedido</button>
        </div>
      ) : over ? (
        <div style={{ marginTop: 18 }}><button type="button" className="fa-b p" style={{ width: "100%", justifyContent: "center" }} onClick={onNewOrder}>Hacer otro pedido</button></div>
      ) : (
        <>
          <div style={{ marginTop: 20 }}>
            {ORDER_STEP_LABELS.map(([t], i) => {
              const isDone = i < done, run = i === done && order.status !== "done";
              return (
                <div key={t} className="mc-tl">
                  <span className="d" style={{ background: isDone ? "linear-gradient(135deg,var(--dk-b-22c55e),var(--dk-b-16a34a))" : run ? "var(--dk-b-f1eeff)" : "var(--dk-b-f4f4f8)", color: "var(--dk-f-ffffff)" }}>
                    {isDone ? <Ico d={D.check} s={14} w={3} /> : run ? <span className="mc-spin" /> : <span style={{ width: 8, height: 8, borderRadius: "50%", background: "var(--dk-b-c9c9d6)" }} />}
                  </span>
                  <span style={{ paddingTop: 5 }}><b style={{ display: "block", fontSize: 15, color: isDone || run ? "var(--dk-f-18181b)" : "var(--dk-f-a1a1aa)" }}>{t}</b><span style={{ fontSize: 13, color: "var(--dk-f-8a8a96)" }}>{sub(i)}</span></span>
                </div>
              );
            })}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-f4f2ff)", borderRadius: 14, padding: "12px 14px", fontSize: 13.5, color: "var(--dk-f-3f3f46)", lineHeight: 1.45 }}>
            <img src={FUNNY_ICON} alt="" style={{ width: 26, height: 26, borderRadius: 8 }} />
            {order.status === "done" ? "Listas. Ya envían desde tus campañas." : order.add_to_campaigns ? "Te aviso cuando estén listas y las añado a tus campañas activas." : "Te aviso cuando estén listas para enviar."}
          </div>
          <button type="button" className="fa-b" onClick={onGoAcc} style={{ width: "100%", justifyContent: "center", marginTop: 12 }}>Ir a mis cuentas</button>
          <button type="button" onClick={onNewOrder} style={{ width: "100%", marginTop: 8, background: "none", border: 0, color: "var(--dk-f-6a1bfd)", fontWeight: 700, fontSize: 13.5, cursor: "pointer" }}>Hacer otro pedido</button>
        </>
      )}
    </div>
  );
}
