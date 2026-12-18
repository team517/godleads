import { Suspense, lazy, useMemo } from "react";
import { Link, useParams } from "react-router-dom";

/* Sólo en desarrollo (18-12-2026): /_diseno/vista/<nombre> pinta src/pages/dev/vistas/<nombre>.tsx,
   una pantalla del portal con datos de ejemplo, para compararla con el diseño sin iniciar sesión.
   Cada vista exporta por defecto su componente. */
const VISTAS = import.meta.glob("./vistas/*.tsx");

export default function VistaDiseno() {
  const { name = "" } = useParams();
  const key = `./vistas/${name}.tsx`;
  const Comp = useMemo(() => (VISTAS[key] ? lazy(VISTAS[key] as () => Promise<{ default: React.ComponentType }>) : null), [key]);
  if (!Comp) {
    return (
      <div className="p-10 font-sans">
        <h1 className="text-2xl">Vistas del diseño</h1>
        <ul className="mt-4 list-disc pl-6">
          {Object.keys(VISTAS).map((k) => {
            const n = k.replace("./vistas/", "").replace(".tsx", "");
            return <li key={n}><Link className="text-primary" to={`/_diseno/vista/${n}`}>{n}</Link></li>;
          })}
        </ul>
      </div>
    );
  }
  return <Suspense fallback={null}><Comp /></Suspense>;
}
