import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { cacheGet, cacheSet } from "@/lib/instant-cache";
import { FOLDER_COLORS, isMissingTable, moveInMap, sortFolders, type CampaignFolder, type FolderMap } from "@/lib/campaign-folders";

type Snapshot = { folders: CampaignFolder[]; folderOf: FolderMap };
const KEY = "campaigns:folders";
const sb = supabase as any;

/** Carpetas de campañas del usuario. Los cambios se ven al momento; si el servidor falla, se deshacen y se dice. */
export function useCampaignFolders(userId: string | undefined) {
  const [snap, setSnap] = useState<Snapshot>(() => cacheGet<Snapshot>(KEY) || { folders: [], folderOf: {} });
  // Sin las tablas en la base (o sin poder leerlas) no se ofrecen carpetas: la lista sigue como siempre.
  const [available, setAvailable] = useState(() => !!cacheGet<Snapshot>(KEY));
  const ref = useRef(snap);
  // Cambios en curso: una recarga que salió antes no puede pisar lo que se acaba de mover.
  const version = useRef(0);

  const put = useCallback((next: Snapshot) => { ref.current = next; setSnap(next); cacheSet(KEY, next); }, []);

  const reload = useCallback(async () => {
    if (!userId) return;
    const v = version.current;
    const items: { campaign_id: string; folder_id: string }[] = [];
    const f = await sb.from("campaign_folders").select("id, name, color").eq("user_id", userId);
    if (f.error) {
      if (isMissingTable(f.error)) setAvailable(false);
      return; // fallo de paso: se conserva lo que hubiera en pantalla
    }
    for (let from = 0; ; from += 1000) {
      const r = await sb.from("campaign_folder_items").select("campaign_id, folder_id").eq("user_id", userId).order("campaign_id").range(from, from + 999);
      if (r.error) return;
      items.push(...(r.data || []));
      if ((r.data || []).length < 1000) break;
    }
    if (v !== version.current) return;
    setAvailable(true);
    put({ folders: sortFolders(f.data || []), folderOf: Object.fromEntries(items.map((i) => [i.campaign_id, i.folder_id])) });
  }, [userId, put]);

  useEffect(() => { void reload(); }, [reload]);

  /** Fallo al guardar: se dice y se vuelve a leer lo que hay de verdad (sin pisar otros cambios). */
  const failed = useCallback((what: string, error: { message?: string }, undo: Snapshot) => {
    toast.error(`${what}: ${error.message || "error desconocido"}`);
    put(undo);
    void reload();
  }, [put, reload]);

  const move = useCallback(async (campaignIds: string[], folderId: string | null, quiet = false): Promise<boolean> => {
    if (!userId) return false;
    const before = ref.current;
    const ids = campaignIds.filter((id) => (before.folderOf[id] ?? null) !== folderId);
    if (!ids.length) return true;
    version.current++;
    put({ ...before, folderOf: moveInMap(before.folderOf, ids, folderId) });
    const { error } = folderId
      ? await sb.from("campaign_folder_items").upsert(ids.map((campaign_id) => ({ campaign_id, folder_id: folderId, user_id: userId })), { onConflict: "campaign_id" })
      : await sb.from("campaign_folder_items").delete().in("campaign_id", ids);
    version.current++;
    if (error) { failed("No se pudo mover", error, before); return false; }
    if (quiet) return true;
    const n = ids.length === 1 ? "Campaña" : `${ids.length} campañas`;
    const s = ids.length === 1 ? "" : "s";
    const name = ref.current.folders.find((f) => f.id === folderId)?.name;
    toast.success(folderId ? `${n} movida${s} a «${name}»` : `${n} fuera de la carpeta`);
    return true;
  }, [userId, put, failed]);

  /** Crea la carpeta y, si se pasan campañas, las mete dentro. */
  const create = useCallback(async (name: string, color: string, campaignIds: string[] = []): Promise<CampaignFolder | null> => {
    if (!userId || !name.trim()) return null;
    const { data, error } = await sb.from("campaign_folders").insert({ user_id: userId, name: name.trim(), color: color || FOLDER_COLORS[0] }).select("id, name, color").single();
    if (error || !data) { toast.error(`No se pudo crear la carpeta: ${error?.message || "error desconocido"}`); return null; }
    version.current++;
    put({ ...ref.current, folders: sortFolders([...ref.current.folders, data]) });
    if (campaignIds.length) await move(campaignIds, data.id); else toast.success("Carpeta creada");
    return data;
  }, [userId, put, move]);

  const update = useCallback(async (id: string, name: string, color: string): Promise<boolean> => {
    if (!name.trim()) return false;
    const { error } = await sb.from("campaign_folders").update({ name: name.trim(), color }).eq("id", id);
    if (error) { toast.error(`No se pudo guardar la carpeta: ${error.message}`); return false; }
    version.current++;
    put({ ...ref.current, folders: sortFolders(ref.current.folders.map((f) => (f.id === id ? { id, name: name.trim(), color } : f))) });
    return true;
  }, [put]);

  /** Borra SÓLO la carpeta: sus campañas quedan sueltas en la lista. */
  const remove = useCallback(async (id: string): Promise<void> => {
    const before = ref.current;
    version.current++;
    put({ folders: before.folders.filter((f) => f.id !== id), folderOf: Object.fromEntries(Object.entries(before.folderOf).filter(([, f]) => f !== id)) });
    const { error } = await sb.from("campaign_folders").delete().eq("id", id);
    version.current++;
    if (error) { failed("No se pudo eliminar la carpeta", error, before); return; }
    toast.success("Carpeta eliminada. Sus campañas siguen en la lista.");
  }, [put, failed]);

  return { available, folders: snap.folders, folderOf: snap.folderOf, move, create, update, remove };
}
