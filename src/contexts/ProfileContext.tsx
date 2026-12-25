import { createContext, useContext, useEffect, useState, useCallback, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { readBootSnapshot, saveBootSnapshot } from "@/lib/boot-snapshot";
import { PROFILE_BOOT_COLS, profileQueryKey, sharedQuery } from "@/lib/boot-queries";

const INFINITE_COINS_EMAILS = ["hello@onepulso.blog", "eric@dekano-core.es", "alex@vioonyx.com"];

interface ProfileData {
  full_name: string | null;
  avatar_url: string | null;
  company_name: string | null;
  contact_email: string | null;
  allowed_routes: string[] | null;
  birthday: string | null;
  coins: number;
  infiniteCoins: boolean;
  logo_url: string | null;
  brand_color: string | null;
  is_client_manager: boolean;
  /** Marca de "esta cuenta es sólo el acceso de mirar de un cliente" (id del cliente).
   *  La congela RLS: nadie se la pone ni se la quita a sí mismo. */
  client_login_of: string | null;
  /** Cuenta pausada por el administrador (Portal de Clientes): no entra a nada. */
  paused_by_admin_at: string | null;
  paused_by_admin_reason: string | null;
  /** Buscador de contactos (Instantly): lo activa un admin por cuenta. */
  lead_finder_enabled: boolean;
}

interface ProfileContextType {
  profile: ProfileData;
  /** false en cuanto se ha intentado leer el perfil. Quien decida rutas con
   *  client_login_of DEBE esperar: si no, el cliente ve un parpadeo de la app. */
  loading: boolean;
  refreshProfile: () => Promise<void>;
  updateProfile: (updates: Partial<ProfileData>) => Promise<void>;
}

const ProfileContext = createContext<ProfileContextType | undefined>(undefined);

function toProfile(data: any): ProfileData {
  const contactEmail = data.contact_email?.toLowerCase() ?? "";
  return {
    full_name: data.full_name,
    avatar_url: (data as any).avatar_url,
    company_name: data.company_name,
    contact_email: data.contact_email,
    allowed_routes: (data as any).allowed_routes,
    paused_by_admin_at: (data as any).paused_by_admin_at ?? null,
    paused_by_admin_reason: (data as any).paused_by_admin_reason ?? null,
    birthday: (data as any).birthday ?? null,
    coins: (data as any).coins ?? 0,
    infiniteCoins: INFINITE_COINS_EMAILS.includes(contactEmail),
    logo_url: (data as any).logo_url ?? null,
    brand_color: (data as any).brand_color ?? null,
    is_client_manager: (data as any).is_client_manager ?? false,
    client_login_of: (data as any).client_login_of ?? null,
    lead_finder_enabled: !!(data as any).lead_finder_enabled,
  };
}

export function ProfileProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ProfileData>({ full_name: null, avatar_url: null, company_name: null, contact_email: null, allowed_routes: null, birthday: null, coins: 0, infiniteCoins: false, logo_url: null, brand_color: null, is_client_manager: false, client_login_of: null, paused_by_admin_at: null, paused_by_admin_reason: null, lead_finder_enabled: false });
  const [loading, setLoading] = useState(true);

  // `shared`: the boot read is shared with SubscriptionContext (same row, one request — see
  // boot-queries.ts). Explicit refreshes (after saving the profile) always go to the server.
  // Any argument other than that option (an onClick event, for instance) means "fresh".
  const refreshProfile = useCallback(async (opts?: { shared?: boolean }) => {
    if (!user) { setLoading(false); return; }
    const shared = !!(opts && typeof opts === "object" && "shared" in opts && opts.shared);
    const read = () => sharedQuery<{ data: any; error: any }>(
      profileQueryKey(user.id),
      () => (supabase as any).from("profiles").select(PROFILE_BOOT_COLS).eq("user_id", user.id).single(),
      { fresh: !shared },
    );
    let { data, error } = await read();
    // Un fallo suele ser pasajero (token que se está renovando, red): se reintenta UNA vez.
    if (error) {
      await new Promise((r) => setTimeout(r, 1000));
      ({ data, error } = await read());
    }
    setLoading(false);
    if (error) {
      // Nunca se deja al usuario encerrado en el spinner ni se pisa el perfil que ya se tenía
      // (ProtectedRoute decide rutas con allowed_routes: inventar "sin restricciones" aquí
      // abriría la app entera a un cliente acotado).
      toast.error(`No se pudo cargar tu perfil: ${error.message || error}`);
      return;
    }
    if (data) {
      const next = toProfile(data);
      setProfile(next);
      // Una cuenta pausada no se recuerda: se comprueba en cada entrada.
      saveBootSnapshot(user.id, { profile: next.paused_by_admin_at ? null : next });
    }
  }, [user]);

  const updateProfile = useCallback(async (updates: Partial<ProfileData>) => {
    if (!user) return;
    const { infiniteCoins, ...dbUpdates } = updates as any;
    const { error } = await supabase.from("profiles").update(dbUpdates).eq("user_id", user.id);
    // Si el guardado falla, el cambio NO se pinta como si se hubiera guardado.
    if (error) { toast.error(`No se pudo guardar: ${error.message}`); return; }
    setProfile(prev => ({ ...prev, ...updates }));
  }, [user]);

  // Con lo de la última entrada se pinta ya; la lectura de siempre se hace igual, detrás.
  useEffect(() => {
    const saved = user ? readBootSnapshot<ProfileData>()?.profile : undefined;
    if (saved) { setProfile(saved); setLoading(false); }
    refreshProfile({ shared: true });
  }, [refreshProfile]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <ProfileContext.Provider value={{ profile, loading, refreshProfile, updateProfile }}>
      {children}
    </ProfileContext.Provider>
  );
}

/** Como useProfile, pero sin exigir el proveedor (devuelve null fuera de él). */
export function useOptionalProfile() {
  return useContext(ProfileContext)?.profile ?? null;
}

export function useProfile() {
  const ctx = useContext(ProfileContext);
  if (!ctx) throw new Error("useProfile must be used within ProfileProvider");
  return ctx;
}
