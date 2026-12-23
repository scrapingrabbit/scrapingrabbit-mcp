import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

import { DEFAULT_API_URL, buildUrl, callEndpoint, isSampleKey } from "../call.js";
import { type Endpoint, endpoints } from "../endpoints.generated.js";
import { MAX_RESULTS, findEndpoints } from "../find.js";
import { version } from "../version.js";
import { UsageError, endpointArgs, parseArgs } from "./args.js";
import { readSavedKey, saveKey } from "./config.js";
import { GENERAL_HELP, endpointHelp, foundJson, foundText, listText } from "./help.js";

const OK = 0;
const API_ERROR = 1;
const USAGE_ERROR = 2;
/** How much of the caller's own words a message repeats. */
const MAX_ECHO_CHARS = 100;

/** Finds an endpoint by tool name (domain_age_checker or domain-age-checker) or API path (/seo/domain-age or seo/domain-age). */
export function findEndpoint(nameOrPath: string): Endpoint | undefined {
  const name = nameOrPath.replace(/-/g, "_");
  const path = `/${nameOrPath.replace(/^\/+/, "")}`;
  return endpoints.find((endpoint) => endpoint.name === name || endpoint.path === path);
}

const credits = findEndpoint("account_credits") as Endpoint;

/** Reads `a.b.0.c` from a parsed JSON value; null when any step is missing. */
function pick(value: unknown, path: string): unknown {
  let current = value;
  for (const step of path.split(".")) {
    if (current === null || typeof current !== "object" || !(step in current)) return null;
    current = (current as Record<string, unknown>)[step];
  }
  return current;
}

/** One line from stdin. In a terminal the typing is hidden, so the key never shows on screen or in scrollback. */
async function readKeyFromStdin(): Promise<string> {
  if (!process.stdin.isTTY) {
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    return input.split(/\r?\n/)[0].trim();
  }
  process.stderr.write("Paste your API key (input hidden): ");
  const rl = createInterface({ input: process.stdin, output: process.stderr, terminal: true });
  (rl as unknown as { _writeToOutput: () => void })._writeToOutput = () => {};
  const line = await new Promise<string>((resolve) => rl.once("line", resolve));
  rl.close();
  process.stderr.write("\n");
  return line.trim();
}

/**
 * What is wrong with a key before anything is sent, or null. callEndpoint makes the same two checks, but its messages
 * speak to the user of an MCP app ("restart the app"). Neither message repeats the key.
 */
function keyProblem(key: string): string | null {
  const trimmed = key.trim();
  if (isSampleKey(trimmed)) {
    return "The API key is the sample text from a setup guide, or a variable that was not filled in. Use your own key (it starts with sr_live_). Get a free key at https://scrapingrabbit.com/login";
  }
  if (/[^\x21-\x7e]/.test(trimmed)) {
    return "The API key has a line break, a space or another character that no key has. Copy the key again (it starts with sr_live_). Nothing was sent.";
  }
  return null;
}

