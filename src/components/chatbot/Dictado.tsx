import "./dictado.css";

/** El micrófono encendido: ondas, lo que va oyendo y «Parar». Se queda hasta que se pulsa (28-12-2026). */
export function DictadoVivo({ oyendo, onParar }: { oyendo: string; onParar: () => void }) {
  return (
    <div className="dic" data-testid="dictado">
      <span className="dic-ondas" aria-hidden="true"><i /><i /><i /><i /><i /></span>
      <span className="dic-t" aria-live="polite"><bdi>{oyendo || "Te escucho…"}</bdi></span>
      <button type="button" onClick={onParar} aria-label="Parar dictado"><i aria-hidden="true" />Parar</button>
    </div>
  );
}
