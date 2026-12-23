// Run: npm test   (after npm run build)
//
// An end-to-end test of the real server: it starts dist/index.js over stdio, talks to it with the MCP client, and points
// it at a fake API on a local port. Checks the tool list, that the key goes in the header (never the URL), that the
// parameters reach the API, and that the three failure shapes (no key, API refusal, network down) come back as errors.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const seen = [];
const api = createServer((request, response) => {
  seen.push({ url: request.url, key: request.headers["x-api-key"] });
  response.setHeader("content-type", "application/json");
  if (request.url.includes("missing")) {
    response.statusCode = 404;
    return response.end(JSON.stringify({ success: false, code: "UPSTREAM_NOT_FOUND", message: "That video is no longer available." }));
  }
  response.end(JSON.stringify({ success: true, data: { echo: request.url } }));
});
await new Promise((resolve) => api.listen(4021, "127.0.0.1", resolve));

let passed = 0;
async function connect(env) {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js"], env: { ...process.env, ...env } }));
  return client;
}
async function test(name, body) {
  try {
    await body();
    passed++;
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message.split("\n")[0]}`);
    process.exitCode = 1;
  }
}

// Not a real key: the mock server above only checks that it is passed through.
const FAKE_KEY = "fake-test-key";
const withKey = await connect({ SCRAPINGRABBIT_API_KEY: FAKE_KEY, SCRAPINGRABBIT_API_URL: "http://127.0.0.1:4021/v1" });
const withoutKey = await connect({ SCRAPINGRABBIT_API_KEY: "", SCRAPINGRABBIT_API_URL: "http://127.0.0.1:4021/v1" });
const noNetwork = await connect({ SCRAPINGRABBIT_API_KEY: FAKE_KEY, SCRAPINGRABBIT_API_URL: "http://127.0.0.1:1/v1" });
const text = (result) => result.content[0].text;

await test("lists one tool per endpoint, all read-only, with credit costs in the description", async () => {
  const { tools } = await withKey.listTools();
  assert.ok(tools.length >= 30, `only ${tools.length} tools`);
  const transcript = tools.find((tool) => tool.name === "youtube_transcript");
  assert.ok(transcript, "youtube_transcript exists");
  assert.equal(transcript.annotations.readOnlyHint, true);
  assert.match(transcript.description, /credit/i);
  assert.deepEqual(transcript.inputSchema.required, ["url"]);
});
await test("a call sends the key in the header and the parameters in the query", async () => {
  const result = await withKey.callTool({ name: "youtube_transcript", arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  assert.ok(!result.isError);
  const call = seen.at(-1);
  assert.equal(call.key, FAKE_KEY);
  assert.ok(call.url.startsWith("/v1/youtube/transcript?url=https%3A%2F%2Fwww.youtube.com"), call.url);
  assert.ok(!call.url.includes(FAKE_KEY), "the key must never be in the URL");
  assert.equal(JSON.parse(text(result)).success, true);
});
await test("a refusal from the API is an error that carries the code and says it was not charged", async () => {
  const result = await withKey.callTool({ name: "youtube_transcript", arguments: { url: "https://www.youtube.com/watch?v=missing0000" } });
  assert.equal(result.isError, true);
  assert.match(text(result), /UPSTREAM_NOT_FOUND/);
  assert.match(text(result), /not charged/);
});
await test("with no key set, the tool explains how to get one and calls nothing", async () => {
  const before = seen.length;
  const result = await withoutKey.callTool({ name: "youtube_transcript", arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  assert.equal(result.isError, true);
  assert.match(text(result), /SCRAPINGRABBIT_API_KEY/);
  assert.equal(seen.length, before);
});
await test("with the sample key, or a variable the app did not fill in, the tool says so and calls nothing", async () => {
  const before = seen.length;
  for (const key of ["YOUR_API_KEY", "sr_live_your_key", "${SCRAPINGRABBIT_API_KEY}", "$SCRAPINGRABBIT_API_KEY", "{env:SCRAPINGRABBIT_API_KEY}"]) {
    const client = await connect({ SCRAPINGRABBIT_API_KEY: key, SCRAPINGRABBIT_API_URL: "http://127.0.0.1:4021/v1" });
    const result = await client.callTool({ name: "youtube_transcript", arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
    await client.close();
    assert.equal(result.isError, true, key);
    assert.match(text(result), /still holds the sample text/, key);
  }
  assert.equal(seen.length, before);
});
await test("a network failure is an error, not a crash, and the server keeps working", async () => {
  const result = await noNetwork.callTool({ name: "youtube_transcript", arguments: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } });
  assert.equal(result.isError, true);
  assert.match(text(result), /Could not reach/);
  assert.ok((await noNetwork.listTools()).tools.length > 0);
});
await test("an over-long parameter is refused by the schema before any call", async () => {
  const before = seen.length;
  const result = await withKey.callTool({ name: "youtube_transcript", arguments: { url: "x".repeat(301) } }).catch((error) => ({ isError: true, content: [{ text: String(error.message) }] }));
  assert.equal(result.isError, true);
  assert.equal(seen.length, before);
});

await test("starts when launched through a symlink, which is how npm starts an installed bin", async () => {
  const dir = mkdtempSync(join(tmpdir(), "sr-mcp-"));
  const link = join(dir, "scrapingrabbit-mcp");
  symlinkSync(resolve("dist/index.js"), link);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: "node", args: [link], env: { ...process.env, SCRAPINGRABBIT_API_KEY: "" } }));
  assert.ok((await client.listTools()).tools.length >= 30);
  await client.close();
  rmSync(dir, { recursive: true, force: true });
});

await test("the call timeout outlasts the slowest gateway route (70 s), so the API's own 504 (not charged) arrives first", async () => {
  const { CALL_TIMEOUT_MS } = await import("../dist/call.js");
  assert.ok(CALL_TIMEOUT_MS > 70_000, `CALL_TIMEOUT_MS is ${CALL_TIMEOUT_MS}`);
});

await test(".mcp.json (read by Claude Code and directories) and mcp.json (Cursor) start the published server and hold no key", () => {
  const configs = [".mcp.json", "mcp.json"].map((file) => JSON.parse(readFileSync(file, "utf8")));
  assert.deepEqual(configs[0], configs[1], "the two files must stay the same");
  const { name } = JSON.parse(readFileSync("package.json", "utf8"));
  assert.deepEqual(configs[0].mcpServers.scrapingrabbit, {
    command: "npx",
    // Inside this repo npx takes the bare name, and the version in package.json, to mean this folder. A fresh clone then
    // fails with exit 127, and a built one runs its own code with the user's key. A tag always comes from npm.
    args: ["-y", `${name}@latest`],
    env: { SCRAPINGRABBIT_API_KEY: "${SCRAPINGRABBIT_API_KEY}" },
  });
});

for (const client of [withKey, withoutKey, noNetwork]) await client.close();
api.close();
console.log(`${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
