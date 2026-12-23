import type { Endpoint } from "./endpoints.generated.js";
import { firstUnits, shorten } from "./shorten.js";

export const DEFAULT_API_URL = "https://api.scrapingrabbit.com/v1";
/** Past the gateway's longest time limit (70 s for slow routes), so the API's own 504 (not charged) arrives first. */
export const CALL_TIMEOUT_MS = 90_000;
/** Larger answers (a long transcript) are shortened to this, so one call cannot flood the agent's context. */
export const MAX_RESPONSE_CHARS = 60_000;
/** An error message is one or two sentences. A longer one is not ours, such as the page of a proxy in between. */
const MAX_ERROR_CHARS = 1_000;

/**
 * True for the sample text from a setup guide (YOUR_API_KEY, sr_live_your_key), and for a variable the app did not fill
 * in ("${SCRAPINGRABBIT_API_KEY}", "{env:...}", "$SCRAPINGRABBIT_API_KEY"). A real key is
 * sr_live_ and 43 random characters from A-Z, a-z, 0-9, "-" and "_", so it can never match.
 */
export function isSampleKey(key: string): boolean {
  return /^(sr_live_)?your[-_ ]?(api[-_ ]?)?key$|[${]/i.test(key);
}

export interface CallResult {
  ok: boolean;
  text: string;
  /** What was left out of `text`, when it was too long. */
  note?: string;
}

/** The request URL: base + endpoint path + only the endpoint's own non-empty parameters. The key is never part of it. */
export function buildUrl(endpoint: Endpoint, args: Record<string, unknown>, baseUrl = DEFAULT_API_URL): URL {
  const url = new URL(baseUrl.replace(/\/$/, "") + endpoint.path);
  for (const param of endpoint.params) {
    const value = args[param.name];
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(param.name, String(value));
  }
  return url;
}

/**
 * One GET to the ScrapingRabbit API. Never throws: every failure becomes a short message the agent can act on.
 * The API key is read by the caller and only ever sent in the x-api-key header, never logged or put in the URL. No
 * failure message holds it, whoever wrote the message.
 */
export async function callEndpoint(endpoint: Endpoint, args: Record<string, unknown>, givenKey: string | undefined, baseUrl = DEFAULT_API_URL, maxChars = MAX_RESPONSE_CHARS): Promise<CallResult> {
  const apiKey = givenKey?.trim();
  if (!apiKey) {
    return { ok: false, text: "SCRAPINGRABBIT_API_KEY is not set. Create a free key (1,000 credits, no card) at https://scrapingrabbit.com/login and add it to this server's environment." };
  }
  if (isSampleKey(apiKey)) {
    return { ok: false, text: "SCRAPINGRABBIT_API_KEY still holds the sample text from the setup guide, or a variable your app did not fill in. Put your own key there (it starts with sr_live_), then restart the app. Get a free key at https://scrapingrabbit.com/login" };
  }
  // A header takes no line break, and fetch would answer with a message that holds the whole key.
  if (/[^\x21-\x7e]/.test(apiKey)) {
    return { ok: false, text: "SCRAPINGRABBIT_API_KEY has a line break, a space or another character that no key has. Copy the key again (it starts with sr_live_), then restart the app. Nothing was sent." };
  }
  const withoutKey = (text: string) => text.split(apiKey).join("[key]");
  const failure = (text: string): CallResult => ({ ok: false, text: withoutKey(text) });
  const url = buildUrl(endpoint, args, baseUrl);

  let response: Response;
  try {
    response = await fetch(url, { headers: { "x-api-key": apiKey, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(CALL_TIMEOUT_MS) });
  } catch (error) {
    return failure(`Could not reach the ScrapingRabbit API: ${error instanceof Error ? error.message : "network error"}`);
  }
  // The API never redirects. Following one would send the key to the other address.
  if (response.status >= 300 && response.status < 400) {
    return failure("The API address answered with a redirect, which is not followed. Check SCRAPINGRABBIT_API_URL if you have set it.");
  }

  const raw = await response.text();
  let body: { success?: boolean; code?: string; message?: string } | null = null;
  try {
    body = JSON.parse(raw);
  } catch {
    // Not JSON: fall through to the status handling below.
  }
  if (!response.ok || body?.success === false) {
    // Before the cut: half a key would not be found any more.
    const message = withoutKey(String(body?.message ?? `HTTP ${response.status}`));
    const reason = message.length > MAX_ERROR_CHARS ? `${firstUnits(message, MAX_ERROR_CHARS)} [cut]` : message;
    return failure(`${body?.code ? `${body.code}: ` : ""}${reason} (failed calls are not charged)`);
  }
  return { ok: true, ...shorten(raw, endpoint, args, maxChars) };
}
