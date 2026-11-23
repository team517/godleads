import { AlertTriangle, Globe, Mail, Send } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/* Confirmación de "pasar a Zapmail" (23-11-2026). Antes los dominios iban en un solo párrafo: con 100
   el diálogo crecía más que la pantalla y el botón de aceptar quedaba fuera. Ahora la cabecera y los
   botones están siempre a la vista y lo único que se desplaza es la lista. */

export type ConfirmDomain = { domain: string; mailboxes: number; mailboxesConnected: number };

const plural = (n: number, uno: string, varios: string) => `${n.toLocaleString("es-ES")} ${n === 1 ? uno : varios}`;

function Dato({ icon: Icon, valor, texto, aviso }: { icon: typeof Globe; valor: number; texto: string; aviso?: boolean }) {
  return (
    <div className={`rounded-lg border px-3 py-2.5 ${aviso ? "border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10" : "bg-muted/40"}`}>
      <div className={`flex items-center gap-1.5 text-[12px] ${aviso ? "text-amber-800 dark:text-amber-300" : "text-muted-foreground"}`}>
        <Icon className="hidden h-3.5 w-3.5 shrink-0 sm:block" /> <span className="truncate">{texto}</span>
      </div>
      <div className={`mt-0.5 text-xl font-semibold tabular-nums ${aviso ? "text-amber-900 dark:text-amber-200" : "text-foreground"}`}>{valor.toLocaleString("es-ES")}</div>
    </div>
  );
}

export function ConnectConfirmDialog({ open, onOpenChange, domains, onConfirm }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  domains: ConfirmDomain[];
  onConfirm: () => void;
}) {
  const conBuzones = domains
    .filter((d) => d.mailboxes > 0)
    .sort((a, b) => b.mailboxesConnected - a.mailboxesConnected || a.domain.localeCompare(b.domain));
  const buzones = conBuzones.reduce((s, d) => s + d.mailboxes, 0);
  const activos = conBuzones.reduce((s, d) => s + d.mailboxesConnected, 0);

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="flex max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-xl flex-col gap-0 overflow-hidden rounded-lg p-0">
        <AlertDialogHeader className="shrink-0 space-y-1.5 px-5 pb-3 pt-5 text-left sm:px-6">
          <AlertDialogTitle>¿Pasar {plural(domains.length, "dominio", "dominios")} a Zapmail?</AlertDialogTitle>
          <AlertDialogDescription>
            En IONOS se cambian sus nameservers por los de Zapmail. La web y el correo de IONOS de esos dominios dejan de funcionar.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 pb-4 sm:px-6">
          <div className="grid grid-cols-3 gap-2">
            <Dato icon={Globe} valor={domains.length} texto="Dominios" />
            <Dato icon={Mail} valor={buzones} texto="Buzones" aviso={buzones > 0} />
            <Dato icon={Send} valor={activos} texto="Activos" aviso={activos > 0} />
          </div>

          {activos > 0 && (
            <p className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-[13px] leading-snug text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span><b>{plural(activos, "buzón conectado dejará", "buzones conectados dejarán")} de enviar y recibir</b> por IONOS. Si están en una campaña activa, esa campaña pierde esos buzones.</span>
            </p>
          )}

          {conBuzones.length > 0 && (
            <div>
              <p className="mb-1.5 text-[12px] font-medium text-muted-foreground">
                {plural(conBuzones.length, "dominio", "dominios")} con buzones de IONOS en la plataforma
              </p>
              <ul className="max-h-52 overflow-y-auto rounded-md border" aria-label="Dominios con buzones de IONOS">
                {conBuzones.map((d) => (
                  <li key={d.domain} className="flex items-center justify-between gap-3 border-b px-3 py-1.5 text-[13px] last:border-b-0">
                    <span className="min-w-0 truncate font-medium text-foreground" title={d.domain}>{d.domain}</span>
                    <span className={`shrink-0 text-[12px] tabular-nums ${d.mailboxesConnected > 0 ? "font-medium text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>
                      {d.mailboxesConnected > 0 ? `${d.mailboxesConnected} de ${d.mailboxes} activo${d.mailboxes === 1 ? "" : "s"}` : plural(d.mailboxes, "caído", "caídos")}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <p className="text-xs text-muted-foreground">Los nameservers anteriores quedan guardados por si hubiera que volver atrás.</p>
        </div>

        <AlertDialogFooter className="shrink-0 gap-2 border-t bg-background px-5 py-3.5 sm:space-x-0 sm:px-6">
          <AlertDialogCancel className="mt-0">Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Sí, conectar {plural(domains.length, "dominio", "dominios")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
