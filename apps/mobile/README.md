# System Vigil mobile app

Expo (React Native) app for iPhone and Android: live status, incident details, and (next PRs) push alerts and posting updates. It signs in with the same Firebase accounts as the web app, reads live data from Firestore, and calls the web app's `/api/app/*` routes for anything that changes data.

## One-time setup (Kendall)

1. **Firebase apps:** Firebase console → `systemvigil-61416` → Project settings → Add app → iOS and Android, both `com.systemvigil.app`. Save `GoogleService-Info.plist` and `google-services.json` into `apps/mobile/firebase/`.
2. **Sign-in providers:** Authentication → Sign-in method → enable **Apple** (Google and Email are already on). For Android Google sign-in, add your SHA-1 fingerprints to the Android app in Firebase (EAS prints them: `eas credentials`).
3. **Expo:** the project is `paintpile/systemvigil` on expo.dev. Its project ID goes in `EAS_PROJECT_ID` in `app.config.ts`. From `apps/mobile`, run `npx eas-cli login` once.

## Build and run

The app uses native modules (Firebase, Google sign-in), so it runs in a **development build**, not Expo Go.

```bash
cd apps/mobile
npx eas-cli build --profile development --platform ios      # or android; install the result on your phone
pnpm start                                                    # Metro; open the dev build and it connects
npx eas-cli build --profile preview --platform all           # TestFlight / internal testing builds
```

`EXPO_PUBLIC_API_URL` (in `eas.json`) points the app at the web backend. For local work against the emulators, set it to your machine's LAN address.

## Layout

- `app/` screens (expo-router): sign-in, status overview, incident and maintenance detail, settings.
- `src/` Firebase, the `/api/app` client, the signed-in session, live Firestore hooks, and UI bits.
- Shared types come from `@systemvigil/core`.
