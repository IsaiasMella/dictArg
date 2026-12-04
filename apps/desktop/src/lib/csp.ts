/**
 * Avisa cuando la Content Security Policy bloquea algo.
 *
 * Un recurso bloqueado no rompe la página: simplemente no carga, y el aviso queda en una
 * consola que en una app de escritorio nadie tiene abierta.
 *
 * Se llama antes de montar React, para no perderse los bloqueos del arranque.
 */
export function reportCspViolations(): void {
  document.addEventListener("securitypolicyviolation", (event) => {
    console.error(
      "[dictarg] la CSP bloqueó un recurso.\n" +
        `  recurso:   ${event.blockedURI}\n` +
        `  directiva: ${event.effectiveDirective}\n` +
        `  política:  ${event.originalPolicy}\n` +
        "  Si el recurso es legítimo, agregalo a `security.csp` en tauri.conf.json\n" +
        "  (y a `devCsp`). Si no lo reconocés, no lo agregues: averiguá quién lo pide.",
    );
  });
}
