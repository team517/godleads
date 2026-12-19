// Funny Coins en el navegador (19-12-2026). Packs y costes: supabase/functions/_shared/funny-coins.ts.
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { PackFunny } from "../../supabase/functions/_shared/funny-coins";

/** Abre el enlace de pago de Stripe del pack con la cuenta del usuario dentro (el webhook le suma las coins). */
export function buyFunnyPack(p: PackFunny): void {
  if (!p.url) { toast("Este pack aún no está disponible"); return; }
  void supabase.auth.getUser()
    .then(({ data }) => {
      const user = data?.user;
      const u = new URL(p.url);
      if (user?.id) u.searchParams.set("client_reference_id", user.id);
      if (user?.email) u.searchParams.set("prefilled_email", user.email);
      u.searchParams.set("locale", "es");
      window.location.href = u.toString();
    })
    .catch(() => { toast.error("No se pudo abrir el pago. Inténtalo de nuevo."); });
}
