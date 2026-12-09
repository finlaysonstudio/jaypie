# Project Guidelines
## Overview
- Jaypie provides a complete stack approach to multi-environment cloud application patterns.
- `@jaypie/constructs` helps define AWS buckets, distributions, lambda, queues, and secrets.
- `jaypie` provides access to secrets, error handling, event parsing, lifecycle management, logging, and queue messaging.
- `@jaypie/llm` provides an interface for calling popular large language model providers
- `@jaypie/testkit` provides a mocking pattern for the `jaypie` package and many utility packages
## Technology
- TypeScript with ESM modules
- Node.js 22, 24, 25 (tested across all versions)
- npm with workspaces (monorepo)
- Vitest
- Rollup with vite-plugin-dts for type declarations
- ESLint 9 or 10 with custom `@jaypie/eslint` config
- Prettier, sort-package-json
## Packages
| Package | Description |
|---------|-------------|
| `jaypie` | Main package: secrets, error handling, event parsing, lifecycle, logging, queues |
| `@jaypie/aws` | AWS SDK utilities (SQS, Secrets Manager, Textract) |
| `@jaypie/constructs` | CDK constructs for AWS infrastructure |
| `@jaypie/core` | Core utilities (deprecated, migrating to kit) |
| `@jaypie/datadog` | Datadog metrics, observability queries, and the `datadogService` tool |
| `@jaypie/errors` | Error types (ConfigurationError, etc.) |
| `@jaypie/eslint` | Opinionated ESLint configuration |
| `@jaypie/express` | Express.js handler utilities |
| `@jaypie/fabric` | Type coercion, service handlers, and adapters for CLI/Lambda/LLM/MCP |
| `@jaypie/fabricator` | Data fabrication utilities |
| `@jaypie/kit` | Utility functions for Jaypie applications |
| `@jaypie/lambda` | AWS Lambda handler utilities |
| `@jaypie/llm` | LLM provider interface (Anthropic, OpenAI, and others) plus `Llm.ocr` document extraction (Mistral OCR, LlamaParse) |
| `@jaypie/logger` | Logging utilities |
| `@jaypie/mcp` | Model Context Protocol server |
| `@jaypie/repokit` | Repository development tools |
| `@jaypie/testkit` | Testing mocks and utilities |
| `@jaypie/textract` | AWS Textract utilities |
| `@jaypie/types` | Core TypeScript type definitions |
## Workspace Naming
| Directory | Purpose |
|-----------|---------|
| `packages/` | Default workspace for npm packages (preferred when only one namespace needed) |
| `workspaces/` | CDK-deployed infrastructure, sites, and other non-npm work |
## Workspaces
| Workspace | Description |
|-----------|-------------|
| `@jaypie/documentation` | Documentation site at jaypie.net (private) |
| `@jaypie/workspaces-cdk` | CDK infrastructure for Jaypie stacks (private) |
## Environment
| Variable | Description |
|----------|-------------|
| `PROJECT_ENV` | Environment identifier (local, meta, production) |
| `PROJECT_KEY` | Project identifier for logging |
| `PROJECT_NONCE` | 8 lowercase hex characters, unique per environment |
| `PROJECT_SPONSOR` | Sponsor segment of the generated stack name |
| `PROJECT_CHAOS` | Chaos engineering mode (none, partial, full) |
| `NODE_ENV` | Node environment (development, production) |
| `LOG_LEVEL` | Logging level (trace, debug, info, warn, error) |
| `LOG_LEVEL_FIELD` | Include level in JSON log output (`true`, custom key name, or `false`) |
| `LOG_MAX_ENTRY_BYTES` | Cap serialized log entries (default 256KB; `false` disables) |
| `LOG_MAX_STRING` | Truncate string fields beyond N characters (default off) |
| `LOG_MAX_DEPTH` | Collapse objects nested beyond N levels (default off) |
| `LOG_REDACT` | Set `false` to disable log redaction (default on) |
| `LOG_REDACT_KEYS` | Comma-separated field names added to the redaction denylist |
| `CDK_ENV_BUCKET` | AWS S3 bucket name |
| `CDK_ENV_QUEUE_URL` | AWS SQS queue URL |
| `CDK_ENV_SNS_ROLE_ARN` | SNS role ARN for notifications |
| `CDK_ENV_SNS_TOPIC_ARN` | SNS topic ARN |
| `CDK_ENV_DATADOG_API_KEY_ARN` | Datadog API key ARN in Secrets Manager |
| `SECRET_MONGODB_URI` | MongoDB URI secret name |
| `MONGODB_URI` | Direct MongoDB connection URI |
| `LLM_EXCHANGE_ENABLED` | Persist each LLM operate() and stream() call as an `exchange` entity via @jaypie/dynamodb |
| `ANTHROPIC_API_KEY` | Anthropic API key for LLM |
| `OPENAI_API_KEY` | OpenAI API key for LLM |
| `META_API_KEY` | Meta Model API key for LLM (`MODEL_API_KEY`, Meta's documented name, is a fallback) |
| `TYPESAFE_API_KEY` | TypeSafe API key for LLM System One models (Jev) |
| `LLAMA_CLOUD_API_KEY` | LlamaCloud API key for LlamaParse document extraction (`Llm.ocr`) |
| `AWS_SESSION_TOKEN` | AWS session token (set by Lambda runtime) |
## Commands and Skills
- [VERSIONING.md](VERSIONING.md) for versioning and npm publishing
- `.claude/skills/test/SKILL.md` for testing commands and patterns
- `.claude/skills/green/SKILL.md` for build/typecheck/test/format commands and completion criteria
## Guidelines
### Actions
- Do not commit changes or push without explicit user request
- When installing dependencies: `npm install <package> -w packages/<workspace>`
- Run `npm i --package-lock-only` after versioning
- Reference npm workspaces by **path** not name
- Keep README.md and CLAUDE.md current
### Error Handling
- Never throw vanilla `Error`
- Use `@jaypie/errors` package (ConfigurationError, etc.) for proper error types
### LLM Models
Every model id lives in ONE place: `packages/llm/src/constants.ts` — the
`MODEL.*` catalog (including the `FIREWORKS` and `OPENROUTER` subtrees) plus
each `PROVIDER.*.DEFAULT`. Adding, updating, or retiring a model means editing
constants only; nothing else carries a model id:
- `packages/llm/test/models.ts` derives the whole live matrix from constants and
  holds **no ids** — only `MATRIX_EXCLUDE` (catalog ids the live matrix skips)
  and `MATRIX_EXPECT` (per-model capability expectations). Canonical Fireworks
  ids come from project memory — do not substitute.
- Bedrock carries only Amazon's own Ergo and Nova models (`MODEL.ERGO`,
  `MODEL.NOVA_PRO`, `MODEL.NOVA_LITE`). Bedrock's third-party routes are
  deliberately uncatalogued: pass the literal id and `determineModelProvider` resolves it.
