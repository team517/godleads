/* Logos de Gmail y Outlook en vector. Aparte del diálogo de cuentas para que la bienvenida no lo descargue. */

/** Gmail mark (multi-colour "M"). */
export function GmailLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 193" className={className} aria-hidden="true" focusable="false" data-logo="gmail">
      <path fill="#4285F4" d="M58.182 192.05V93.14L27.507 65.077 0 49.504v125.091c0 9.658 7.825 17.455 17.455 17.455z" />
      <path fill="#34A853" d="M197.818 192.05h40.727c9.659 0 17.455-7.826 17.455-17.455V49.505l-31.156 17.837-27.026 25.798z" />
      <path fill="#EA4335" d="m58.182 93.14-4.174-38.647 4.174-36.989L128 69.868l69.818-52.364 4.669 34.992-4.669 40.644L128 145.504z" />
      <path fill="#FBBC04" d="M197.818 17.504V93.14L256 49.504V26.231c0-21.585-24.64-33.89-41.89-20.945z" />
      <path fill="#C5221F" d="m0 49.504 26.759 20.07L58.182 93.14V17.504L41.89 5.286C24.61-7.66 0 4.646 0 26.23z" />
    </svg>
  );
}

/** Outlook mark (blue tile with the "O" over an envelope). */
export function OutlookLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false" data-logo="outlook">
      <rect x="11" y="4" width="19" height="23" rx="2" fill="#1490DF" />
      <path d="M11 11h19v14a2 2 0 0 1-2 2H11z" fill="#28A8EA" />
      <path d="M11 17l9.5 6 9.5-6v8a2 2 0 0 1-2 2H11z" fill="#50D9FF" opacity=".55" />
      <rect x="2" y="8" width="17" height="17" rx="2.6" fill="#0F6CBD" />
      <ellipse cx="10.5" cy="16.5" rx="4.1" ry="4.6" fill="none" stroke="#fff" strokeWidth="2.3" />
    </svg>
  );
}
