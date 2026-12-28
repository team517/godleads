/* Idioma de la web pública (28-12-2026): español o inglés, con las banderas del menú.
   Las páginas de la web lo llevan en la dirección (/precios · /en/pricing). Entrar, crear cuenta, restablecer la
   contraseña y el chat de los visitantes no tienen dirección propia por idioma: usan el de la última página de la
   web que se ha visto o, si no, el que se eligió con la bandera. El panel (con sesión) sigue en español. */
import { useCallback, useEffect, useState } from "react";

export type WebLang = "es" | "en";

const KEY = "fl:lang";
const esIdioma = (v: string | null): v is WebLang => v === "es" || v === "en";
const lee = (s: () => Storage): WebLang | null => { try { const v = s().getItem(KEY); return esIdioma(v) ? v : null; } catch { return null; } };

/** El idioma elegido con la bandera (se recuerda para la próxima visita), o null si no se ha elegido. */
export const langElegido = () => lee(() => localStorage);

/** Una página de la web se ha abierto en este idioma: vale para lo que se abra después en esta pestaña. */
export function anotaLang(lang: WebLang) { try { sessionStorage.setItem(KEY, lang); } catch { /* sin almacenamiento */ } }

export function eligeLang(lang: WebLang) { anotaLang(lang); try { localStorage.setItem(KEY, lang); } catch { /* sin almacenamiento */ } }

export function webLang(): WebLang {
  if (typeof window === "undefined") return "es";
  if (/^\/en(\/|$)/.test(window.location.pathname)) return "en";
  const q = new URLSearchParams(window.location.search).get("lang");
  return esIdioma(q) ? q : lee(() => sessionStorage) ?? langElegido() ?? "es";
}

/** Para las pantallas sin dirección por idioma: `t("Entrar", "Log in")` y el cambio con la bandera. */
export function useWebLang() {
  const [lang, setLang] = useState<WebLang>(webLang);
  useEffect(() => { document.documentElement.lang = lang; return () => { document.documentElement.lang = "es"; }; }, [lang]);
  const elige = useCallback((l: WebLang) => { eligeLang(l); setLang(l); }, []);
  const t = useCallback(<T,>(es: T, en: T): T => (lang === "en" ? en : es), [lang]);
  return { lang, t, elige };
}
