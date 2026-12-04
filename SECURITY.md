# Security policy

## Supported versions

Only the latest commit on `main` is supported.

## Reporting a vulnerability

Please **do not open a public issue**. Report it privately through
[GitHub private vulnerability reporting](https://github.com/AnonBTC-dot/skill-compass/security/advisories/new).

Include what you found, how to reproduce it and the impact you expect. You'll get an answer
within 7 days, and a fix or mitigation plan as soon as the issue is confirmed.

## How this project handles secrets

- No API keys, tokens or `.env` values are committed; `gitleaks` scans the full history in CI.
- The Anthropic API key is read from the environment only and redacted from logs.
- Agent hooks block edits to `.env` files and content that looks like a key.
