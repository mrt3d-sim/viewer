# Testing

- Unit tests (Vitest, planned) for state store, delta/snapshot handling, interpolation math and
  message-key resolution.
- Every i18n key must exist in both ID and EN catalogs (CI check, NFR-09).
- Mock-mode smoke test: fixture playback moves trains and opens popups (VIEW-13).
- Late-join test: state after snapshot equals an always-on client (NFR-04).
