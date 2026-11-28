import { useId } from "react";

/** Icono de correo a color (sobre con "M"), para los pasos de correo. `size` en px. */
export function MailMark({ size = 24, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="Correo" className={className} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.6 18.6V8.4" stroke="#4285F4" strokeWidth="3.2" />
      <path d="M20.4 18.6V8.4" stroke="#34A853" strokeWidth="3.2" />
      <path d="M3.6 8.4 12 14.6l8.4-6.2" stroke="#EA4335" strokeWidth="3.2" />
      <path d="M18.3 9.95 20.4 8.4" stroke="#FBBC04" strokeWidth="3.2" />
      <path d="M3.6 8.4 5.7 9.95" stroke="#C5221F" strokeWidth="3.2" />
    </svg>
  );
}

/** Destello de cuatro puntas con degradado (marca de Funnyleads en el diálogo). */
export function SparkMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden className={className}>
      <defs>
        <linearGradient id={`spark-${id}`} x1="4" y1="4" x2="28" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#38BDF8" />
          <stop offset="0.5" stopColor="#6366F1" />
          <stop offset="1" stopColor="#A855F7" />
        </linearGradient>
      </defs>
      <path d="M16 1.5c.9 7.6 6.9 13.6 14.5 14.5-7.6.9-13.6 6.9-14.5 14.5C15.1 22.9 9.1 16.9 1.5 16 9.1 15.1 15.1 9.1 16 1.5Z" fill={`url(#spark-${id})`} />
    </svg>
  );
}
