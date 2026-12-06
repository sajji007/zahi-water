# Zahi Water Management

Water plant software (Neer Drinking Water) — one code for:
- **Windows EXE** (Electron, offline + disk storage + daily backup) — `npm run build:windows`
- **Android app** (Capacitor) — built automatically by GitHub Actions on every push to `main`; APK appears on the **Releases** page.

Data sync: Firebase (project `neer-water-management`), email login, data under `plants/neer/…`.

Source: `src/app.jsx` (React) → `npm run build:app` → `app/`.
