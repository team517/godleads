// Vista SOLO en desarrollo (/_diseno/marca): la marca nueva y la mascota a varios tamaños.
import { FunnyMark, FunnyMascot } from "@/components/brand/FunnyMark";
import { FunnyGuide } from "@/components/tour/FunnyGuide";
import { FunnyBotMark, FunnyBotTile } from "@/components/reply-agent/FunnyBotMark";
import { SparkMark } from "@/components/SparkMark";
import EmptyShowcase from "@/components/EmptyShowcase";

export default function MarcaDiseno() {
  return (
    <div className="space-y-8 p-8">
      <div className="flex items-end gap-6">
        {[16, 24, 32, 48, 96, 200].map((s) => <FunnyMark key={s} size={s} />)}
        <div className="rounded-xl bg-primary p-3"><FunnyMark size={40} mono="#fff" /></div>
      </div>
      <div className="flex items-end gap-8">
        <FunnyMascot size={200} />
        <FunnyMascot size={140} talking />
        <FunnyGuide size={84} />
        <FunnyBotTile size={72} />
        <FunnyBotMark size={22} />
      </div>
      <div className="flex items-center gap-4">
        <span className="flex items-center gap-2.5"><SparkMark size={28} variant="star" /><b className="text-xl">Funnyleads</b></span>
        <SparkMark size={58} />
        <div className="flex items-center gap-2 rounded-xl bg-[#0b1040] p-3 text-white"><SparkMark size={28} variant="star" /> Funnyleads</div>
      </div>
      <div className="grid grid-cols-2 gap-6">
        <EmptyShowcase variant="campaigns" title="Aún no tienes campañas" text="Crea la primera." />
        <EmptyShowcase variant="unibox" title="Unibox vacío" text="Aquí llegan las respuestas." />
      </div>
    </div>
  );
}
