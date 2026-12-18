import { FlKpi } from "@/components/fl/kit";
import { FlLineChart } from "@/components/fl/FlLineChart";

const days = Array.from({ length: 28 }, (_, i) => {
  const d = new Date(2026, 10, 19 + i);
  return { label: `${d.getDate()} ${["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"][d.getMonth()]}`, envios: Math.round(90 + i * 6 + Math.sin(i) * 20), respuestas: Math.round(3 + Math.abs(Math.sin(i * 1.7)) * 6 + (i === 25 ? 18 : 0)) };
});

export default function Vista() {
  return (
    <div className="min-h-screen bg-background p-8">
      <div className="grid gap-3.5 [grid-template-columns:repeat(auto-fit,minmax(138px,1fr))]">
        <FlKpi label="Leads contactados" value="1.248" dot="#1D33FD" note="personas únicas" />
        <FlKpi label="Enviados" value="3.912" dot="#2563EB" note="correos, con follow-ups" />
        <FlKpi label="Respuestas" value="141" dot="#16A34A" note="recibidas" />
        <FlKpi label="Tasa de respuesta" value="11,3%" dot="#22C55E" note="media de 4 campañas" title="x" />
      </div>
      <div className="mt-4 rounded-[18px] border border-[#E4E4E7] bg-card px-[26px] py-[22px]">
        <div className="text-[18px] font-semibold">Rendimiento</div>
        <div className="mt-[18px] grid gap-10 [grid-template-columns:repeat(auto-fit,minmax(320px,1fr))]">
          <FlLineChart data={days} dataKey="envios" color="#1D33FD" label="Enviados" total="3.912" />
          <FlLineChart data={days} dataKey="respuestas" color="#16A34A" label="Respuestas" total="141" fill />
        </div>
      </div>
    </div>
  );
}
