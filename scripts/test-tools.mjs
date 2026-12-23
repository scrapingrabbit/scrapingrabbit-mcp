// Run: npm test   (after npm run build)
//
// SCRAPINGRABBIT_TOOLS and --tools: starts the real server (dist/index.js) over stdio in each mode against a fake API on
// a local port, and checks the tool list, the refusals, and calls through the three search tools.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

import { MAX_RESPONSE_CHARS } from "../dist/call.js";
import { endpoints } from "../dist/endpoints.generated.js";
import { findEndpoints } from "../dist/search.js";
import { ALL, SEARCH, groups } from "../dist/select.js";

const KEY = "fake-tools-test-key"; // not a real key
const VIDEO = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";
const SEARCH_TOOLS = ["call_endpoint", "describe_endpoint", "find_endpoints"];
const seen = [];
const api = createServer((request, response) => {
  seen.push({ url: new URL(request.url, "http://localhost"), key: request.headers["x-api-key"] });
  response.setHeader("content-type", "application/json");
  if (request.url.includes("missing")) {
    response.statusCode = 404;
    return response.end(JSON.stringify({ success: false, code: "UPSTREAM_NOT_FOUND", message: "That video is no longer available." }));
  }
  const items = request.url.includes("long") ? Array.from({ length: 2_000 }, (_, i) => ({ i, text: "x".repeat(100) })) : [];
  response.end(JSON.stringify({ success: true, data: { items } }));
});
await new Promise((resolve) => api.listen(4023, "127.0.0.1", resolve));

const envFor = (tools) => {
  const env = { ...process.env, SCRAPINGRABBIT_API_KEY: KEY, SCRAPINGRABBIT_API_URL: "http://127.0.0.1:4023/v1", SCRAPINGRABBIT_TOOLS: tools };
  if (tools === undefined) delete env.SCRAPINGRABBIT_TOOLS;
  return env;
};
async function connect(tools, args = []) {
  const client = new Client({ name: "test", version: "0" });
  await client.connect(new StdioClientTransport({ command: "node", args: ["dist/index.js", ...args], env: envFor(tools) }));
  return client;
}
async function listed(tools, args) {
  const client = await connect(tools, args);
  const { tools: list } = await client.listTools();
  await client.close();
  return list.map((tool) => tool.name).sort();
}
const inGroup = (...names) => endpoints.filter((endpoint) => names.includes(endpoint.group)).map((endpoint) => endpoint.name);
const everything = endpoints.map((endpoint) => endpoint.name).sort();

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

await test("not set, blank and all list every tool, and no search tool", async () => {
  for (const setting of [undefined, "", "  ", "all"]) assert.deepEqual(await listed(setting), everything, String(setting));
});
await test("a group lists its own tools only, and groups and single tools add up", async () => {
  assert.ok(inGroup("tiktok").length > 5);
  assert.deepEqual(await listed("tiktok"), inGroup("tiktok").sort());
  assert.deepEqual(await listed("tiktok, youtube,google_maps_business_search,tiktok"), [...inGroup("tiktok", "youtube"), "google_maps_business_search"].sort());
  assert.deepEqual(await listed("X (Twitter),domain-age-checker"), [...inGroup("x_twitter"), "domain_age_checker"].sort(), "names as the website writes them");
});
await test("--tools works in both spellings and wins over the variable", async () => {
  assert.deepEqual(await listed("youtube", ["--tools", "tiktok"]), inGroup("tiktok").sort());
  assert.deepEqual(await listed("youtube", ["--tools=tiktok"]), inGroup("tiktok").sort());
  assert.deepEqual(await listed("nonsense", ["--tools", "all"]), everything);
  assert.deepEqual(await listed("tiktok", ["--something-else"]), inGroup("tiktok").sort(), "other arguments are ignored, as before");
});
await test("every group and tool name in the generated list is accepted, and none is one of our own words", async () => {
  assert.deepEqual(await listed(groups.join(",")), everything);
  for (const word of [ALL, SEARCH]) assert.ok(!groups.includes(word) && !everything.includes(word), word);
  for (const name of SEARCH_TOOLS) assert.ok(!everything.includes(name), name);
});
await test("an unknown name stops the server: exit 2, the reason and the possible names on stderr, nothing on stdout", () => {
  const start = (setting, args = []) => spawnSync("node", ["dist/index.js", ...args], { env: envFor(setting), input: "", encoding: "utf8", timeout: 10_000 });
  const typo = start("tiktok,google_maps_search");
  assert.equal(typo.status, 2);
  assert.equal(typo.stdout, "");
  assert.match(typo.stderr, /did not start.*Unknown tools: "google_maps_search"/);
  assert.match(typo.stderr, /similar name: google_maps_business_search\./);
  for (const group of groups) assert.ok(typo.stderr.includes(group), group);
  assert.ok(!typo.stderr.includes(KEY));
  for (const setting of [",", "${SCRAPINGRABBIT_TOOLS}", "search,nope"]) assert.equal(start(setting).status, 2, setting);
  for (const args of [["--tools"], ["--tools="], ["--tools", "--other"]]) {
    const result = start(undefined, args);
    assert.equal(result.status, 2, args.join(" "));
    assert.match(result.stderr, /--tools needs a value/);
  }
});

