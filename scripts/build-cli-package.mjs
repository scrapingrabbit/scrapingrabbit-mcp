// Run: npm run build:cli   (after npm run build)
//
// Puts the npm package `scrapingrabbit-cli` together in cli/package: the `scrapingrabbit` command of this repo without
// the MCP server, so it has no dependencies. Same code, same endpoints, same version.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "cli", "package");
const dist = join(root, "dist");

/** dist/cli.js and every file it imports, followed through the relative imports. */
const files = new Set([join(dist, "cli.js")]);
for (const file of files) {
  for (const [, target] of readFileSync(file, "utf8").matchAll(/^(?:import|export)\s[^;]*?from\s*"([^"]+)"|^import\s*"([^"]+)"/gm)) {
    if (target.startsWith(".")) files.add(join(dirname(file), target));
    else if (!target.startsWith("node:")) throw new Error(`${relative(root, file)} imports ${target}: the command line package must not need another package`);
  }
}

rmSync(out, { recursive: true, force: true });
for (const file of files) {
  const copy = join(out, relative(root, file));
  mkdirSync(dirname(copy), { recursive: true });
  cpSync(file, copy);
}
cpSync(join(root, "cli", "README.md"), join(out, "README.md"));
cpSync(join(root, "LICENSE"), join(out, "LICENSE"));

const { version, author, license, repository, bugs, engines } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
const manifest = {
  name: "scrapingrabbit-cli",
  version,
  description: "Command line for the ScrapingRabbit web data API: YouTube transcripts, TikTok, Instagram, X, LinkedIn, Amazon, Google Maps and more as JSON, for your terminal, scripts and coding agents.",
  keywords: ["cli", "command-line", "web-scraping", "scraper", "scraping-api", "web-data", "youtube-transcript", "tiktok", "instagram", "amazon", "google-maps", "claude-code", "codex", "ai-agents", "scrapingrabbit"],
  homepage: "https://scrapingrabbit.com",
  repository,
  bugs,
  license,
  author,
  type: "module",
  engines,
  bin: { "scrapingrabbit-cli": "dist/cli.js", scrapingrabbit: "dist/cli.js" },
  files: ["dist", "README.md", "LICENSE"],
};
writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`scrapingrabbit-cli ${version}: ${files.size} files in cli/package`);
