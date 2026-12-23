// Run: npm test   (after npm run build)
//
// End-to-end tests of the `scrapingrabbit` command: each test runs dist/cli.js as a child process against a fake API
// on a local port, with HOME and XDG_CONFIG_HOME pointed at a temp folder so the real config file is never touched.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, existsSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { listen } from "./listen.mjs";

const KEY = "fake-cli-test-key";
const WRONG_KEY = "fake-wrong-key"; // not real keys: the mock server only compares them
const seen = [];
const api = createServer((request, response) => {
  seen.push({ url: request.url, key: request.headers["x-api-key"] });
  response.setHeader("content-type", "application/json");
  if (request.headers["x-api-key"] !== KEY) {
    response.statusCode = 401;
    return response.end(JSON.stringify({ success: false, code: "INVALID_API_KEY", message: "That API key is not valid." }));
  }
  if (request.url.includes("missing")) {
    response.statusCode = 404;
    return response.end(JSON.stringify({ success: false, code: "UPSTREAM_NOT_FOUND", message: "That video is no longer available." }));
  }
  if (request.url.startsWith("/v1/account/credits")) return response.end(JSON.stringify({ success: true, data: { credits: 42, plan: "free" } }));
  response.end(JSON.stringify({ success: true, data: { echo: request.url, domain: { name: "example.com", age: { years: 30 } } } }));
});
const apiUrl = `${await listen(api)}/v1`;

const home = mkdtempSync(join(tmpdir(), "sr-cli-"));
const baseEnv = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, ".config"), SCRAPINGRABBIT_API_URL: apiUrl, SCRAPINGRABBIT_API_KEY: "" };

