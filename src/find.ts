import { type Endpoint, endpoints } from "./endpoints.generated.js";

/** The endpoint search of the MCP server's find_endpoints and of `scrapingrabbit find`. */
export const MAX_RESULTS = 10;
/** Words that say nothing about which endpoint is meant. */
const FILLER = new Set(["a", "an", "the", "of", "for", "from", "in", "on", "and", "or", "to", "by", "with", "get", "find", "api", "data", "all", "my", "me", "what", "is"]);

/** Lower-case words without a plural s, so "comments" finds "Comment". */
const words = (text: string) => (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).map((word) => (word.length > 3 ? word.replace(/s$/, "") : word));

const index = endpoints.map((endpoint) => ({
  endpoint,
  name: new Set(words(`${endpoint.name.replace(/_/g, " ")} ${endpoint.group.replace(/_/g, " ")} ${endpoint.title} ${endpoint.path}`)),
  description: new Set(words(endpoint.description)),
}));

/** Endpoints for a few words: a word in the name counts more than one in the description, and rare words more than common ones. */
export function findEndpoints(query: string): Endpoint[] {
  const asked = [...new Set(words(query))].filter((word) => !FILLER.has(word));
  const scores = index.map(() => 0);
  for (const word of asked) {
    const hits = index.map((entry) => (entry.name.has(word) ? 3 : entry.description.has(word) ? 1 : 0));
    const found = hits.filter(Boolean).length;
    if (found > 0) hits.forEach((hit, i) => (scores[i] += hit * Math.log(1 + endpoints.length / found)));
  }
  return index
    .map(({ endpoint }, i) => ({ endpoint, score: scores[i] }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || a.endpoint.name.length - b.endpoint.name.length)
    .map(({ endpoint }) => endpoint);
}

/** What an endpoint returns, in one sentence. */
export const firstSentence = (text: string) => text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text;
