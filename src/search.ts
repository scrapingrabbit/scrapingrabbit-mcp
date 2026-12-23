import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

import { type Endpoint, endpoints } from "./endpoints.generated.js";
import { groups } from "./select.js";

const MAX_RESULTS = 10;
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

const firstSentence = (text: string) => text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text;
const text = (value: unknown) => ({ content: [{ type: "text" as const, text: typeof value === "string" ? value : JSON.stringify(value) }] });
const failure = (message: string) => ({ ...text(message), isError: true });
const byName = new Map(endpoints.map((endpoint) => [endpoint.name, endpoint]));
const unknownEndpoint = (name: string) => failure(`Unknown endpoint: ${name}. Nothing was called. Use find_endpoints to get the exact name.`);

/** What is wrong with the arguments, or null. The rules are the ones of the endpoint's own tool, and unknown names are refused too: a misspelled parameter would be a paid call with the wrong answer. */
function problemWith(shape: Record<string, z.ZodTypeAny>, args: Record<string, unknown>): string | null {
  const checked = z.strictObject(shape).safeParse(args);
  if (checked.success) return null;
  return checked.error.issues.map((issue) => `${issue.path.length > 0 ? `${issue.path.join(".")}: ` : ""}${issue.message}`).join("; ");
}

type Call = (endpoint: Endpoint, args: Record<string, unknown>) => Promise<{ content: { type: "text"; text: string }[]; isError: boolean }>;

/** Three tools that reach every endpoint: find one, read its parameters, call it. */
export function registerSearchTools(server: McpServer, inputShape: (endpoint: Endpoint) => Record<string, z.ZodTypeAny>, call: Call) {
  const annotations = { readOnlyHint: true, idempotentHint: true, openWorldHint: true };
  const name = z.string().max(100).describe("The endpoint's name from find_endpoints, for example youtube_transcript.");

  server.registerTool(
    "find_endpoints",
    {
      title: "Find ScrapingRabbit endpoints",
      description: `Search the ${endpoints.length} read-only endpoints of the ScrapingRabbit web data API by a few words. Returns up to ${MAX_RESULTS} names with what they return and what they cost. Free. Then read the parameters with describe_endpoint and call it with call_endpoint. Areas: ${groups.join(", ")}.`,
      inputSchema: { query: z.string().max(200).describe('A site and what you want from it, for example "tiktok comments".') },
      annotations: { ...annotations, openWorldHint: false },
    },
    async ({ query }) => {
      const found = findEndpoints(query);
      if (found.length === 0) return text(`No endpoint matches "${query}". Try the name of a site, or one of these areas: ${groups.join(", ")}.`);
      return text({
        matches: found.length,
        endpoints: found.slice(0, MAX_RESULTS).map((endpoint) => ({ name: endpoint.name, group: endpoint.group, credits: endpoint.credits, returns: firstSentence(endpoint.description) })),
      });
    },
  );

  server.registerTool(
    "describe_endpoint",
    {
      title: "Show an endpoint's parameters",
      description: "The full description, the cost and the parameters of one endpoint. Free. Read this before call_endpoint.",
      inputSchema: { name },
      annotations: { ...annotations, openWorldHint: false },
    },
    async ({ name }) => {
      const endpoint = byName.get(name);
      if (!endpoint) return unknownEndpoint(name);
      const parameters = endpoint.params.map(({ name, required, description, maxLength, pattern }) => ({ name, required, description, maxLength: maxLength ?? undefined, pattern: pattern ?? undefined }));
      return text({ name: endpoint.name, title: endpoint.title, credits: endpoint.credits, description: endpoint.description, parameters });
    },
  );

  server.registerTool(
    "call_endpoint",
    {
      title: "Call an endpoint",
      description: "Call one endpoint and get its JSON answer. A successful call costs the credits that describe_endpoint shows; a failed call is free. Every endpoint only reads public data.",
      inputSchema: {
        name,
        arguments: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional().describe('The parameters from describe_endpoint, for example {"url": "https://www.youtube.com/watch?v=dQw4w9WgXcQ"}.'),
      },
      annotations,
    },
    async ({ name, arguments: given = {} }) => {
      const endpoint = byName.get(name);
      if (!endpoint) return unknownEndpoint(name);
      // Every parameter is a text in the URL, so 2 and "2" are the same.
      const args = Object.fromEntries(Object.entries(given).map(([key, value]) => [key, String(value)]));
      const problem = problemWith(inputShape(endpoint), args);
      if (problem) {
        const allowed = endpoint.params.map((param) => (param.required ? `${param.name} (required)` : param.name)).join(", ") || "none";
        return failure(`Wrong arguments for ${name}: ${problem}. Nothing was called. Parameters: ${allowed}.`);
      }
      return call(endpoint, args);
    },
  );
}