const client = await connect("search");
const call = async (name, args) => {
  const result = await client.callTool({ name, arguments: args });
  return { isError: Boolean(result.isError), text: result.content[0].text, note: result.content[1]?.text };
};
await test("search mode lists three read-only tools, and other names can be added to them", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), SEARCH_TOOLS);
  for (const tool of tools) assert.equal(tool.annotations.readOnlyHint, true, tool.name);
  assert.deepEqual(await listed("search,tiktok"), [...SEARCH_TOOLS, ...inGroup("tiktok")].sort());
});
await test("find, describe, call: the way to a real request, with the key in the header only", async () => {
  const found = JSON.parse((await call("find_endpoints", { query: "youtube transcript" })).text);
  assert.equal(found.endpoints[0].name, "youtube_transcript");
  assert.ok(found.endpoints.length <= 10 && found.matches >= found.endpoints.length);
  const shown = JSON.parse((await call("describe_endpoint", { name: "youtube_transcript" })).text);
  assert.ok(shown.parameters.find((param) => param.name === "url").required);
  assert.match(shown.description, /credit/);
  assert.equal(seen.length, 0, "finding and describing call nothing");
  const answer = await call("call_endpoint", { name: "youtube_transcript", arguments: { url: VIDEO } });
  assert.equal(answer.isError, false);
  assert.equal(JSON.parse(answer.text).success, true);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url.pathname, "/v1/youtube/transcript");
  assert.equal(seen[0].url.searchParams.get("url"), VIDEO);
  assert.equal(seen[0].key, KEY);
  assert.ok(!seen[0].url.href.includes(KEY));
});
await test("numbers are sent as text, an endpoint without parameters needs no arguments", async () => {
  await call("call_endpoint", { name: "airbnb_search", arguments: { location: "Berlin", adults: 2 } });
  assert.equal(seen.at(-1).url.searchParams.get("adults"), "2");
  assert.equal((await call("call_endpoint", { name: "account_credits" })).isError, false);
});
await test("wrong arguments are refused before any call, with the parameters that exist", async () => {
  const before = seen.length;
  for (const [name, args, reason] of [
    ["youtube_transcript", {}, /url: /],
    ["youtube_transcript", { url: "x".repeat(301) }, /url: /],
    ["youtube_transcript", { url: VIDEO, langauge: "de" }, /langauge/],
    ["airbnb_listing", { listing_id: "abc" }, /listing_id: /],
    ["no_such_endpoint", {}, /Unknown endpoint: no_such_endpoint/],
  ]) {
    const answer = await call("call_endpoint", { name, arguments: args });
    assert.equal(answer.isError, true, name);
    assert.match(answer.text, reason);
    assert.match(answer.text, /Nothing was called/);
  }
  assert.match((await call("call_endpoint", { name: "youtube_transcript", arguments: {} })).text, /url \(required\)/);
  assert.equal(seen.length, before);
});
await test("a number that lost digits is refused, because the call would be about another video", async () => {
  const before = seen.length;
  // JSON.parse has already made ...124000 of the first one, so it cannot be repaired, only refused.
  for (const id of [7391234567890123456, -9007199254740993, 1e21]) {
    const answer = await call("call_endpoint", { name: "tiktok_comments", arguments: { video_id: id } });
    assert.equal(answer.isError, true, String(id));
    assert.match(answer.text, /video_id.*in quotes.*Nothing was called/);
  }
  assert.equal(seen.length, before);
  await call("call_endpoint", { name: "tiktok_comments", arguments: { video_id: "7391234567890123456" } });
  assert.equal(seen.at(-1).url.searchParams.get("video_id"), "7391234567890123456");
});
await test("parameters outside of arguments are refused, not dropped", async () => {
  const before = seen.length;
  for (const input of [
    { name: "github_trending", language: "python" },
    { name: "github_trending", parameters: { language: "python" } },
    { name: "youtube_transcript", arguments: { url: VIDEO }, language: "de" },
  ]) {
    const answer = await call("call_endpoint", input);
    assert.equal(answer.isError, true, JSON.stringify(input));
    assert.match(answer.text, /belong in "arguments"/);
  }
  assert.equal(seen.length, before);
});
await test("a refusal stays short, whatever was sent", async () => {
  const long = "x".repeat(500_000);
  for (const input of [{ name: "youtube_transcript", arguments: { [long]: "1" } }, { name: "youtube_transcript", [long]: "1" }, { name: long }]) {
    const answer = await call("call_endpoint", input);
    assert.equal(answer.isError, true);
    assert.ok(answer.text.length < 2_000, `${answer.text.length} characters`);
  }
});
await test("the Gemini CLI extension starts with the three search tools", async () => {
  const { env } = JSON.parse(readFileSync("gemini-extension.json", "utf8")).mcpServers.scrapingrabbit;
  assert.deepEqual(await listed(env.SCRAPINGRABBIT_TOOLS), SEARCH_TOOLS);
});
await test("a refusal and a long answer look the same as from the endpoint's own tool", async () => {
  const direct = await connect("youtube_transcript");
  for (const id of ["missing0000", "long0000000"]) {
    const args = { url: `https://www.youtube.com/watch?v=${id}` };
    const own = await direct.callTool({ name: "youtube_transcript", arguments: args });
    const viaSearch = await client.callTool({ name: "call_endpoint", arguments: { name: "youtube_transcript", arguments: args } });
    assert.deepEqual(viaSearch, own);
    if (id.startsWith("missing")) assert.match(own.content[0].text, /UPSTREAM_NOT_FOUND.*not charged/);
    else assert.ok(own.content[0].text.length <= MAX_RESPONSE_CHARS && own.content[1].text.includes("Shortened"));
  }
  await direct.close();
});
await test("the search finds the endpoint people mean, and says so when there is none", async () => {
  for (const [query, name] of Object.entries({
    "tiktok comments": "tiktok_comment",
    "google maps reviews": "google_maps_reviews",
    "how old is a domain": "domain_age_checker",
    "linkedin jobs": "linkedin_jobs",
    "verify an email address": "email_verifier",
    "airbnb reviews": "airbnb_reviews",
    "my credit balance": "account_credits",
  }))
    assert.ok(findEndpoints(query).slice(0, 3).some((endpoint) => endpoint.name.startsWith(name)), `${query}: ${findEndpoints(query).slice(0, 3).map((endpoint) => endpoint.name)}`);
  for (const query of ["", "the of", "qwertyuiop"]) assert.match((await call("find_endpoints", { query })).text, /No endpoint matches.*youtube/);
});

await client.close();
api.close();
console.log(`tools: ${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
