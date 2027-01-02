# ScrapingRabbit MCP server

Give your AI agent web data: YouTube transcripts and comments, TikTok, Instagram, X, Amazon, Walmart, Google, App Store and SEO data, through the [ScrapingRabbit API](https://scrapingrabbit.com/docs). One tool per API endpoint, so an agent can pick the right one.

- **170+ tools**, generated from the API's own [OpenAPI file](https://scrapingrabbit.com/openapi.json), so they match the live API. New endpoints arrive with each release.
- **You pay only for successful calls.** Failed calls are free, and so is a 404 (not found). A successful call with an empty result, such as a profile without posts, is charged like any other.
- **Read-only.** Every tool only reads public data.
- **Free to start.** A new account gets 1,000 free credits and a first API key, no card needed.

<a href="https://glama.ai/mcp/servers/pushkarsingh32/scrapingrabbit-mcp"><img width="380" height="200" src="https://glama.ai/mcp/servers/pushkarsingh32/scrapingrabbit-mcp/badges/card.svg" alt="scrapingrabbit-mcp MCP server on Glama" /></a>

## Get a key

Sign in at [scrapingrabbit.com/login](https://scrapingrabbit.com/login). Your first key is created for you and shown once on the dashboard. Keys start with `sr_live_`.

No browser? An agent can get a key by email code with two keyless calls (`POST https://api.scrapingrabbit.com/v1/signup`, then `/v1/signup/verify`): see [Sign-up for AI agents](https://scrapingrabbit.com/docs#agent-signup).

## Install

Node 18 or newer. The server reads your key from the `SCRAPINGRABBIT_API_KEY` environment variable and never logs it.

### Claude Code

```bash
claude mcp add scrapingrabbit --scope user --env 'SCRAPINGRABBIT_API_KEY=${SCRAPINGRABBIT_API_KEY}' -- npx -y scrapingrabbit-mcp
```

Set `SCRAPINGRABBIT_API_KEY` in your shell first. With the single quotes, Claude Code saves the variable's name, not your key.

### Codex

Add this at the end of `~/.codex/config.toml`:

```toml
[mcp_servers.scrapingrabbit]
command = "npx"
args = ["-y", "scrapingrabbit-mcp"]
env_vars = ["SCRAPINGRABBIT_API_KEY"]
```

### OpenCode

Add this to `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "scrapingrabbit": {
        "type": "local",
        "command": ["npx", "-y", "scrapingrabbit-mcp"],
        "environment": { "SCRAPINGRABBIT_API_KEY": "{env:SCRAPINGRABBIT_API_KEY}" }
      }
    }
  }
}
```

### Gemini CLI

```bash
gemini extensions install https://github.com/scrapingrabbit/scrapingrabbit-mcp
```

Gemini CLI asks for your API key once and keeps it in the system keychain. The extension pins the npm version of its release, so `gemini extensions update scrapingrabbit` moves you to the next one.

Gemini CLI sends every tool of a server with each request, and [Google Cloud's reference](https://docs.cloud.google.com/gemini-enterprise-agent-platform/reference/models/function-calling) names 128 as the most a request can hold. So the extension loads three tools that find, describe and call every endpoint, which takes two more steps per call (see [Load fewer tools](#load-fewer-tools)). To choose platforms instead, add this to `~/.gemini/settings.json`. `all` gives you every tool:

```json
{
  "mcpServers": {
    "scrapingrabbit": {
      "env": { "SCRAPINGRABBIT_TOOLS": "youtube,tiktok" }
    }
  }
}
```

Since June 18, 2026, free, Google AI Pro and Google AI Ultra accounts use Antigravity CLI instead of Gemini CLI.

### Kiro

[![Add to Kiro](https://kiro.dev/images/add-to-kiro.svg)](https://kiro.dev/launch/mcp/add?name=scrapingrabbit&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22scrapingrabbit-mcp%22%5D%2C%22env%22%3A%7B%22SCRAPINGRABBIT_API_KEY%22%3A%22%24%7BSCRAPINGRABBIT_API_KEY%7D%22%2C%22SCRAPINGRABBIT_TOOLS%22%3A%22search%22%7D%2C%22disabled%22%3Afalse%2C%22autoApprove%22%3A%5B%5D%7D)

Or add this to `~/.kiro/settings/mcp.json`:

```json
{
  "mcpServers": {
    "scrapingrabbit": {
      "command": "npx",
      "args": ["-y", "scrapingrabbit-mcp"],
      "env": { "SCRAPINGRABBIT_API_KEY": "${SCRAPINGRABBIT_API_KEY}", "SCRAPINGRABBIT_TOOLS": "search" }
    }
  }
}
```

Set `SCRAPINGRABBIT_API_KEY` in your shell first. Kiro [reads a variable only after you approve it](https://kiro.dev/docs/mcp/configuration/): search its settings for "Mcp Approved Env Vars". `search` loads three small tools that reach every endpoint. To load whole platforms instead, see [Load fewer tools](#load-fewer-tools).

### Claude Desktop

1. Download [scrapingrabbit.mcpb](https://github.com/scrapingrabbit/scrapingrabbit-mcp/releases/latest/download/scrapingrabbit.mcpb).
2. Open it with a double-click. Claude shows what it installs.
3. Click Install and paste your API key.

You need no Node.js and no config file, and Claude keeps the key in its secure storage instead of a text file. It starts with three small search tools that reach every endpoint. To load whole platforms instead, name them in the extension's settings, for example `youtube,tiktok`.

### Cursor (now Grok Build) and Windsurf (now Devin Desktop)

Add this to the app's MCP config and replace `YOUR_API_KEY` with your key. Use only this file in your home folder: a project file ends up in git, and your key with it. The file is `~/.cursor/mcp.json` for Cursor (now Grok Build) and `~/.config/devin/mcp_config.json` for Windsurf (now Devin Desktop).

```json
{
  "mcpServers": {
    "scrapingrabbit": {
      "command": "npx",
      "args": ["-y", "scrapingrabbit-mcp"],
      "env": { "SCRAPINGRABBIT_API_KEY": "YOUR_API_KEY" }
    }
  }
}
```

Help with setup, and steps for more apps as we test them: https://scrapingrabbit.com/integrations/mcp

## Load fewer tools

By default the server offers every tool. Some apps look tools up when they need them, others send all the definitions with each request. `SCRAPINGRABBIT_TOOLS` loads only the ones you need:

| `SCRAPINGRABBIT_TOOLS` | What loads | Size of the definitions |
| --- | --- | --- |
| not set, or `all` | every tool | 239 tools, about 66,000 tokens |
| `tiktok` | one group | 17 tools, about 5,300 tokens |
| `tiktok,youtube,google_maps_business_search` | groups and single tools together | 39 tools, about 10,200 tokens |
| `search` | three tools that reach every endpoint: `find_endpoints`, `describe_endpoint` and `call_endpoint` | about 500 tokens |
| `search,tiktok` | the TikTok tools, and search for the rest | 20 tools, about 5,900 tokens |

Measured with version 0.11.0 on December 30, 2026 (`o200k_base` tokens). Your app's model may count differently.

A group is a platform, such as `youtube`, `instagram`, `x_twitter`, `google`, `amazon`, `linkedin` or `seo`. With a name it does not know, the server does not start, and its error lists all groups. New endpoints of a group load on their own with the next version. With `search`, a call takes two free steps more: the agent looks up the endpoint and its parameters first.

**Claude Code:** it already loads tool definitions only when it needs them, so you rarely need this there. To offer only some tools:

```bash
claude mcp add scrapingrabbit --scope user --env 'SCRAPINGRABBIT_API_KEY=${SCRAPINGRABBIT_API_KEY}' --env SCRAPINGRABBIT_TOOLS=tiktok,youtube -- npx -y scrapingrabbit-mcp
```

**GitHub Copilot CLI:** its documentation (read on December 23, 2026) says that it [looks tools up on demand](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/tool-search) with current Claude models and with GPT-5.4 or later. With any other model it loads every tool, so choose a shorter list there.

**Cline and Zed:** both send every tool that is switched on with each request (checked on December 23, 2026 in the Cline command line 3.0.77 and the source of Zed 1.33.0). Set `SCRAPINGRABBIT_TOOLS` to `search` there, or choose platforms. [Setup for both](https://scrapingrabbit.com/integrations/mcp)

**Cursor (now Grok Build)**, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "scrapingrabbit": {
      "command": "npx",
      "args": ["-y", "scrapingrabbit-mcp"],
      "env": { "SCRAPINGRABBIT_API_KEY": "YOUR_API_KEY", "SCRAPINGRABBIT_TOOLS": "tiktok,youtube" }
    }
  }
}
```

Where an app has no place for variables, add the argument `--tools tiktok,youtube` after `scrapingrabbit-mcp`. It wins over the variable.

## Command line

The same package installs a `scrapingrabbit` command. It calls the same endpoints as the MCP tools, from the same generated list, and prints JSON.

```bash
npm install -g scrapingrabbit-mcp      # or run once: npx -p scrapingrabbit-mcp scrapingrabbit credits
scrapingrabbit login                   # paste your key at the hidden prompt; it is checked, then saved to ~/.config/scrapingrabbit/config.json (mode 0600)
                                       # prefer the prompt over `login --api-key <key>`, which leaves the key in shell history
scrapingrabbit credits                 # your balance (free)
scrapingrabbit list                    # every endpoint, its cost and parameters
scrapingrabbit domain_age_checker --help
```

Call any endpoint by its tool name or its API path. An endpoint with one required parameter also takes it as a plain value.

```bash
scrapingrabbit seo/domain-age example.com
scrapingrabbit youtube_transcript --url "https://www.youtube.com/watch?v=dQw4w9WgXcQ" --pretty
scrapingrabbit google_autocomplete --query "web scraping" --fields data --output suggestions.json
```

| Option | What it does |
| --- | --- |
| `--api-key <key>` | Use this key. Otherwise `SCRAPINGRABBIT_API_KEY`, then the saved config. |
| `--pretty` | Indent the JSON. |
| `--fields a,b.c` | Print only these dot paths (array items by number, for example `data.items.0.title`). |
| `--output <file>` | Write the JSON to a file instead of stdout. |
| `--verbose` | Print the request URL and time to stderr. The key is never printed. |

Exit codes: `0` success, `1` API or network error (the API's code and message go to stderr), `2` usage error such as an unknown endpoint or parameter. Unlike the MCP tools, the command line never cuts long answers.

## Tools

| Area | Examples |
| --- | --- |
| YouTube | `youtube_transcript`, `youtube_comment_extractor`, `youtube_tag_extractor`, `youtube_channel_viewer` |
| TikTok | `tiktok_transcript`, `tiktok_profile_viewer`, `tiktok_engagement_rate_calculator` |
| Instagram, Snapchat, X | `instagram_profile_viewer`, `snapchat_profile_viewer`, `x_video_transcript` |
| Shopping | `amazon_product_search`, `walmart_keyword_tool`, `amazon_best_sellers_viewer` |
| Google and apps | `google_autocomplete`, `google_news_search`, `app_store_search` |
| Google Maps, travel and research | `google_maps_place`, `google_maps_reviews`, `google_flights`, `google_hotels`, `google_patents`, `google_scholar_author`, `google_finance`, `google_ads_ads`, `google_play_app` |
| SEO and checks | `domain_age_checker`, `website_traffic_checker`, `email_verifier` |
| Account | `account_credits` (free: shows your credit balance) |

Each tool's description says what it returns and what it costs in credits. The full list is in [`src/endpoints.generated.ts`](src/endpoints.generated.ts).

## Good to know

- Answers longer than 60,000 characters are shortened, so one call cannot fill the agent's context. The JSON stays valid: long lists keep their first items, and long texts their start. A second text block says how many of how many are shown and how to get the rest. An answer with nothing to shorten is cut as text, and the note says so.
- Rate limits depend on your plan (10 requests a minute on the free plan). A `RATE_LIMITED` answer says how long to wait.
- Some videos have no captions. That comes back as a normal error, not a crash, and is not charged.

## Develop

```bash
npm install
npm run generate   # refresh src/endpoints.generated.ts from the live OpenAPI file
npm run build
npm test           # end-to-end: runs the server over stdio and the CLI as a process, both against a fake API
```

Inside a clone of this repo, `npx scrapingrabbit-mcp` means the clone itself, not the npm package. The repo's `.mcp.json` uses `scrapingrabbit-mcp@latest` so that it always starts the published server.

## Support and privacy

Questions and problems: [scrapingrabbit.com/support](https://scrapingrabbit.com/support) or hello@scrapingrabbit.com. What we store about your account and your calls: [privacy policy](https://scrapingrabbit.com/legal/privacy).

## License

MIT
