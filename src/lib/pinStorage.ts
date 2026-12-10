/** PIN administrativo lembrado neste navegador (separado do PIN do /control). */
export const ADMIN_PIN_STORAGE_KEY = "arena-admin-pin";
/** PIN do controle (celular), gravado pelo /control. */
export const CONTROL_PIN_STORAGE_KEY = "arena-control-pin";

/** Header enviado em toda chamada /api; as rotas públicas simplesmente ignoram. */
export const PIN_HEADER = "X-Arena-Pin";

/** PIN para chamadas REST: prioriza o do admin e cai para o do controle. */
export function readStoredPin(): string {
  return (
    localStorage.getItem(ADMIN_PIN_STORAGE_KEY) ||
    localStorage.getItem(CONTROL_PIN_STORAGE_KEY) ||
    ""
  );
}

let installed = false;

/** Anexa o PIN salvo em todas as requisições para /api/* (chamar uma vez no bootstrap). */
export function installApiAuth(): void {
  if (installed || typeof window === "undefined") return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const { pathname } = new URL(raw, window.location.origin);
    const pin = readStoredPin();
    if (!pathname.startsWith("/api/") || !pin) return originalFetch(input, init);

    const headers = new Headers(
      init?.headers ?? (input instanceof Request ? input.headers : undefined)
    );
    headers.set(PIN_HEADER, pin);
    return originalFetch(input, { ...init, headers });
  };
}
