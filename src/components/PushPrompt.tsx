import { useEffect, useState } from "react";
import { isImpersonating } from "@/lib/impersonation";
import { Bell, BellRing, Loader2, X } from "lucide-react";
import { FunnyMark } from "@/components/brand/FunnyMark";
import "./push-prompt.css";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { isPushSupported, getPushPermission, subscribeToPush } from "@/lib/push-notifications";
import { isIosDevice, pushOfferState, type PushOffer } from "@/lib/push-offer";

const SNOOZE_KEY = "push-prompt-snoozed-until";
const SNOOZE_DAYS = 7;

/** True when the app is running from the home-screen shortcut rather than a browser tab.
 *  iOS reports it on `navigator.standalone`; everyone else via the display-mode media query. */
export function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: minimal-ui)").matches ||
    (navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

/**
 * Ofrece al cliente activar los avisos de interesados y preguntas.
 *
 * Sale donde puede funcionar: en el navegador (ordenador y Android) y en la app instalada. En
 * iPhone dentro de una pestaña no se puede suscribir, así que en vez de callarse explica cómo
 * instalarla. Quien lo cierra no lo vuelve a ver en una semana, y a quien ya los tiene (o los
 * ha bloqueado en el navegador) no se le molesta. La decisión está en pushOfferState.
 */
export function PushPrompt() {
  const { user } = useAuth();
  const [offer, setOffer] = useState<PushOffer>("hidden");
  const [busy, setBusy] = useState(false);
  const show = offer !== "hidden";

  useEffect(() => {
    // Dentro de la cuenta de un cliente (cambio de cuenta del equipo) no se ofrecen avisos.
    if (!user || isImpersonating()) return;
    let alive = true;
    const supported = isPushSupported();
    const ios = isIosDevice(navigator.userAgent, navigator.maxTouchPoints || 0);
    const snoozedUntil = Number(localStorage.getItem(SNOOZE_KEY) || 0);
    // La decisión vive en pushOfferState (probada aparte): ofrecer también en el navegador, no
    // sólo con la app instalada — así lo ve cualquier cliente, no sólo quien la instaló.
    const decide = (perm: NotificationPermission | "unknown") => {
      const next = pushOfferState({ supported, permission: perm, standalone: isStandalone(), isIos: ios, snoozedUntil });
      if (alive && next !== "hidden") setTimeout(() => alive && setOffer(next), 1500);
    };
    if (supported) getPushPermission().then(decide);
    else decide("unknown");
    return () => { alive = false; };
  }, [user]);

  const snooze = () => {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_DAYS * 86400_000));
    setOffer("hidden");
  };

  const enable = async () => {
    if (!user) return;
    setBusy(true);
    try {
      const ok = await subscribeToPush(user.id);
      if (ok) {
        toast.success("Avisos activados — te avisamos de cada interesado y de cada pregunta");
        setOffer("hidden");
      } else {
        // Permission denied, or the browser refused the subscription.
        toast.error("No se pudieron activar. Revisa los permisos de notificaciones del navegador.");
        snooze();
      }
    } catch {
      toast.error("No se pudieron activar ahora mismo. Inténtalo de nuevo más tarde.");
    }
    setBusy(false);
  };

  if (!show) return null;
  return <PushPromptCard install={offer === "install"} busy={busy} onEnable={enable} onSnooze={snooze} />;
}

/** La tarjeta en sí (sin lógica), para poder verla en /_diseno/vista/aviso. */
export function PushPromptCard({ install, busy = false, onEnable, onSnooze }: { install: boolean; busy?: boolean; onEnable: () => void; onSnooze: () => void }) {
  const snooze = onSnooze, enable = onEnable;
  // En el móvil va ENCIMA de la barra de abajo (h-14 + zona segura) para no taparla.
  return (
    <div className="pp-wrap">
      <div className="pp-card" role="dialog" aria-modal="false" aria-labelledby="pp-title" aria-describedby="pp-text">
        <button type="button" onClick={snooze} aria-label="Ahora no" className="pp-close">
          <X className="h-4 w-4" />
        </button>

        <PushPreview />

        <div className="pp-body">
          <p id="pp-title" className="pp-title">Que no se te escape ningún interesado</p>
          <p id="pp-text" className="pp-text">
            {install
              ? <>En iPhone: toca <b>Compartir</b> y <b>«Añadir a pantalla de inicio»</b>. Abre Funnyleads desde el icono y podrás activar los avisos.</>
              : <>Te avisamos <b>al momento</b> cuando un lead responda con interés o con una pregunta, aunque tengas Funnyleads cerrado.</>}
          </p>
          <div className="pp-actions">
            {install ? (
              <button type="button" className="pp-cta" onClick={snooze}>Entendido</button>
            ) : (
              <>
                <button type="button" className="pp-cta" onClick={enable} disabled={busy}>
                  {busy ? <Loader2 className="h-4 w-4 pp-spin" /> : <BellRing className="h-4 w-4" />}
                  {busy ? "Activando…" : "Activar avisos de interesados"}
                </button>
                <button type="button" className="pp-later" onClick={snooze} disabled={busy}>Ahora no</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** El «mini vídeo»: suena la campana y llegan un interesado y una pregunta (CSS puro, en bucle). */
export function PushPreview() {
  return (
    <div className="pp-stage" aria-hidden="true">
      <span className="pp-bell">
        <Bell className="h-6 w-6" strokeWidth={2.2} />
        <span className="pp-badge">1</span>
      </span>
      <div className="pp-note n1">
        <span className="ap"><FunnyMark size={18} /></span>
        <span className="tx">
          <span className="hd"><b>Funnyleads</b> · Unibox <i>ahora</i></span>
          <span className="ms"><span className="pp-tag ok">Interesado</span><span>Laura · «Me encaja, ¿hablamos el jueves?»</span></span>
        </span>
      </div>
      <div className="pp-note n2">
        <span className="ap"><FunnyMark size={18} /></span>
        <span className="tx">
          <span className="hd"><b>Funnyleads</b> · Unibox <i>ahora</i></span>
          <span className="ms"><span className="pp-tag q">Pregunta</span><span>Marc · «¿Cuánto cuesta para 3 buzones?»</span></span>
        </span>
      </div>
    </div>
  );
}
