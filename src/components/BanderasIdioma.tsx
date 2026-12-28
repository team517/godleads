import type { WebLang } from "@/lib/web-lang";

/* Banderas de España y Reino Unido para cambiar de idioma en Entrar y en Restablecer contraseña. Las mismas
   que pinta landing-src/web/web.js en el menú de la web pública (28-12-2026). */
const BANDERA: Record<WebLang, JSX.Element> = {
  es: <><path fill="#C60B1E" d="M0 0h24v24H0z" /><path fill="#FFC400" d="M0 6h24v12H0z" /></>,
  en: (
    <>
      <path fill="#012169" d="M0 0h24v24H0z" />
      <path stroke="#fff" strokeWidth="5" d="M0 0l24 24M24 0L0 24" /><path stroke="#C8102E" strokeWidth="2" d="M0 0l24 24M24 0L0 24" />
      <path stroke="#fff" strokeWidth="8" d="M12 0v24M0 12h24" /><path stroke="#C8102E" strokeWidth="4.6" d="M12 0v24M0 12h24" />
    </>
  ),
};
const NOMBRE: Record<WebLang, string> = { es: "Español", en: "English" };

export function BanderasIdioma({ lang, onElegir }: { lang: WebLang; onElegir: (l: WebLang) => void }) {
  return (
    <div className="lgn-lang" role="group" aria-label={lang === "en" ? "Language" : "Idioma"}>
      {(["es", "en"] as const).map((l) => (
        <button key={l} type="button" lang={l} aria-pressed={l === lang} aria-label={NOMBRE[l]} title={NOMBRE[l]} onClick={() => onElegir(l)}>
          <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">{BANDERA[l]}</svg>
        </button>
      ))}
    </div>
  );
}
