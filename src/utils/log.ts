/**
 * Error logging that works both inside the plugin bootstrap (where `ztoolkit`
 * exists as a global) and in directly imported business modules used by tests.
 */
export function logError(message: string, ...details: unknown[]): void {
  const toolkit = (
    globalThis as { ztoolkit?: { log?: (...args: unknown[]) => void } }
  ).ztoolkit;
  if (toolkit?.log) {
    toolkit.log(message, ...details);
    return;
  }
  try {
    const text = details
      .map((detail) =>
        detail instanceof Error
          ? (detail.stack ?? detail.message)
          : String(detail),
      )
      .join(" ");
    Zotero.logError(new Error(`${message}${text ? ` ${text}` : ""}`));
  } catch {
    // Logging must never fail a business operation.
  }
}
