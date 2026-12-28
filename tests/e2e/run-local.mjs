// Runs the Playwright QA suite against `next dev` and the Firebase emulators.
//
// Shared local e2e runner (same file in every brown2020 app; only CONFIG
// differs). The app gets a demo- Firebase project, never a real one, so the
// client SDK talks only to the local emulators. Real E2E_* secrets are used
// only by the Vercel preview job; they are removed here so they are never sent
// to the emulators. Run with `npm run test:e2e:local` (needs Java).
import { spawn, spawnSync } from "node:child_process";

const CONFIG = {
  "seedCommand": [
    "tsx",
    "scripts/e2e-seed.ts"
  ],
  "seedAccount": true,
  "project": "demo-opentree",
  "port": "3210",
  "env": {
    "NEXT_PUBLIC_FIREBASE_USE_EMULATORS": "true",
    "GCLOUD_PROJECT": "demo-opentree",
    "FIREBASE_PROJECT_ID": "demo-opentree",
    "FIREBASE_ADMIN_PROJECT_ID": "demo-opentree",
    "AI_FAKE_MODEL": "1",
    "STRIPE_SECRET_KEY": "sk_test_mock",
    "NEXT_PUBLIC_STRIPE_KEY": "pk_test_mock",
    "STRIPE_WEBHOOK_SECRET": "whsec_mock",
    "STRIPE_MOCK_URL": "http://127.0.0.1:12111"
  },
  "playwrightArgs": []
};

const PROJECT = process.env.GCLOUD_PROJECT || CONFIG.project;
const PORT = process.env.PLAYWRIGHT_PORT || CONFIG.port;

if (!PROJECT.startsWith("demo-")) {
  console.error(`Refusing to run against non-demo Firebase project "${PROJECT}".`);
  process.exit(1);
}

const publicConfig = {
  API_KEY: "demo-api-key",
  AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
  PROJECT_ID: PROJECT,
  STORAGE_BUCKET: `${PROJECT}.appspot.com`,
  MESSAGING_SENDER_ID: "000000000000",
  APP_ID: "1:000000000000:web:e2e",
};

const env = { ...process.env };
for (const key of Object.keys(env)) {
  if (key.startsWith("E2E_") || key === "PLAYWRIGHT_BASE_URL") delete env[key];
}
// Local throwaway values (site gate etc.) come from CONFIG.env.
Object.assign(env, CONFIG.env, { PLAYWRIGHT_PORT: PORT });
// `firebase emulators:exec` sets these for the emulators it started; pass the
// same hosts to the browser SDK.
if (process.env.FIREBASE_AUTH_EMULATOR_HOST)
  env.NEXT_PUBLIC_FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST;
if (process.env.FIRESTORE_EMULATOR_HOST)
  env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST;
for (const [key, value] of Object.entries(publicConfig)) {
  // Apps use either NEXT_PUBLIC_FIREBASE_API_KEY or NEXT_PUBLIC_FIREBASE_APIKEY.
  env[`NEXT_PUBLIC_FIREBASE_${key}`] = value;
  env[`NEXT_PUBLIC_FIREBASE_${key.replaceAll("_", "")}`] = value;
}

if (CONFIG.seedAccount) {
  // Throwaway signed-in test account in the Auth emulator only.
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST || "127.0.0.1:9099";
  env.E2E_EMAIL = `qa-e2e-${Date.now()}@example.com`;
  env.E2E_PASSWORD = "local-e2e-password-1";
  const signUp = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-api-key`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: env.E2E_EMAIL, password: env.E2E_PASSWORD, returnSecureToken: true }),
    },
  );
  if (!signUp.ok) {
    console.error(`Could not seed the emulator test account (HTTP ${signUp.status}).`);
    process.exit(1);
  }
  // Mark the throwaway emulator account verified so email-gated screens do not block signed-in flows.
  const { localId } = await signUp.json();
  const verify = await fetch(
    `http://${authHost}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer owner" },
      body: JSON.stringify({ localId, emailVerified: true }),
    },
  );
  if (!verify.ok) {
    console.error(`Could not verify the emulator test account (HTTP ${verify.status}).`);
    process.exit(1);
  }
}

if (CONFIG.seedCommand) {
  // Project-specific seed data (for example a sample tree), run against the emulators only.
  const seeded = spawnSync("npx", CONFIG.seedCommand, { env, stdio: "inherit" });
  if (seeded.status !== 0) process.exit(seeded.status ?? 1);
}

const child = spawn("npx", ["playwright", "test", ...CONFIG.playwrightArgs, ...process.argv.slice(2)], {
  env,
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
