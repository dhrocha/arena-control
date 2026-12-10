import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { ADMIN_PIN_STORAGE_KEY } from "../../lib/pinStorage";
import "./admin-pin-gate.css";

interface AdminAuthContextValue {
  pin: string;
  logout: () => void;
}

const AdminAuthContext = createContext<AdminAuthContextValue>({
  pin: "",
  logout: () => undefined,
});

export function useAdminAuth(): AdminAuthContextValue {
  return useContext(AdminAuthContext);
}

async function verifyPinRemote(pin: string): Promise<boolean> {
  if (!pin.trim()) return false;
  try {
    const res = await fetch("/api/auth/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin }),
    });
    if (!res.ok) return false;
    // Só libera com resposta JSON explícita { ok: true } — nunca por status HTTP sozinho.
    const body = (await res.json()) as { ok?: unknown } | null;
    return body?.ok === true;
  } catch {
    return false;
  }
}

export function AdminPinGate({ children }: { children: ReactNode }) {
  const [savedPin, setSavedPin] = useState<string>(
    () => localStorage.getItem(ADMIN_PIN_STORAGE_KEY) ?? ""
  );
  const [pinInput, setPinInput] = useState<string>(savedPin);
  const [status, setStatus] = useState<"checking" | "locked" | "unlocked">(
    savedPin ? "checking" : "locked"
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!savedPin) {
      setStatus("locked");
      return;
    }
    let cancelled = false;
    setStatus("checking");
    void verifyPinRemote(savedPin).then((ok) => {
      if (cancelled) return;
      if (ok) {
        setStatus("unlocked");
        setError(null);
      } else {
        localStorage.removeItem(ADMIN_PIN_STORAGE_KEY);
        setSavedPin("");
        setStatus("locked");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [savedPin]);

  const logout = useCallback(() => {
    localStorage.removeItem(ADMIN_PIN_STORAGE_KEY);
    setSavedPin("");
    setPinInput("");
    setError(null);
    setStatus("locked");
  }, []);

  const submit = async () => {
    const trimmed = pinInput.trim();
    if (!trimmed) {
      setError("Informe o PIN");
      return;
    }
    setSubmitting(true);
    setError(null);
    const ok = await verifyPinRemote(trimmed);
    setSubmitting(false);
    if (!ok) {
      setError("PIN inválido");
      return;
    }
    localStorage.setItem(ADMIN_PIN_STORAGE_KEY, trimmed);
    setSavedPin(trimmed);
    setStatus("unlocked");
  };

  if (status === "checking") {
    return (
      <div className="admin-pin-root">
        <div className="admin-pin-card panel">
          <h1>ACESSO ADMINISTRATIVO</h1>
          <p>Verificando PIN…</p>
        </div>
      </div>
    );
  }

  if (status === "locked") {
    return (
      <div className="admin-pin-root">
        <form
          className="admin-pin-card panel"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <h1>ACESSO ADMINISTRATIVO</h1>
          <p>Digite o PIN de controle/admin para continuar.</p>
          <input
            type="password"
            inputMode="numeric"
            maxLength={16}
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value);
              setError(null);
            }}
            placeholder="PIN"
            autoFocus
          />
          {error && <p className="admin-pin-error">{error}</p>}
          <button type="submit" className="btn-primary btn-lg" disabled={submitting}>
            {submitting ? "VERIFICANDO…" : "ENTRAR"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <AdminAuthContext.Provider value={{ pin: savedPin, logout }}>
      {children}
    </AdminAuthContext.Provider>
  );
}
