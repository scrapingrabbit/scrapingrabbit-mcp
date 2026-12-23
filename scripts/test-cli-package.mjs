// Run: npm run test:cli-package   (after npm run build)
//
// The npm package `scrapingrabbit-cli` as a user gets it: built, packed, installed into an empty folder and run from
// there. An install that pulls in any other package, or a file missing from the tarball, fails here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { build, importsOf } from "./build-cli-package.mjs";

const run = (command, args, options = {}) => execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options });
const { version } = JSON.parse(readFileSync("package.json", "utf8"));

// The scanner reads code, not data: an endpoint parameter named "from" must not look like an import, and an import
// that only runs later (import("...")) must not be left out of the package.
assert.deepEqual(
  importsOf('import { a,\n  b } from "./x.js";\nexport * from "./y.js";\nimport "./side.js";\nimport q from \'node:fs\';\nconst data = [{ "name": "from", "text": ";\\nimport z from \\"./no.js\\"" }];\nconst later = await import("./later.js");'),
  ["./x.js", "./y.js", "./side.js", "node:fs", "./later.js"],
);

build();
const folder = mkdtempSync(join(tmpdir(), "sr-cli-package-"));
try {
  const [{ filename }] = JSON.parse(run("npm", ["pack", "--json", "--pack-destination", folder], { cwd: "cli/package" }));
  run("npm", ["init", "-y"], { cwd: folder });
  run("npm", ["install", "--offline", "--no-audit", "--no-fund", join(folder, filename)], { cwd: folder });

  assert.deepEqual(readdirSync(join(folder, "node_modules")).filter((name) => !name.startsWith(".")), ["scrapingrabbit-cli"], "installs nothing else");
  const manifest = JSON.parse(readFileSync(join(folder, "node_modules", "scrapingrabbit-cli", "package.json"), "utf8"));
  assert.equal(manifest.dependencies, undefined);
  assert.equal(manifest.version, version, "same version as the MCP package");

  const env = { ...process.env, HOME: folder, XDG_CONFIG_HOME: join(folder, ".config"), SCRAPINGRABBIT_API_KEY: "" };
  for (const command of ["scrapingrabbit", "scrapingrabbit-cli"]) {
    const bin = join(folder, "node_modules", ".bin", command);
    assert.equal(run(bin, ["--version"], { env }).trim(), version);
    assert.match(run(bin, ["find", "youtube", "transcript"], { env }), /^youtube_transcript --url <url>/);
  }
  // npx runs the command named like the package: `npx scrapingrabbit-cli find ...` must work.
  assert.match(run("npx", ["--offline", "scrapingrabbit-cli", "youtube_transcript", "--help"], { cwd: folder, env }), /GET \/youtube\/transcript/);
  console.log("cli package: installs alone and runs");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
