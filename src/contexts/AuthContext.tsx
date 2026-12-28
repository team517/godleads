import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import { bindCacheUser } from "@/lib/instant-cache";
import { clearImpersonation, isImpersonating, returnToOwnAccount } from "@/lib/impersonation";

interface AuthContextType {
  session: Session | null;
  user: User | null;
  loading: boolean;
  signUp: (email: string, password: string, fullName: string) => Promise<{ error: string | null; signedIn: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

const withAuthTimeout = async <T,>(promise: Promise<T>, timeoutMs = 15000): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => {
      reject(new Error("La conexión está tardando demasiado. Inténtalo de nuevo en unos segundos."));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timeoutId!);
  }
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      // Only a REAL sign-out clears the session. Any other event with a null
      // session (a transient token-refresh hiccup, offline blip, INITIAL_SESSION
      // race) is IGNORED — we keep the current user so the app never "disconnects"
      // and flickers back to the login screen. persistSession + autoRefreshToken
      // restore it on their own.
      if (event === "SIGNED_OUT") {
        bindCacheUser(null);
        setSession(null);
        setUser(null);
      } else if (session) {
        bindCacheUser(session.user?.id ?? null);
        setSession(session);
        setUser(session.user ?? null);
      }
      setLoading(false);
    });

    // Confirm the session from storage/network. On timeout or transient error we
    // DO NOT force a logout — onAuthStateChange (fired instantly from localStorage)
    // already holds the real state. We only stop the loading spinner.
    withAuthTimeout(supabase.auth.getSession(), 12000)
      .then(({ data: { session } }) => {
        if (session?.user) {
          bindCacheUser(session.user.id);
          setSession(session);
          setUser(session.user);
        }
      })
      .catch(() => { /* keep whatever onAuthStateChange set — never auto sign-out */ })
      .finally(() => {
        setLoading(false);
      });

    return () => subscription.unsubscribe();
  }, []);

  const signUp = async (email: string, password: string, fullName: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName },
        emailRedirectTo: window.location.origin,
      },
    });
    return {
      error: error?.message ?? null,
      signedIn: Boolean(data.session),
    };
  };

  const signIn = async (email: string, password: string) => {
    // The Auth service can be briefly slow/cold. Give it a generous timeout and
    // auto-retry ONCE before showing an error, so a transient slow response
    // doesn't force the user to re-type and click again.
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const { error } = await withAuthTimeout(supabase.auth.signInWithPassword({ email, password }), 25000);
        // Un inicio de sesión normal deja atrás cualquier cambio de cuenta que quedara a medias.
        if (!error) clearImpersonation();
        return { error: error?.message ?? null };
      } catch (error) {
        if (attempt === 0) { await new Promise((r) => setTimeout(r, 1200)); continue; }
        return { error: "El servicio de acceso está tardando. Espera unos segundos y vuelve a intentarlo." };
      }
    }
    return { error: "No se pudo iniciar sesión. Inténtalo de nuevo." };
  };

  const signOut = async () => {
    // Dentro de la cuenta de un cliente (cambio de cuenta del equipo), cualquier "Cerrar sesión"
    // —también el de las pantallas de pago o de cuenta pausada— devuelve al equipo a su cuenta.
    if (isImpersonating()) { await returnToOwnAccount(); return; }
    // Local sign out is instantaneous and doesn't depend on the auth server,
    // which can hang/return 504 and leave the user stuck.
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch (e) {
      console.warn('signOut local failed, clearing state manually', e);
    }
    bindCacheUser(null); // purge persisted page snapshots on sign-out
    setSession(null);
    setUser(null);
    // Best-effort: clear any persisted Supabase auth keys
    try {
      Object.keys(localStorage)
        .filter((k) => k.startsWith('sb-') && k.endsWith('-auth-token'))
        .forEach((k) => localStorage.removeItem(k));
    } catch {}
  };

  return (
    <AuthContext.Provider value={{ session, user, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
