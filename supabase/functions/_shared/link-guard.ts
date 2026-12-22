// Enlaces que NO llegan aunque el SMTP diga que sí.
//
// IONOS enruta el correo que lleva ciertos enlaces por mout-xforward.kundenserver.de, que está en
// la lista negra de Spamhaus: el SMTP contesta "250 aceptado", el envío queda como "sent" y Gmail
// lo rechaza después (o lo tira). Se vio el 02-10-2026 en las campañas (48 % de rebotes con
// calendly.com/onepulso/30min) y el 03-10-2026 en las respuestas del Unibox con plantilla: dos
// pruebas del dueño con el enlace no llegaron y las dos sin él sí.
//
// Aquí se sustituye cada enlace problemático por la versión que sí entrega (la URL de perfil de
// Calendly: 187 envíos, 0 en lista negra) y se devuelve qué se cambió, para que el Unibox lo diga.
// Un enlace sin sustituto conocido se devuelve en `blocked` y el envío se rechaza con un error
// claro: mejor un error que un "enviado" falso.
export type LinkFix = { from: string; to: string };

// 05-10-2026: the owner asked to send https://calendly.com/onepulso/30min again, complete, and the
// rule was removed. 06-10-2026: the bounces came back at once (manual replies with the link: 6 of 8
// bounced; typed replies without it arrived; the owner's own tests to Gmail with the template never
// arrived) and the owner asked to fix it. The rule is back: the profile URL delivers (187 sends,
// 0 blacklist on 02-10) and the lead books the same 30 min from it.
// 22-12-2026: el dueño quiere mandar calendly.com/onepulso/funnyleads, a la vista y directo al evento.
// Ese evento tiene página propia (src/pages/Reunion.tsx): se cambia por ella, no por el perfil. Si se
// quita o se mueve la página, quitar también esta regla o el lead verá un 404.
//
// Los enlaces valen también sin "https://" ("calendly.com/onepulso/30min"): hasta hoy se colaban. El
// primer grupo es el carácter de delante (se devuelve tal cual): evita tocar un trozo de otra dirección
// (micalendly.com/…, web.com/calendly.com/…) sin usar lookbehind, que rompe en iOS < 16.4.
const event = (slug: string) =>
  new RegExp(String.raw`(^|[^\w.\/@%-])(?:https?:\/\/)?(?:www\.)?calendly\.com\/onepulso\/${slug}(?![\w-])(?:\/[^\s"'<>?]*)?(?:\?[^\s"'<>]*)?`, "gi");

const RULES: { re: RegExp; to: string | null; label: string }[] = [
  { re: event("funnyleads"), to: "https://www.funnyleads.com/reunion", label: "calendly.com/onepulso/funnyleads" },
  { re: event("30min"), to: "https://calendly.com/onepulso", label: "calendly.com/onepulso/30min" },
  // Cualquier otro evento de esa cuenta de Calendly (/15min, /demo…) va igual por el perfil: desde
  // ahí se reserva el mismo evento y la URL de perfil es la única que se sabe que entrega.
  { re: event("[A-Za-z0-9][A-Za-z0-9_-]*"), to: "https://calendly.com/onepulso", label: "calendly.com/onepulso/…" },
];

export function fixBlockedLinks(text: string): { text: string; fixes: LinkFix[]; blocked: string[] } {
  let out = String(text || "");
  const fixes: LinkFix[] = [];
  const blocked: string[] = [];
  for (const r of RULES) {
    r.re.lastIndex = 0;
    if (!r.re.test(out)) continue;
    r.re.lastIndex = 0;
    if (r.to === null) { blocked.push(r.label); continue; }
    out = out.replace(r.re, (_m, before: string) => `${before}${r.to}`);
    fixes.push({ from: r.label, to: r.to.replace(/^https?:\/\//, "") });
  }
  return { text: out, fixes, blocked };
}
