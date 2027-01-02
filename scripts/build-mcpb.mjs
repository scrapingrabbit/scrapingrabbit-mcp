// Run: npm run build:mcpb   (after npm run build)
//
// Makes scrapingrabbit.mcpb, the extension file for Claude Desktop: a double-click installs the server. Claude brings its
// own Node.js and keeps the API key in its secure storage, so nobody edits a config file or saves the key as plain text.
// The file is a zip with manifest.json, the built server and the packages it needs.
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MCPB = "@anthropic-ai/mcpb@2.1.2";
const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const out = resolve(process.argv[2] ?? join(root, "scrapingrabbit.mcpb"));

const manifest = {
  manifest_version: "0.3",
  name: "scrapingrabbit",
  display_name: "ScrapingRabbit",
  version: pkg.version,
  description: "Live web data for Claude: YouTube transcripts, TikTok, Instagram, LinkedIn, Amazon, Google search, Google Maps and more.",
  author: { name: "ScrapingRabbit", email: "hello@scrapingrabbit.com", url: "https://scrapingrabbit.com" },
  repository: { type: "git", url: pkg.repository.url.replace(/^git\+/, "") },
  homepage: pkg.homepage,
  documentation: pkg.homepage,
  support: pkg.bugs.url,
  icon: "icon.png",
  server: {
    type: "node",
    entry_point: "dist/index.js",
    mcp_config: {
      command: "node",
      args: ["${__dirname}/dist/index.js"],
      env: { SCRAPINGRABBIT_API_KEY: "${user_config.api_key}", SCRAPINGRABBIT_TOOLS: "${user_config.tools}" },
    },
  },
  // Which tools there are depends on the setting below.
  tools_generated: true,
  keywords: pkg.keywords,
  license: pkg.license,
  privacy_policies: ["https://scrapingrabbit.com/privacy"],
  compatibility: { platforms: ["darwin", "win32", "linux"], runtimes: { node: pkg.engines.node } },
  user_config: {
    api_key: {
      type: "string",
      title: "API key",
      description: "Get a free key at scrapingrabbit.com/login: 1,000 credits, no card.",
      sensitive: true,
      required: true,
    },
    tools: {
      type: "string",
      title: "Tools to load",
      description: 'Leave "search" to reach every endpoint through three small tools. Or name platforms, for example: youtube,tiktok',
      default: "search",
      required: false,
    },
  },
};

const stage = mkdtempSync(join(tmpdir(), "scrapingrabbit-mcpb-"));
try {
  for (const name of ["dist", "package.json", "package-lock.json", "LICENSE"]) cpSync(join(root, name), join(stage, name), { recursive: true });
  cpSync(join(root, "assets/icon.png"), join(stage, "icon.png"));
  writeFileSync(join(stage, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  const run = (command, args) => execFileSync(command, args, { cwd: stage, stdio: ["ignore", "ignore", "inherit"] });
  run("npm", ["ci", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund"]);
  run("npx", ["-y", MCPB, "validate", "manifest.json"]);
  run("npx", ["-y", MCPB, "pack", stage, out]);
  console.log(out);
} finally {
  rmSync(stage, { recursive: true, force: true });
}
