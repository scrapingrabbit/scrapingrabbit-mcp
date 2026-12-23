import { type Endpoint, endpoints } from "./endpoints.generated.js";

/** Which tools the server offers: endpoints as tools of their own, and whether the three search tools are there. */
export interface Selection {
  direct: Endpoint[];
  search: boolean;
}

/** A name that is no group and no tool. The server prints the message and does not start. */
export class SelectionError extends Error {}

export const ALL = "all";
export const SEARCH = "search";

export const groups = [...new Set(endpoints.map((endpoint) => endpoint.group))].sort();

/** "Google Maps-Search" is as good as google_maps_search. */
const normalize = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

/** The value of `--tools a,b` or `--tools=a,b`, otherwise the environment variable. Other arguments are ignored, as before. */
export function readSetting(argv: string[], env: NodeJS.ProcessEnv): string | undefined {
  const at = argv.findIndex((arg) => arg === "--tools" || arg.startsWith("--tools="));
  if (at === -1) return env.SCRAPINGRABBIT_TOOLS;
  const value = argv[at] === "--tools" ? argv[at + 1] : argv[at].slice("--tools=".length);
  if (!value?.trim() || value.startsWith("--")) throw new SelectionError(`--tools needs a value, for example --tools youtube,tiktok.\n${possibleNames()}`);
  return value;
}

/** Reads "tiktok,google_maps_search", "search" or "all". Not set or blank means all, because apps send unset variables as "". */
export function selectTools(setting: string | undefined): Selection {
  if (!setting?.trim()) return { direct: endpoints, search: false };
  const names = setting.split(",").map((name) => name.trim()).filter(Boolean);
  if (names.length === 0) throw new SelectionError(`No tool names in "${setting}".\n${possibleNames()}`);

  const chosen = new Set<Endpoint>();
  const unknown: string[] = [];
  let search = false;
  for (const typed of names) {
    const name = normalize(typed);
    const found = name === ALL ? endpoints : endpoints.filter((endpoint) => endpoint.group === name || endpoint.name === name);
    if (name === SEARCH) search = true;
    else if (found.length === 0) unknown.push(typed);
    else for (const endpoint of found) chosen.add(endpoint);
  }
  if (unknown.length > 0) throw new SelectionError(`Unknown tools: ${unknown.map((name) => `"${name}"`).join(", ")}.\n${closeNames(unknown)}${possibleNames()}`);
  // The order of the full list, whatever the order in the setting.
  return { direct: endpoints.filter((endpoint) => chosen.has(endpoint)), search };
}

/** Tools whose name has every word of a wrong name: google_maps_search finds google_maps_business_search. */
function closeNames(unknown: string[]): string {
  const close = endpoints
    .map((endpoint) => endpoint.name)
    .filter((name) => unknown.some((typed) => normalize(typed) !== "" && normalize(typed).split("_").every((word) => name.split("_").some((part) => part.startsWith(word.replace(/s$/, "") || word)))));
  return close.length > 0 ? `Tools with a similar name: ${close.join(", ")}.\n` : "";
}

const possibleNames = () =>
  `Use "${ALL}", "${SEARCH}", or a comma-separated list of groups and tool names.\nGroups: ${groups.join(", ")}.\nAll tool names: npx -y -p scrapingrabbit-mcp scrapingrabbit list`;
