// Iconos del diseño de Entregabilidad (trazo de 24 px) y los logos de cada proveedor de correo.
export const D = {
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
  check: "M5 12l5 5 9-10",
  file: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h6",
  pen: "M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z",
  send: "M3 11l18-8-8 18-2-8z",
  mail: "M4 6h16v12H4zM4 7l8 6 8-6",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  chevron: "M6 9l6 6 6-6",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  chart: "M3 3v18h18M8 17V10M13 17V6M18 17v-4",
  warn: "M12 9v4M12 17h.01M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4M21 4v5h-5",
  plus: "M12 5v14M5 12h14",
  trash: "M4 7h16M10 11v6M14 11v6M5 7l1 13h12l1-13M9 7V4h6v3",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  cursor: "M2 1.5 L2 21.5 L7 17 L10.5 25 L14 23.5 L10.6 15.8 L17.5 15.6 Z",
};

export function Ico({ d, s = 16, w = 1.9 }: { d: string; s?: number; w?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

export const FUNNY_ICON = "/brand/funny-icono-app.webp";

/** Logo del proveedor (Gmail, Outlook, Yahoo, iCloud); el resto, un sobre gris. */
export function ProviderLogo({ provider, size = 26 }: { provider: string; size?: number }) {
  const p = provider.toLowerCase();
  if (p === "gmail" || p === "google") {
    return (
      <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true">
        <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
        <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
        <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
        <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
      </svg>
    );
  }
  if (p === "outlook" || p === "microsoft" || p === "hotmail") {
    const s = Math.round(size * 0.92);
    return (
      <svg viewBox="0 0 22 22" width={s} height={s} aria-hidden="true">
        <rect x="1" y="1" width="9" height="9" fill="#F25022" /><rect x="12" y="1" width="9" height="9" fill="#7FBA00" />
        <rect x="1" y="12" width="9" height="9" fill="#00A4EF" /><rect x="12" y="12" width="9" height="9" fill="#FFB900" />
      </svg>
    );
  }
  const box = { width: size, height: size, borderRadius: Math.round(size * 0.24), display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" } as const;
  if (p === "yahoo") {
    return <span style={{ ...box, background: "var(--dk-b-6001d2)", color: "var(--dk-f-ffffff)", fontWeight: 900, fontSize: Math.round(size / 2), fontFamily: "Georgia, serif" }} aria-hidden="true">y!</span>;
  }
  if (p === "icloud") {
    return (
      <span style={{ ...box, background: "linear-gradient(180deg,var(--dk-b-5ac8fa),var(--dk-b-1e88e5))" }} aria-hidden="true">
        <svg viewBox="0 0 24 24" width={Math.round(size * 0.7)} height={Math.round(size * 0.7)} fill="#FFFFFF" aria-hidden="true"><path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z" /></svg>
      </span>
    );
  }
  return <span className="en-plogo" style={box} aria-hidden="true"><Ico d={D.mail} s={Math.round(size * 0.62)} /></span>;
}
