# Security policy

## Reporting a vulnerability

Please email hello@scrapingrabbit.com with "Security" in the subject. Include the version you use (`npm ls scrapingrabbit-mcp`, or the version in your MCP config), steps to reproduce, and what an attacker could do.

Please do not open a public GitHub issue for a security problem. We will tell you when a fix is released.

## Supported versions

Only the latest version on npm gets fixes. Update with `npx -y scrapingrabbit-mcp@latest`.

## How this server handles your key

- The API key is read from the `SCRAPINGRABBIT_API_KEY` environment variable (or the CLI config file, saved with mode 0600) and sent only to the ScrapingRabbit API over HTTPS.
- The key is never written to logs, error messages or request URLs.
- Every tool is read-only: it fetches public data and changes nothing on your machine or account.
