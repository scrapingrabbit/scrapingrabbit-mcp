# scrapingrabbit-cli

The [ScrapingRabbit](https://scrapingrabbit.com) web data API from your terminal: YouTube transcripts and comments, TikTok, Instagram, X, LinkedIn, Amazon, Google Maps and more. Every endpoint of the API, JSON on stdout, no dependencies. Needs Node.js 18 or newer.

```bash
npx -y scrapingrabbit-cli find tiktok comments      # which endpoints fit? (no key needed)
```

## Install

```bash
npm install -g scrapingrabbit-cli
scrapingrabbit login        # paste your key at the hidden prompt; it is checked, then saved for you only
```

Get a free key at [scrapingrabbit.com/login](https://scrapingrabbit.com/login): 1,000 credits, no card. In scripts and CI, set `SCRAPINGRABBIT_API_KEY` instead of `login`.

The npm package [`scrapingrabbit-mcp`](https://www.npmjs.com/package/scrapingrabbit-mcp) has the same `scrapingrabbit` command. If you installed that one globally, you already have it, and npm refuses to install both.

## Use

```bash
scrapingrabbit find google maps reviews                 # endpoints for a few words
scrapingrabbit google_maps_reviews --help               # parameters and cost
scrapingrabbit youtube_transcript --url "https://www.youtube.com/watch?v=dQw4w9WgXcQ" --pretty
scrapingrabbit seo/domain-age example.com               # the API path works too, and one required value needs no name
scrapingrabbit credits                                  # your balance (free)
```

| Option | What it does |
| --- | --- |
| `--pretty` | Indent the JSON. |
| `--fields a,b.c` | Print only these dot paths (array items by number, for example `data.items.0.title`). |
| `--output <file>` | Write the JSON to a file instead of stdout. |
| `--json` | With `find` and `list`: JSON instead of text. |
| `--api-key <key>` | Use this key. Otherwise `SCRAPINGRABBIT_API_KEY`, then the saved one. It stays in your shell history, so prefer the other two. |
| `--verbose` | Print the request URL and time to stderr. The key is never printed. |

Exit codes: `0` success, `1` API or network error (the code and message go to stderr), `2` a mistake in the command, before anything is sent. A successful call costs the credits that `--help` shows; failed calls are free.

## With a coding agent

Claude Code, Codex, Cursor and other agents that can run commands need no setup beyond the key. Nothing is loaded into the conversation until the agent runs a command. Put this in your `CLAUDE.md` or `AGENTS.md`:

```markdown
For data from websites and social platforms, use the ScrapingRabbit command line:
1. `npx -y scrapingrabbit-cli find <words>` lists the endpoints that fit.
2. `npx -y scrapingrabbit-cli <endpoint> --help` shows its parameters and cost.
3. Long answers: add `--output file.json` and read only the parts you need, or `--fields`.
```

If your agent works better with tools than with commands, use the [MCP server](https://www.npmjs.com/package/scrapingrabbit-mcp).

[API documentation](https://scrapingrabbit.com/docs) · [Source and issues](https://github.com/scrapingrabbit/scrapingrabbit-mcp)
