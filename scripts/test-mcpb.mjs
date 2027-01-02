// Run: npm run test:mcpb   (after npm run build:mcpb)
//
// Unpacks scrapingrabbit.mcpb and starts the server the way Claude Desktop does: the manifest's command, with the user's
// settings put in. Nothing outside the file may be needed, so it runs from a folder without our packages.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { listen } from "./listen.mjs";

const KEY = "sr_live_not-a-real-key-0123456789"; // made up
const file = fileURLToPath(new URL("../scrapingrabbit.mcpb", import.meta.url));
const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
const folder = mkdtempSync(join(tmpdir(), "scrapingrabbit-mcpb-test-"));
const keys = [];
const api = createServer((request, response) => {
  keys.push(request.headers["x-api-key"]);
  response.end(JSON.stringify({ success: true, data: { credits: 1000 } }));
});
const url = await listen(api);

async function toolsWith(settings) {
  const { mcp_config } = manifest.server;
  const fill = (text) => text.replaceAll("${__dirname}", folder).replace(/\$\{user_config\.(\w+)\}/g, (_, name) => settings[name] ?? manifest.user_config[name].default ?? "");
  const env = Object.fromEntries(Object.entries(mcp_config.env).map(([name, value]) => [name, fill(value)]));
  const transport = new StdioClientTransport({ command: process.execPath, args: mcp_config.args.map(fill), cwd: folder, env: { PATH: process.env.PATH, SCRAPINGRABBIT_API_URL: url, ...env } });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  return { client, names: (await client.listTools()).tools.map((tool) => tool.name) };
}

let manifest;
try {
  execFileSync("unzip", ["-q", file, "-d", folder]);
  manifest = JSON.parse(readFileSync(join(folder, "manifest.json"), "utf8"));
  assert.equal(manifest.version, version);
  assert.equal(manifest.user_config.api_key.sensitive, true, "the key must go to the secure storage");

  const usual = await toolsWith({ api_key: KEY });
  assert.deepEqual(usual.names.toSorted(), ["call_endpoint", "describe_endpoint", "find_endpoints"]);
  const found = await usual.client.callTool({ name: "call_endpoint", arguments: { name: "account_credits" } });
  assert.ok(!found.isError, JSON.stringify(found));
  assert.deepEqual(keys, [KEY], "the typed key reaches the API");
  await usual.client.close();

  const chosen = await toolsWith({ api_key: KEY, tools: "youtube" });
  assert.ok(chosen.names.length > 3 && chosen.names.every((name) => name.startsWith("youtube")), chosen.names.join());
  await chosen.client.close();
  console.log("ok: the extension file starts and uses the typed key");
} finally {
  rmSync(folder, { recursive: true, force: true });
  api.close();
}
