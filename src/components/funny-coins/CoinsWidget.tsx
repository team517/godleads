// Saldo de Funny Coins de la barra lateral (19-12-2026), calcado del diseño «Funnyleads-funny-coins-portal».
// Las coins no se renuevan: debajo del saldo va «Funny Coins» (sin barra de progreso).
import { fmtNum } from "@/lib/coins";
import { FunnyBill } from "./FunnyBill";
import { D, Ico } from "./icons";
import "./funny-coins.css";

export default function CoinsWidget({ coins, unlimited, onOpen }: { coins: number | null; unlimited: boolean; onOpen: () => void }) {
  const n = unlimited ? "∞" : coins == null ? "—" : fmtNum(coins);
  return (
    <button type="button" className="fc-widget" onClick={onOpen} aria-label={unlimited ? "Funny Coins ilimitadas: abrir la tienda" : `${n} Funny Coins: comprar más`}>
      <FunnyBill size={54} shine={false} />
      <span className="t">
        <span className="n" style={{ display: "block" }}>{n} <span>coins</span></span>
        <span className="s" style={{ display: "block" }}>Funny Coins</span>
      </span>
      <span className="p"><Ico d={D.plus} s={14} w={2.6} /></span>
    </button>
  );
}
