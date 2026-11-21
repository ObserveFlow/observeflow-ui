# Authentication

The UI does not store tokens. In `http` mode observeflow-server sets a secure,
HTTP-only session cookie on login and every request sends it
(`credentials: 'include'`). In `mock` mode the in-browser backend keeps its own
session in `localStorage` to imitate that cookie.

Session state on the client lives in `src/features/auth/AuthProvider.tsx`.
