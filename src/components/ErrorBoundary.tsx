import { Component, ReactNode } from "react";
import { isChunkLoadError, planChunkRecovery, readAutoReloadAttempts, recordAutoReloadAttempt, reloadForStaleChunk } from "@/lib/lazy-retry";

/** App-wide safety net: if any render throws, show a recover screen instead of a blank
 *  white page. Two cases:
 *   - A stale-deploy chunk error (a new version shipped mid-session) -> recover SILENTLY by
 *     reloading once to pull the fresh build. The user never sees an error screen. If the
 *     reload guard refuses (we reloaded seconds ago and landed on the same stale build), the
 *     calm "Actualizando…" screen stays up and the page reloads again after a short pause —
 *     a few times at most (planChunkRecovery), then the error screen.
 *   - A genuine crash -> show the recover screen; the button clears caches and reloads. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null; reloading: boolean }> {
  state = { error: null as Error | null, reloading: false };
  private reloadTimer: number | null = null;

  static getDerivedStateFromError(error: Error) {
    return { error, reloading: isChunkLoadError(error) };
  }

  componentDidCatch(error: Error) {
    if (isChunkLoadError(error)) {
      // New build shipped while they were here — reload once to get the fresh chunks.
      const plan = planChunkRecovery({ reloadTriggered: reloadForStaleChunk(), attempts: readAutoReloadAttempts(), now: Date.now() });
      if (plan.action === "reloading") return;
      if (plan.action === "schedule") {
        recordAutoReloadAttempt(Date.now());
        if (this.reloadTimer) window.clearTimeout(this.reloadTimer);
        this.reloadTimer = window.setTimeout(() => { try { window.location.reload(); } catch { /* */ } }, plan.delayMs);
        return; // keep the "Actualizando…" screen
      }
      this.setState({ reloading: false }); // gave up -> show the recover screen
      return;
    }
    // eslint-disable-next-line no-console
    console.error("App crash caught by ErrorBoundary:", error);
  }

  componentWillUnmount() {
    if (this.reloadTimer) window.clearTimeout(this.reloadTimer);
  }

  render() {
    if (this.state.reloading) {
      // Reload is underway; show a calm, minimal message instead of the scary error box.
      return (
        <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, fontFamily: "system-ui, sans-serif", color: "var(--dk-f-666666)", background: "var(--dk-b-fafafa)", fontSize: 14, textAlign: "center", padding: 24 }}>
          <div>Actualizando a la última versión…</div>
          <button
            onClick={() => window.location.reload()}
            style={{ padding: "6px 14px", borderRadius: 8, background: "transparent", color: "var(--dk-f-6e58f1)", border: "1px solid var(--dk-l-d9d4f7)", fontWeight: 600, cursor: "pointer", fontSize: 13 }}
          >
            Recargar ahora
          </button>
        </div>
      );
    }
    if (this.state.error) {
      return (
        <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, padding: 24, fontFamily: "system-ui, sans-serif", textAlign: "center", background: "var(--dk-b-fafafa)" }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, color: "var(--dk-f-111111)" }}>Algo se ha bloqueado</h1>
          <p style={{ color: "var(--dk-f-666666)", maxWidth: 420, margin: 0 }}>
            Hubo un error al cargar la app. Pulsa el botón para recargar limpiando la caché — suele arreglarlo al momento.
          </p>
          <pre style={{ fontSize: 11, color: "var(--dk-f-b00020)", maxWidth: 480, maxHeight: 120, overflow: "auto", background: "var(--dk-b-fdecef)", padding: 12, borderRadius: 8, margin: 0 }}>
            {String(this.state.error?.message || this.state.error)}
          </pre>
          <button
            onClick={() => {
              try { localStorage.clear(); } catch { /* ignore */ }
              try { sessionStorage.clear(); } catch { /* ignore */ }
              window.location.reload();
            }}
            style={{ padding: "10px 22px", borderRadius: 8, background: "var(--dk-b-6e58f1)", color: "var(--dk-f-ffffff)", border: "none", fontWeight: 600, cursor: "pointer", fontSize: 14 }}
          >
            Recargar y limpiar caché
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
