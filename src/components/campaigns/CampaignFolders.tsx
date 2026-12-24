import { useCallback, useEffect, useState } from "react";
import { Check, Folder, FolderInput, FolderOutput, FolderPlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cacheGet, cacheSet } from "@/lib/instant-cache";
import { FOLDER_COLORS, MAX_FOLDER_NAME, type CampaignFolder } from "@/lib/campaign-folders";
import "./campaigns-design.css";

/** Lo que la lista necesita para trabajar con carpetas (viene de useCampaignFolders, en la página). */
export type FolderActions = {
  folders: CampaignFolder[];
  folderOf: Record<string, string>;
  /** `folderId` null = sacar de la carpeta. */
  onMove: (campaignIds: string[], folderId: string | null) => void;
  /** Abre el diálogo de carpeta nueva; las campañas indicadas entran en ella. */
  onNew: (campaignIds: string[]) => void;
  onEdit: (folder: CampaignFolder) => void;
  onDelete: (folder: CampaignFolder) => void;
};

/** Qué carpetas están abiertas; se recuerda al entrar en una campaña y volver. */
export function useOpenFolders(): [Set<string>, (id: string) => void] {
  const [open, setOpen] = useState<Set<string>>(() => new Set(cacheGet<string[]>("campaigns:folders-open") || []));
  const toggle = useCallback((id: string) => setOpen((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    cacheSet("campaigns:folders-open", [...next]);
    return next;
  }), []);
  return [open, toggle];
}

/** Menú «Mover a carpeta»: lo mismo que arrastrar, para el móvil, el teclado y varias a la vez. */
export function MoveToFolderMenu({ campaignIds, actions, children }: { campaignIds: string[]; actions: FolderActions; children: React.ReactNode }) {
  const current = new Set(campaignIds.map((id) => actions.folderOf[id] ?? null));
  const only = current.size === 1 ? [...current][0] : undefined;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[320px] w-60 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuLabel>Mover a carpeta</DropdownMenuLabel>
        {actions.folders.map((f) => (
          <DropdownMenuItem key={f.id} disabled={only === f.id} onSelect={() => actions.onMove(campaignIds, f.id)}>
            <Folder className="mr-2 h-4 w-4 shrink-0" style={{ color: f.color, fill: f.color, fillOpacity: 0.18 }} />
            <span className="truncate">{f.name}</span>
            {only === f.id && <Check className="ml-auto h-4 w-4 shrink-0" />}
          </DropdownMenuItem>
        ))}
        {actions.folders.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem onSelect={() => actions.onNew(campaignIds)}>
          <FolderPlus className="mr-2 h-4 w-4" /> Crear carpeta…
        </DropdownMenuItem>
        {[...current].some(Boolean) && (
          <DropdownMenuItem onSelect={() => actions.onMove(campaignIds, null)}>
            <FolderOutput className="mr-2 h-4 w-4" /> Sacar de la carpeta
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const MoveIcon = FolderInput;

/** Crear o editar una carpeta: nombre y color. */
export function FolderDialog({ open, folder, count = 0, onClose, onSave }: {
  open: boolean;
  /** Con carpeta, edita; sin ella, crea. */
  folder: CampaignFolder | null;
  /** Campañas que entrarán en la carpeta nueva. */
  count?: number;
  onClose: () => void;
  /** true = guardado (se cierra). */
  onSave: (name: string, color: string) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [color, setColor] = useState<string>(FOLDER_COLORS[0]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(folder?.name ?? "");
    setColor(folder?.color ?? FOLDER_COLORS[0]);
  }, [open, folder]);

  const save = async () => {
    if (!name.trim() || saving) return;
    setSaving(true);
    const ok = await onSave(name.trim(), color);
    setSaving(false);
    if (ok) onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !saving) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="font-display tracking-[-0.03em]">{folder ? "Editar carpeta" : "Crear carpeta"}</DialogTitle>
          <DialogDescription>
            {folder ? "Cambia el nombre o el color." : count > 0
              ? `${count === 1 ? "La campaña entrará" : `Las ${count} campañas entrarán`} en esta carpeta.`
              : "Después arrastra campañas dentro para agruparlas."}
          </DialogDescription>
        </DialogHeader>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_FOLDER_NAME} placeholder="Nombre de la carpeta" aria-label="Nombre de la carpeta" autoFocus />
          <div className="flex items-center gap-2.5" role="radiogroup" aria-label="Color de la carpeta">
            {FOLDER_COLORS.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={["Azul", "Celeste", "Violeta", "Fucsia", "Verde", "Naranja"][i]}
                onClick={() => setColor(c)}
                className="flex h-8 w-8 items-center justify-center rounded-full text-white"
                style={{ background: c, boxShadow: color === c ? `0 0 0 2px hsl(var(--background)), 0 0 0 4px ${c}` : undefined }}
              >
                {color === c && <Check className="h-4 w-4" />}
              </button>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="fc-add" onClick={onClose} disabled={saving}>Cancelar</button>
            <button type="submit" className="fc-btn-solid" disabled={!name.trim() || saving}>{saving ? "Guardando…" : folder ? "Guardar" : "Crear carpeta"}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