- `.github/workflows/npm-check.yml` / `npm-deploy.yml` shard the matrix by
  provider group via `APP_GROUP` — no model id lists to keep in sync. Mistral
  carries a shard again as of 2026-09-19, restored once the account's tier
  could answer the matrix. OCR engines (`MODEL.MISTRAL.OCR`,
  `MODEL.LLAMAPARSE.*`) are outside the matrix: the mistral shard runs
  `test:llm:ocr` after it, and the Unit Test job carries the Mistral and
  LlamaCloud keys so their hot specs (including a fallback simulation) run.
- A new id must resolve through `determineModelProvider` (add a
  `MODEL_MATCH_WORDS` entry when it does not) or the matrix cannot shard it; a
  constants test fails on any catalog id with no provider.
- `COST` in the same file prices models by **literal id** (not `MODEL.*`), so
  retired models keep their price. Adding a first-class model means adding a
  `COST` entry too; removing one means leaving its `COST` entry in place.
  `MODEL.OPENROUTER.*` and third-party Bedrock ids are deliberately unpriced —
  they resell another vendor per route. Amazon's own Ergo and Nova models are
  first-class and priced.
- The deprecated `PROVIDER.*.MODEL` size-tier maps (`DEFAULT`/`LARGE`/`SMALL`/
  `TINY`), the deprecated `MODEL.GPT*` aliases, and `ALL` are **frozen**. Never
  repoint them at a newer model: a deprecated surface should decay so callers
  migrate, and refreshing it only prolongs its use. Staleness there is intended,
  not drift to correct.
- `FORMAT_WITH_TOOLS_UNSUPPORTED` in the same file marks, by literal id, models
  that cannot combine `format` with tools. `operate()` warns on them, a
  fallback chain skips them, and the matrix skips their `both` cell. Add an id
  on live evidence rather than pinning `both` in `MATRIX_EXPECT`.
- `.claude/skills/new-model-release/SKILL.md` is the step-by-step procedure for
  landing a newly released model.
### Lore
- These are golden numbers: 0.021, 0.146, 0.236, 0.382, and 0.618
- Start with 0.618 when user suggests "partial" and down as they want less
### Style
- Alphabetize anything possible (e.g., imports, object keys)
- Hard-coded values should be file or shared constants: `const DATADOG_SITE = "datadoghq.com"`
- Zero tolerance for lint and type warnings in files
- Configure lint and type exceptions or use comments to acknowledge
#### Function Definitions
- Function definitions use object parameters: `function myFunction({ param1, param2 })`
- If there is a single required value `function myFunction(requiredParam)` or `function myFunction(requiredParam, { param2, param3 })` is allowed
- Ordered parameters should never be used: `function doNotUseOrderedParams(a, b, c)`
- Any function that can accept no params (e.g., a config-only function with complete defaults) should allow zero params
### Technology
* Use TypeScript wherever possible
* Prefer ESM over CJS
### Tools
Utilize these MCP when provided. When they are unavailable but would be useful, request them from the user.
- `context7` is up-to-date documentation on external libraries
  - Use this if the user says “check the docs”
- `jaypie` is documentation and guides for following Jaypie conventions
  - Check these docs any time the user mentions “Jaypie”
  - Consult when creating new packages and debugging Jaypie components
  - Use documented mock patterns in `@jaypie/testkit`
### Development Notes (memories)
- Whenever a new export is added to a package, make sure to update the exports of packages/testkit or tests will fail
- After any functionality changes, check `packages/mcp/skills/` and update relevant documentation
- **Versioning and publishing policy lives in [VERSIONING.md](VERSIONING.md)** — patch-only, one bump per branch, when to bump `jaypie` and subpackages, release notes, and publish mechanics
- Avoid default exports
- Question the user if a feature is requested that is near-identical to something that already exists