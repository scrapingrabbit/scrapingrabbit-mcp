import type { Endpoint } from "../endpoints.generated.js";
import { firstSentence } from "../find.js";

const credits = (endpoint: Endpoint) => (endpoint.credits === 0 ? "free" : `${endpoint.credits} ${endpoint.credits === 1 ? "credit" : "credits"}`);
const usageLine = (endpoint: Endpoint) =>
  endpoint.params.map((param) => (param.required ? `--${param.name} <${param.name}>` : `[--${param.name} <${param.name}>]`)).join(" ");

export const GENERAL_HELP = `scrapingrabbit: call the ScrapingRabbit web data API from the command line.

Usage:
  scrapingrabbit <endpoint> --param value ...   call any endpoint (by name or path), prints JSON
  scrapingrabbit <endpoint> --help              that endpoint's parameters and cost
  scrapingrabbit find <words> [--json]          the endpoints for a few words, for example: find tiktok comments
  scrapingrabbit list [--json]                  every endpoint and its parameters
  scrapingrabbit credits                        your credit balance (free)
  scrapingrabbit login [--api-key <key>]        verify a key and save it to ~/.config/scrapingrabbit/config.json

Options:
  --api-key <key>   API key (otherwise SCRAPINGRABBIT_API_KEY, then the saved config)
  --pretty          indent the JSON
  --fields a,b.c    print only these dot paths, for example data.title
  --output <file>   write the JSON to a file instead of stdout
  --verbose         print the request URL, whether it succeeded, and the time to stderr (never the key)
  --version         print the version

Examples:
  scrapingrabbit seo/domain-age example.com
  scrapingrabbit youtube_transcript --url "https://www.youtube.com/watch?v=dQw4w9WgXcQ" --pretty
  scrapingrabbit google_autocomplete --query "web scraping" --fields data

Exit codes: 0 ok, 1 API or network error, 2 usage error.
Get a free key (1,000 credits, no card) at https://scrapingrabbit.com/login
`;

export function endpointHelp(endpoint: Endpoint): string {
  const lines = [
    `scrapingrabbit ${endpoint.name} ${usageLine(endpoint)}`.trimEnd(),
    "",
    `${endpoint.title}: GET ${endpoint.path}, ${credits(endpoint)} per successful call.`,
    endpoint.description,
  ];
  if (endpoint.params.length > 0) {
    lines.push("", "Parameters:");
    const width = Math.max(...endpoint.params.map((param) => param.name.length)) + 2;
    for (const param of endpoint.params) {
      const limit = param.maxLength ? ` (max ${param.maxLength} characters)` : "";
      lines.push(`  --${param.name.padEnd(width)}${param.required ? "required" : "optional"}  ${param.description}${limit}`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** A few endpoints, short: a coding agent reads this instead of the whole list. */
export const foundText = (found: Endpoint[]) =>
  found.map((endpoint) => `${endpoint.name} ${usageLine(endpoint)}`.trimEnd() + `\n    ${credits(endpoint)}. ${firstSentence(endpoint.description)}\n`).join("");

export const foundJson = (endpoint: Endpoint) => ({
  name: endpoint.name,
  path: endpoint.path,
  credits: endpoint.credits,
  description: firstSentence(endpoint.description),
  required: endpoint.params.filter((param) => param.required).map((param) => param.name),
  optional: endpoint.params.filter((param) => !param.required).map((param) => param.name),
});

export function listText(endpoints: Endpoint[]): string {
  const nameWidth = Math.max(...endpoints.map((endpoint) => endpoint.name.length)) + 2;
  const pathWidth = Math.max(...endpoints.map((endpoint) => endpoint.path.length)) + 2;
  const rows = endpoints.map(
    (endpoint) => `${endpoint.name.padEnd(nameWidth)}${endpoint.path.padEnd(pathWidth)}${credits(endpoint).padEnd(11)}${usageLine(endpoint)}`.trimEnd(),
  );
  return `${rows.join("\n")}\n\nRun "scrapingrabbit <endpoint> --help" for details.\n`;
}