/** Runs one CLI invocation and returns its exit code. Every message that could contain the key is redacted first. */
export async function main(argv: string[], env: NodeJS.ProcessEnv): Promise<number> {
  const baseUrl = env.SCRAPINGRABBIT_API_URL ?? DEFAULT_API_URL;
  let apiKey: string | undefined;
  const redact = (text: string) => (apiKey ? text.split(apiKey).join("[redacted]") : text);
  const fail = (text: string, code: number) => {
    process.stderr.write(`${redact(text)}\n`);
    return code;
  };

  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (error) {
    return fail(`${(error as Error).message}\nRun "scrapingrabbit --help" for usage.`, USAGE_ERROR);
  }
  const { positionals, options, params } = parsed;
  apiKey = typeof options["api-key"] === "string" ? options["api-key"] : undefined;
  const [command, ...extra] = positionals;

  if (!command) {
    if (options.version) return process.stdout.write(`${version}\n`), OK;
    if (options.help) return process.stdout.write(GENERAL_HELP), OK;
    return fail(GENERAL_HELP, USAGE_ERROR);
  }
  if (command === "help") return process.stdout.write(GENERAL_HELP), OK;
  // A flag that does nothing here would look as if it had worked (a file that is never written).
  if (command === "list" || command === "find") {
    const unused = [...Object.keys(params), ...Object.keys(options).filter((name) => name !== "json" && name !== "pretty" && name !== "help")];
    if (unused.length > 0) return fail(`${command} takes --json and --pretty only, not --${unused.join(", --")}.`, USAGE_ERROR);
  }
  if (command === "list") {
    if (extra.length > 0) return fail(`list takes no words. To search, run: scrapingrabbit find ${extra.join(" ")}`, USAGE_ERROR);
    process.stdout.write(options.json ? `${JSON.stringify(endpoints, null, options.pretty ? 2 : undefined)}\n` : listText(endpoints));
    return OK;
  }

  if (command === "find") {
    if (options.help) return process.stdout.write(GENERAL_HELP), OK;
    const query = extra.join(" ");
    if (!query.trim()) return fail('Say what you need, for example: scrapingrabbit find tiktok comments', USAGE_ERROR);
    const found = findEndpoints(query).slice(0, MAX_RESULTS);
    if (found.length === 0) {
      const asked = query.length > MAX_ECHO_CHARS ? `${query.slice(0, MAX_ECHO_CHARS)}...` : query;
      process.stderr.write(`Nothing found for "${asked}". Try the site's name, or "scrapingrabbit list" for all endpoints.\n`);
    }
    process.stdout.write(options.json ? `${JSON.stringify(found.map(foundJson), null, options.pretty ? 2 : undefined)}\n` : foundText(found));
    return OK;
  }

  if (command === "login") {
    if (options.help) return process.stdout.write(GENERAL_HELP), OK;
    apiKey = apiKey ?? (await readKeyFromStdin());
    if (!apiKey) return fail("No key given. Pass --api-key or paste it when asked.", USAGE_ERROR);
    const badKey = keyProblem(apiKey);
    if (badKey) return fail(`Key not saved: ${badKey}`, API_ERROR);
    const check = await callEndpoint(credits, {}, apiKey, baseUrl, Infinity);
    if (!check.ok) return fail(`Key not saved: ${check.text}`, API_ERROR);
    const file = saveKey(env, apiKey);
    process.stderr.write(`Key verified and saved to ${file} (readable by you only).\n`);
    return OK;
  }

  const endpoint = command === "credits" ? credits : findEndpoint(command);
  if (!endpoint) return fail(`Unknown endpoint: ${command}. Run "scrapingrabbit find <words>" to search, or "scrapingrabbit list" to see them all.`, USAGE_ERROR);
  if (options.help) return process.stdout.write(endpointHelp(endpoint)), OK;

  let args: Record<string, string>;
  try {
    args = endpointArgs(endpoint, params, extra);
  } catch (error) {
    if (error instanceof UsageError) return fail(`${error.message}\nRun "scrapingrabbit ${endpoint.name} --help" for details.`, USAGE_ERROR);
    throw error;
  }

  apiKey = apiKey ?? (env.SCRAPINGRABBIT_API_KEY || undefined) ?? readSavedKey(env);
  if (!apiKey) {
    return fail("No API key. Set SCRAPINGRABBIT_API_KEY, pass --api-key, or run \"scrapingrabbit login\". Get a free key at https://scrapingrabbit.com/login", USAGE_ERROR);
  }

  const badKey = keyProblem(apiKey);
  if (badKey) return fail(badKey, API_ERROR);

  const started = Date.now();
  if (options.verbose) process.stderr.write(redact(`GET ${buildUrl(endpoint, args, baseUrl)}\n`));
  const result = await callEndpoint(endpoint, args, apiKey, baseUrl, Infinity);
  if (options.verbose) process.stderr.write(`${result.ok ? "ok" : "failed"} in ${Date.now() - started} ms\n`);
  if (!result.ok) return fail(`Error: ${result.text}`, API_ERROR);

  let body: unknown;
  try {
    body = JSON.parse(result.text);
  } catch {
    body = result.text;
  }
  if (typeof options.fields === "string") {
    const paths = options.fields.split(",").map((path) => path.trim()).filter(Boolean);
    body = Object.fromEntries(paths.map((path) => [path, pick(body, path)]));
  }
  const output = `${typeof body === "string" ? body : JSON.stringify(body, null, options.pretty ? 2 : undefined)}\n`;
  if (typeof options.output === "string") {
    try {
      writeFileSync(options.output, output);
    } catch (error) {
      return fail(`Error: could not write ${options.output}: ${(error as NodeJS.ErrnoException).code ?? (error as Error).message}`, API_ERROR);
    }
  } else process.stdout.write(output);
  return OK;
}
