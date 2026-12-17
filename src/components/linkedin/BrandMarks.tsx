import { useId } from "react";
import { FunnyMark } from "@/components/brand/FunnyMark";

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

/** La marca de Funnyleads en el diálogo (17-12-2026: la «F», antes un destello de cuatro puntas). */
export function SparkMark({ size = 28, className = "" }: { size?: number; className?: string }) {
  return <FunnyMark size={size} className={className} />;
}
