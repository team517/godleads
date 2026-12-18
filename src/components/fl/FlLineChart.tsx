import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReactNode } from "react";

/* Gráfica de línea del diseño (Analítica › Rendimiento): rejilla de rayas #ECECEE, trazo de 2,5 px,
   punto final blanco con borde, fechas de 13 px abajo y sin eje Y. */
export function FlLineChart<T extends Record<string, unknown>>({ data, dataKey, color, label, total, fill, xKey = "label", tooltip, height = 150 }: {
  data: T[]; dataKey: keyof T & string; color: string; label: string; total: ReactNode; fill?: boolean; xKey?: keyof T & string;
  tooltip?: (p: T) => ReactNode; height?: number;
}) {
  const id = `fl-g-${dataKey}`;
  const last = data.length - 1;
  return (
    <div>
      <div className="flex items-center gap-2 text-[15px]">
        <span className="block h-[9px] w-[9px] rounded-full" style={{ background: color }} />
        {label} <b className="ml-1 text-[18px] font-semibold tabular-nums">{total}</b>
      </div>
      <div className="mt-2.5" style={{ height: height + 26 }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={fill ? 0.12 : 0} />
                <stop offset="100%" stopColor={color} stopOpacity={fill ? 0.04 : 0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="#ECECEE" strokeDasharray="3 5" />
            <XAxis dataKey={xKey} tick={{ fontSize: 13, fill: "#52525B" }} tickLine={false} axisLine={false} interval="preserveStartEnd" minTickGap={40} />
            <YAxis hide allowDecimals={false} />
            {tooltip && (
              <Tooltip cursor={{ stroke: "#E4E4E7" }} content={({ active, payload }) => (active && payload?.length
                ? <div className="rounded-xl border border-[#E4E4E7] bg-white px-3 py-2 text-[13px] shadow-[0_16px_34px_rgba(29,51,253,.12)] dark:border-border dark:bg-popover">{tooltip(payload[0].payload as T)}</div>
                : null)} />
            )}
            <Area
              type="monotone" dataKey={dataKey} stroke={color} strokeWidth={2.5} fill={`url(#${id})`} isAnimationActive
              dot={(p: { index?: number; cx?: number; cy?: number }) => (p.index === last && p.cx != null && p.cy != null
                ? <circle key="end" cx={p.cx} cy={p.cy} r={5} fill="#FFFFFF" stroke={color} strokeWidth={2.5} />
                : <g key={`d${p.index}`} />)}
              activeDot={{ r: 5, fill: "#FFFFFF", stroke: color, strokeWidth: 2.5 }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