/** Runs the CLI and resolves with its exit code and both output streams. */
function run(args, { env = {}, input } = {}) {
  return new Promise((resolve) => {
    const child = spawn("node", ["dist/cli.js", ...args], { env: { ...baseEnv, ...env } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

let passed = 0;
async function test(name, body) {
  try {
    await body();
    passed++;
  } catch (error) {
    console.error(`FAIL ${name}: ${error.message.split("\n")[0]}`);
    process.exitCode = 1;
  }
}
const withKey = { env: { SCRAPINGRABBIT_API_KEY: KEY } };

await test("calls an endpoint by tool name with --param value, key in the header only, JSON on stdout", async () => {
  const result = await run(["domain_age_checker", "--domain", "example.com"], withKey);
  assert.equal(result.code, 0, result.stderr);
  const call = seen.at(-1);
  assert.equal(call.url, "/v1/seo/domain-age?domain=example.com");
  assert.equal(call.key, KEY);
  assert.equal(JSON.parse(result.stdout).success, true);
  assert.ok(!result.stdout.includes("\n  "), "compact JSON by default");
});
await test("accepts the API path as the endpoint name, --param=value, and a positional for the one required param", async () => {
  assert.equal((await run(["seo/domain-age", "--domain=example.org"], withKey)).code, 0);
  assert.equal(seen.at(-1).url, "/v1/seo/domain-age?domain=example.org");
  assert.equal((await run(["/seo/domain-age", "example.net"], withKey)).code, 0);
  assert.equal(seen.at(-1).url, "/v1/seo/domain-age?domain=example.net");
});
await test("--pretty indents, --fields picks dot paths", async () => {
  const pretty = await run(["domain_age_checker", "example.com", "--pretty"], withKey);
  assert.ok(pretty.stdout.includes('\n  "success"'));
  const picked = await run(["domain_age_checker", "example.com", "--fields", "data.domain.name,data.domain.age.years,data.nope"], withKey);
  assert.equal(picked.code, 0, picked.stderr);
  assert.deepEqual(JSON.parse(picked.stdout), { "data.domain.name": "example.com", "data.domain.age.years": 30, "data.nope": null });
});
await test("--output writes the JSON to a file and nothing to stdout", async () => {
  const file = join(home, "out.json");
  const result = await run(["domain_age_checker", "example.com", "--output", file], withKey);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, "");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).success, true);
});
await test("unknown parameter is a usage error (exit 2) and calls nothing", async () => {
  const before = seen.length;
  const result = await run(["domain_age_checker", "--domain", "example.com", "--colour", "red"], withKey);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /colour/);
  assert.equal(seen.length, before);
});
await test("unknown endpoint, missing required param and over-long value are usage errors (exit 2)", async () => {
  const before = seen.length;
  assert.equal((await run(["no_such_endpoint"], withKey)).code, 2);
  const missing = await run(["domain_age_checker"], withKey);
  assert.equal(missing.code, 2);
  assert.match(missing.stderr, /--domain/);
  assert.equal((await run(["youtube_transcript", "x".repeat(301)], withKey)).code, 2);
  assert.equal((await run([], withKey)).code, 2);
  assert.equal(seen.length, before);
});
await test("API error exits 1 with the API's code and message on stderr", async () => {
  const result = await run(["youtube_transcript", "https://www.youtube.com/watch?v=missing0000"], withKey);
  assert.equal(result.code, 1);
  assert.match(result.stderr, /UPSTREAM_NOT_FOUND/);
  assert.match(result.stderr, /That video is no longer available\./);
  assert.equal(result.stdout, "");
});
await test("network failure exits 1", async () => {
  const result = await run(["credits"], { env: { SCRAPINGRABBIT_API_KEY: KEY, SCRAPINGRABBIT_API_URL: "http://127.0.0.1:1/v1" } });
  assert.equal(result.code, 1);
  assert.match(result.stderr, /Could not reach/);
});
await test("no key anywhere is a usage error that says how to set one", async () => {
  const result = await run(["credits"]);
  assert.equal(result.code, 2);
  assert.match(result.stderr, /SCRAPINGRABBIT_API_KEY/);
  assert.match(result.stderr, /login/);
});
await test("credits calls /account/credits; --api-key overrides the env", async () => {
  const result = await run(["credits", "--api-key", KEY], { env: { SCRAPINGRABBIT_API_KEY: WRONG_KEY } });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(seen.at(-1).url, "/v1/account/credits");
  assert.equal(JSON.parse(result.stdout).data.credits, 42);
});
await test("list shows every endpoint with its params; per-endpoint --help comes from the catalog", async () => {
  const list = await run(["list"]);
  assert.equal(list.code, 0);
  assert.match(list.stdout, /domain_age_checker/);
  assert.match(list.stdout, /\/seo\/domain-age/);
  assert.match(list.stdout, /--domain/);
  const json = await run(["list", "--json"]);
  assert.ok(JSON.parse(json.stdout).length >= 30);
  const help = await run(["domain_age_checker", "--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /credit/i);
  assert.match(help.stdout, /--domain/);
  assert.match((await run(["--help"])).stdout, /scrapingrabbit list/);
});
await test("find gives a few endpoints for a few words, without a key and without a call", async () => {
  const before = seen.length;
  const found = await run(["find", "tiktok", "comments"]);
  assert.equal(found.code, 0, found.stderr);
  assert.match(found.stdout.split("\n")[0], /^tiktok_comments .*--url <url>/);
  assert.match(found.stdout, /10 credits/);
  assert.ok(found.stdout.length < 4000, `short enough for an agent to read: ${found.stdout.length}`);
  assert.equal((await run(["find", "tiktok comments"])).stdout, found.stdout, "one quoted text or several words");
  const json = JSON.parse((await run(["find", "tiktok", "comments", "--json"])).stdout);
  assert.ok(json.length > 0 && json.length <= 10);
  assert.deepEqual(Object.keys(json[0]), ["name", "path", "credits", "description", "required", "optional"]);
  assert.equal(seen.length, before);
});
await test("find: nothing found is an empty answer, no words is a usage error", async () => {
  const none = await run(["find", "zzqqxx"]);
  assert.equal(none.code, 0);
  assert.equal(none.stdout, "");
  assert.match(none.stderr, /zzqqxx/);
  assert.equal((await run(["find", "zzqqxx", "--json"])).stdout, "[]\n");
  const empty = await run(["find"]);
  assert.equal(empty.code, 2);
  assert.match(empty.stderr, /scrapingrabbit find/);
});
await test("find and list take --json and --pretty only: any other flag is a usage error, not ignored", async () => {
  const file = join(home, "found.json");
  for (const args of [["find", "tiktok", "--output", file], ["find", "tiktok", "--fields", "name"], ["find", "tiktok", "--limit", "3"], ["find", "tiktok", "--verbose"], ["list", "--output", file], ["list", "--fields", "name"], ["list", "tiktok"]]) {
    const result = await run(args);
    assert.equal(result.code, 2, args.join(" "));
    assert.equal(result.stdout, "", args.join(" "));
    assert.match(result.stderr, /--json|scrapingrabbit find tiktok/, args.join(" "));
  }
  assert.ok(!existsSync(file));
  assert.equal((await run(["find", "tiktok", "comments", "--json", "--pretty"])).code, 0);
});
await test("find repeats at most a short piece of what was asked", async () => {
  const none = await run(["find", "zzqqxx ".repeat(5000)]);
  assert.equal(none.code, 0);
  assert.ok(none.stderr.length < 400, `${none.stderr.length} characters`);
});
await test("a sample key or a damaged key is refused in the words of a command line, and nothing is sent", async () => {
  const before = seen.length;
  for (const key of ["YOUR_API_KEY", "sr_live_your_key", "${SCRAPINGRABBIT_API_KEY}", "fake key with spaces"]) {
    const result = await run(["credits"], { env: { SCRAPINGRABBIT_API_KEY: key } });
    assert.equal(result.code, 1, key);
    assert.match(result.stderr, /sr_live_/, key);
    assert.doesNotMatch(result.stderr, /restart the app|this server/, key);
    const login = await run(["login", "--api-key", key]);
    assert.equal(login.code, 1, key);
    assert.match(login.stderr, /^Key not saved: The API key/, key);
    assert.doesNotMatch(login.stderr, /restart the app|this server/, key);
  }
  assert.equal(seen.length, before);
});
await test("an unknown endpoint points to find", async () => {
  assert.match((await run(["tiktok_coments"])).stderr, /scrapingrabbit find/);
});
await test("login verifies the key, saves it with 0600 perms, and later calls use it", async () => {
  const result = await run(["login"], { input: `${KEY}\n` });
  assert.equal(result.code, 0, result.stderr);
  const file = join(home, ".config", "scrapingrabbit", "config.json");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(statSync(join(home, ".config", "scrapingrabbit")).mode & 0o777, 0o700);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).apiKey, KEY);
  assert.ok(!(result.stdout + result.stderr).includes(KEY), "login must not echo the key");
  const credits = await run(["credits"]);
  assert.equal(credits.code, 0, credits.stderr);
  assert.equal(seen.at(-1).key, KEY);
});
await test("login refuses a key the API rejects and saves nothing", async () => {
  const other = mkdtempSync(join(tmpdir(), "sr-cli-"));
  const result = await run(["login", "--api-key", "fake-bad-key"], { env: { HOME: other, XDG_CONFIG_HOME: join(other, ".config") } });
  assert.equal(result.code, 1);
  assert.ok(!existsSync(join(other, ".config", "scrapingrabbit", "config.json")));
  assert.ok(!result.stderr.includes("fake-bad-key"));
  rmSync(other, { recursive: true, force: true });
});
await test("the key never appears in --verbose output or error output", async () => {
  const ok = await run(["domain_age_checker", "example.com", "--verbose"], withKey);
  assert.equal(ok.code, 0);
  assert.ok(ok.stderr.includes(`GET ${apiUrl}/seo/domain-age?domain=example.com`), ok.stderr);
  const bad = await run(["domain_age_checker", "example.com", "--verbose", "--api-key", "fake-bad-key"]);
  assert.equal(bad.code, 1);
  assert.match(bad.stderr, /INVALID_API_KEY/);
  for (const output of [ok.stdout, ok.stderr, bad.stdout, bad.stderr]) {
    assert.ok(!output.includes(KEY) && !output.includes("fake-bad-key"), "key leaked");
  }
});

api.close();
rmSync(home, { recursive: true, force: true });
console.log(`cli: ${passed} passed${process.exitCode ? ", some FAILED" : ""}`);
