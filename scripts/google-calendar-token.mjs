/**
 * Gets the Google refresh token that lets the site book consultations in
 * Soma's Google Calendar (lib/googleCalendar.ts). Run it once, signed in to
 * Google as Soma, then put the printed token in GOOGLE_REFRESH_TOKEN.
 *
 * One-time setup in Google Cloud Console (console.cloud.google.com):
 *   1. Create a project (or reuse one) → APIs & Services → Library →
 *      enable "Google Calendar API".
 *   2. OAuth consent screen: User type "Internal" if Soma's account is on
 *      Google Workspace; otherwise "External", add Soma as a test user, then
 *      press "Publish app" (In production). In "Testing" mode Google expires
 *      the refresh token after 7 days and booking stops working.
 *   3. Credentials → Create credentials → OAuth client ID → "Desktop app".
 *      Put its client ID and secret in .env.local as GOOGLE_CLIENT_ID and
 *      GOOGLE_CLIENT_SECRET.
 *
 * Then: node scripts/google-calendar-token.mjs
 * Open the printed link, sign in as Soma and allow access. (An unverified
 * app shows a warning: Advanced → Go to … (unsafe) is fine for your own app.)
 */

import http from "node:http";
import nextEnv from "@next/env"; // CommonJS package: no named exports under ESM

nextEnv.loadEnvConfig(process.cwd());

const { GOOGLE_CLIENT_ID: clientId, GOOGLE_CLIENT_SECRET: clientSecret } = process.env;
if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local first (see the top of this file).");
  process.exit(1);
}

const PORT = 53682;
const redirectUri = `http://127.0.0.1:${PORT}/callback`;
const scopes = [
  "https://www.googleapis.com/auth/calendar.events", // create the consultation events
  "https://www.googleapis.com/auth/calendar.freebusy", // read busy times, not event details
];

const authUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: scopes.join(" "),
    access_type: "offline",
    prompt: "consent", // always return a refresh token
  });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  if (url.pathname !== "/callback") return res.writeHead(404).end();

  const code = url.searchParams.get("code");
  if (!code) {
    res.end(`Google returned: ${url.searchParams.get("error") ?? "no code"}. Close this tab and try again.`);
    console.error("Sign-in failed:", url.searchParams.get("error"));
    server.close();
    return;
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const json = await tokenRes.json();

  if (!json.refresh_token) {
    res.end("No refresh token returned. See the terminal.");
    console.error("No refresh token in Google's answer:", json);
  } else {
    res.end("Done. You can close this tab and go back to the terminal.");
    console.log("\nAdd this to .env.local and to the host's environment variables:\n");
    console.log(`GOOGLE_REFRESH_TOKEN=${json.refresh_token}\n`);
  }
  server.close();
});

server.listen(PORT, "127.0.0.1", () => {
  console.log("Open this link, signed in to Google as Soma:\n");
  console.log(authUrl + "\n");
});
