export interface DataSource {
  start(): void;
  stop(): void;
  /** "Coba lagi": reconnect now instead of waiting out the backoff; no-op while connected or in mock mode. */
  retry(): void;
}
