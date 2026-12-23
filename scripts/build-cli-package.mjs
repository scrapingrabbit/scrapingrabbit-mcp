// Run: npm run build:cli   (after npm run build)
//
// Puts the npm package `scrapingrabbit-cli` together in cli/package: the `scrapingrabbit` command of this repo without
// the MCP server, so it has no dependencies. Same code, same endpoints, same version.
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import ts from "typescript";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * What a JavaScript file imports: static, re-exported and import("...") alike. Read by TypeScript's own scanner, because
 * a pattern over the text takes data for code (an endpoint parameter named "from" in endpoints.generated.js).
 */
export const importsOf = (source) => ts.preProcessFile(source, true, true).importedFiles.map((file) => file.fileName);

/** `entry` and every file it imports, followed through the relative imports. Any other package is refused. */
export function filesFrom(entry) {
  const files = new Set([entry]);
  for (const file of files) {
    for (const target of importsOf(readFileSync(file, "utf8"))) {
      if (target.startsWith(".")) files.add(join(dirname(file), target));
      else if (!target.startsWith("node:")) throw new Error(`${relative(root, file)} imports ${target}: the command line package must not need another package`);
    }
  }
  return files;
}

export function build() {
  const out = join(root, "cli", "package");
  const files = filesFrom(join(root, "dist", "cli.js"));

  rmSync(out, { recursive: true, force: true });
  for (const file of files) {
    const copy = join(out, relative(root, file));
    mkdirSync(dirname(copy), { recursive: true });
    cpSync(file, copy);
  }
  cpSync(join(root, "cli", "README.md"), join(out, "README.md"));
  cpSync(join(root, "LICENSE"), join(out, "LICENSE"));

  const { version, license, repository, bugs, engines } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const manifest = {
    name: "scrapingrabbit-cli",
    version,
    description: "Command line for the ScrapingRabbit web data API: YouTube transcripts, TikTok, Instagram, X, LinkedIn, Amazon, Google Maps and more as JSON, for your terminal, scripts and coding agents.",
    keywords: ["cli", "command-line", "web-scraping", "scraper", "scraping-api", "web-data", "youtube-transcript", "tiktok", "instagram", "amazon", "google-maps", "claude-code", "codex", "ai-agents", "scrapingrabbit"],
    homepage: "https://scrapingrabbit.com",
    repository,
    bugs,
    license,
    type: "module",
    engines,
    bin: { "scrapingrabbit-cli": "dist/cli.js", scrapingrabbit: "dist/cli.js" },
    files: ["dist", "README.md", "LICENSE"],
  };
  writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  // A file the scanner did not see (it misses `export * as name from`) would be missing here: the command stops at once.
  const answer = execFileSync(process.execPath, [join(out, "dist", "cli.js"), "--version"], { encoding: "utf8" }).trim();
  if (answer !== version) throw new Error(`the built command answers "${answer}" to --version, not ${version}`);
  console.log(`scrapingrabbit-cli ${version}: ${files.size} files in cli/package`);
}

// The test imports the functions above; only a direct run builds the package. Real paths on both sides, because the
// script may be started through a link (/tmp on macOS), and building nothing must never look like success.
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) build();
