// Run: npm test   (after npm run build)
//
// The key and the address of a request: what a damaged key gives, that no message repeats a key, and that a redirect is
// not followed. Uses callEndpoint directly, and the real server and command line for what a person sees.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";

import { callEndpoint } from "../dist/call.js";
import { endpoints } from "../dist/endpoints.generated.js";

const KEY = "sr_live_not-a-real-key-0123456789"; // made up
const credits = endpoints.find((endpoint) => endpoint.name === "account_credits");
const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${server.address().port}`;
};

const elsewhere = [];
const other = createServer((request, response) => {
  elsewhere.push(request.headers);
  response.end(JSON.stringify({ success: true }));
});
const otherUrl = await listen(other);
const seen = [];
const api = createServer((request, response) => {
  seen.push(request.headers["x-api-key"]);
  if (request.url.startsWith("/moved")) return response.writeHead(Number(request.url.split("/")[2]), { location: `${otherUrl}/v1` }).end();
  if (request.url.startsWith("/echo")) return response.writeHead(400).end(JSON.stringify({ success: false, code: "BAD", message: `No such key: ${request.headers["x-api-key"]}` }));
  if (request.url.startsWith("/long")) return response.writeHead(400).end(JSON.stringify({ success: false, message: "x".repeat(980) + request.headers["x-api-key"] }));
  response.end(JSON.stringify({ success: true }));
});
const url = await listen(api);

let passed = 0;
async function test(name, body) {
  try {
    await body();
    passed++;
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message}`);
    process.exitCode = 1;
  }
}

await test("white space around the key is ignored", async () => {
  for (const key of [`${KEY}\n`, `  ${KEY}\r\n`, `\t${KEY} `]) {
    assert.equal((await callEndpoint(credits, {}, key, url)).ok, true);
    assert.equal(seen.at(-1), KEY);
  }
  assert.match((await callEndpoint(credits, {}, " \n ", url)).text, /is not set/);
});
await test("a key with a line break, a control character, a space or a curly quote inside is refused without repeating it", async () => {
  const before = seen.length;
  for (const broken of ["\n", "\r\n", "\u0000", "\u007f", " ", "\u201d", "\u200b"]) {
    const result = await callEndpoint(credits, {}, `${KEY}${broken}second-half`, url);
    assert.equal(result.ok, false);
    assert.match(result.text, /SCRAPINGRABBIT_API_KEY/);
    assert.ok(!result.text.includes(KEY) && !result.text.includes("second-half"), result.text);
  }
  assert.equal(seen.length, before);
});
await test("no error text holds the key: not the API's own, not the one of fetch", async () => {
  const echoed = await callEndpoint(credits, {}, KEY, `${url}/echo`);
  assert.match(echoed.text, /BAD: No such key: \[key\]/);
  const cut = await callEndpoint(credits, {}, KEY, `${url}/long`);
  assert.ok(!cut.text.includes(KEY.slice(0, 12)), cut.text.slice(-120));
  const real = globalThis.fetch;
  globalThis.fetch = async (_url, { headers }) => {
    throw new TypeError(`Headers.append: "${headers["x-api-key"]}" is an invalid header value.`);
  };
  try {
    const thrown = await callEndpoint(credits, {}, KEY, url);
    assert.equal(thrown.ok, false);
    assert.ok(!thrown.text.includes(KEY), thrown.text);
  } finally {
    globalThis.fetch = real;
  }
});
await test("a redirect is not followed, so the key goes to no other address", async () => {
  for (const status of [301, 302, 303, 307, 308]) {
    const result = await callEndpoint(credits, {}, KEY, `${url}/moved/${status}`);
    assert.equal(result.ok, false, String(status));
    assert.match(result.text, /redirect/);
  }
  assert.equal(elsewhere.length, 0);
});
await test("the command line and the server do not print a damaged key either", () => {
  const env = { ...process.env, SCRAPINGRABBIT_API_URL: url, SCRAPINGRABBIT_API_KEY: `${KEY}\nsecond-half` };
  const cli = spawnSync("node", ["dist/cli.js", "credits", "--verbose"], { env, encoding: "utf8", timeout: 10_000 });
  assert.equal(cli.status, 1);
  const messages = [
    { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "account_credits", arguments: {} } },
  ];
  const server = spawnSync("node", ["dist/index.js"], { env, input: `${messages.map((message) => JSON.stringify(message)).join("\n")}\n`, encoding: "utf8", timeout: 10_000 });
  for (const output of [cli.stdout, cli.stderr, server.stdout, server.stderr]) assert.ok(!output.includes(KEY) && !output.includes("second-half"), output.slice(-300));
  assert.match(server.stdout, /SCRAPINGRABBIT_API_KEY/);
});

api.close();
other.close();
console.log(`key: ${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
