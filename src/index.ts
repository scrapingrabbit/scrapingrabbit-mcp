#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { DEFAULT_API_URL, callEndpoint } from "./call.js";
import { type Endpoint, endpoints } from "./endpoints.generated.js";
import { version } from "./version.js";

/** The tool's input shape, built from the endpoint's own parameter list (all parameters are short strings). */
function inputShape(endpoint: Endpoint) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const param of endpoint.params) {
    let field = z.string().describe(param.description);
    if (param.maxLength) field = (field as z.ZodString).max(param.maxLength);
    if (param.pattern) field = (field as z.ZodString).regex(new RegExp(param.pattern));
    shape[param.name] = param.required ? field : field.optional();
  }
  return shape;
}

export function buildServer(apiKey = process.env.SCRAPINGRABBIT_API_KEY, baseUrl = process.env.SCRAPINGRABBIT_API_URL ?? DEFAULT_API_URL) {
  const server = new McpServer({ name: "scrapingrabbit", version });
  for (const endpoint of endpoints) {
    server.registerTool(
      endpoint.name,
      {
        title: endpoint.title,
        // The API's own description already says what the call costs.
        description: endpoint.description,
        inputSchema: inputShape(endpoint),
        annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: true },
      },
      async (args: Record<string, unknown>) => {
        const result = await callEndpoint(endpoint, args, apiKey, baseUrl);
        // The note is a block of its own, so the first one stays plain JSON.
        const texts = result.note ? [result.text, result.note] : [result.text];
        return { content: texts.map((text) => ({ type: "text" as const, text })), isError: !result.ok };
      },
    );
  }
  return server;
}

// Run as a program (not when imported): serve over stdio. npm starts a bin through a symlink, so compare real paths;
// comparing the raw argv path would silently never start the server when installed.
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await buildServer().connect(new StdioServerTransport());
}
