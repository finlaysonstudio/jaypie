---
description: CDK constructs and deployment patterns
related: apikey, aws, cicd, dynamodb, express, lambda, migrations, secrets, streaming, waf, web, websockets
---

# CDK Constructs

Jaypie provides CDK constructs through `@jaypie/constructs` for deploying AWS infrastructure with best practices built-in.

## Installation

```bash
npm install @jaypie/constructs
```

## Core Constructs

### JaypieLambda

Lambda function with Datadog tracing, logging, and error handling:

```typescript
import { JaypieLambda } from "@jaypie/constructs";

const handler = new JaypieLambda(this, "ApiHandler", {
  code: "../api/dist",
  handler: "index.handler",
  environment: {
    PROJECT_ENV: "production",
    PROJECT_KEY: "my-api",
  },
  timeout: Duration.seconds(30),
  memorySize: 512,
});
```

#### Pre-built Code

`code` accepts a pre-built bundle directory (or a `lambda.Code`); `handler` is `<file>.<export>` within it:

```typescript
new JaypieLambda(this, "Api", {
  code: "../api/dist",     // Pre-built bundle directory
  handler: "index.handler", // Lambda finds index.mjs automatically
});
```

For ESM bundles, use `.mjs` extension or include `package.json` with `"type": "module"` in dist. See `skill("express")` for full esbuild config.

**CRITICAL**: When referencing `code: "../package/dist"`, the package must be built **before** CDK synth/deploy. In CI/CD, `npm run build` at the root handles this — but new packages must have a `build` script in their `package.json`. If the package is a build-time dependency of others, add it to `build:core-deps` in the root `package.json`. Without this, CI/CD fails with `"../package/dist" doesn't exist`.

### JaypieQueuedLambda

SQS queue plus worker Lambda, wired together. FIFO by default. Opt into a
dead-letter queue with `dlq`:

```typescript
import { JaypieQueuedLambda } from "@jaypie/constructs";

const worker = new JaypieQueuedLambda(this, "ProcessWorker", {
  code: "../api/dist",
  handler: "process.handler",
  dlq: { maxReceiveCount: 3 },
  visibilityTimeout: Duration.seconds(360),
});
```

See `skill("sqs")` for redrive semantics and the `deadLetterQueue` naming trap.

### JaypieBucketQueuedLambda

`JaypieQueuedLambda` plus an S3 bucket whose `OBJECT_CREATED` notifications feed
the queue. The queue is standard, not FIFO — S3 cannot notify a FIFO queue.

```typescript
import { JaypieBucketQueuedLambda } from "@jaypie/constructs";

const worker = new JaypieBucketQueuedLambda(this, "IngestWorker", {
  code: "../api/dist",
  handler: "ingest.handler",
  bucketOptions: {
    lifecycleRules: [{ expiration: Duration.days(365) }],
  },
});
```

`worker.bucket` is the real `s3.Bucket`. The construct itself implements
`IBucket` by delegation, which is enough for grants but **not** for CDK code
that reaches for the bucket's `Policy` child — hand those the unwrapped
`worker.bucket`.

### JaypieSesIntake

SES inbound email receiving: domain identity, DKIM and MX records, a receipt
rule set writing raw MIME to S3, and rule-set activation. See `skill("email")`.

```typescript
import { JaypieSesIntake } from "@jaypie/constructs";

new JaypieSesIntake(this, "Intake", {
  code: "../api/dist",
  handler: "email.handler",
  tables: [table],
  zone: "example.com",
});
```

## Stack Structure

The CDK package lives at `packages/cdk`, alongside every other workspace (see `skill("monorepo")`):

```
packages/
├── cdk/
│   ├── src/
│   │   ├── app.ts        # CDK app entry
│   │   └── stacks/
│   │       ├── api.ts    # API stack
│   │       └── data.ts   # Data stack
│   ├── cdk.json
│   └── package.json
```

## Stacks

### JaypieStack

`JaypieStack` extends CDK's `Stack` and is the recommended base class for every stack in a Jaypie project. Extending it gives you three things automatically:

1. **Stack naming** from environment variables, in the form
   `cdk-{PROJECT_SPONSOR}-{PROJECT_KEY}-{PROJECT_ENV}-{PROJECT_NONCE}[-{key}]`,
   so naming stays consistent across sandbox, personal, and production deploys.
2. **Account & region** resolved from `CDK_DEFAULT_ACCOUNT` / `CDK_DEFAULT_REGION` (overridable via `env`).
3. **Standard tags** applied to the stack and propagated to every taggable child resource: `env`, `project`, `sponsor`, `nonce`, `commit`, `buildHex`, `buildDate`, `buildTime`, `version`, `service`, `creation`, `role`, `stack`. Per-build tags update every table on every deploy, so a table must declare its indexes in CDK (see `skill("dynamodb")`).

```typescript
import { Construct } from "constructs";
import { JaypieStack, JaypieStackProps } from "@jaypie/constructs";

export class DataStack extends JaypieStack {
  constructor(scope: Construct, id: string, props: JaypieStackProps = {}) {
    super(scope, id, { key: "data", ...props });
    // ...your resources...
  }
}
```

Props extend `StackProps` with one addition:

| Prop | Description |
|------|-------------|
| `key` | Suffix appended to the generated stack name (e.g., `"data"`, `"events"`). Optional. |

If you see `undefined` or `unknown` in a generated stack name or tag, an env var is missing — fix the environment rather than overriding `stackName`.

`JaypieStack` warns at synth (`@jaypie/constructs:projectNonceFormat`) when `CDK_DEFAULT_ACCOUNT` is set and `PROJECT_NONCE` is unset or is not lowercase hex of six or more characters. The warning fires before the first deploy makes a word or branch-name nonce permanent.

#### `JaypieAppStack` / `JaypieInfrastructureStack`

Thin convenience subclasses that pre-fill `key`:

- `JaypieAppStack` → `key: "app"` (application workloads — Lambdas, APIs)
- `JaypieInfrastructureStack` → `key: "infra"` (shared infrastructure — buckets, hosted zones, shared secrets); also tags the stack with `stackSha` from `CDK_ENV_INFRASTRUCTURE_STACK_SHA` when set

Use them when their key fits; extend `JaypieStack` directly for any other category.

## Environment Configuration

`JaypieStack` resolves the AWS account and region from `CDK_DEFAULT_ACCOUNT` / `CDK_DEFAULT_REGION` automatically, so most stacks need no env wiring at the call site:

```typescript
new ApiStack(app, "ApiStack");
```

Override per-stack only when you need to deploy outside the default context:

```typescript
new ApiStack(app, "ApiStack", {
  env: { account: "123456789012", region: "us-west-2" },
});
```

See `skill("variables")` for the full set of `PROJECT_*` and `CDK_*` environment variables that drive naming and tagging.

## Resource Naming

CDK logical IDs (the construct `id` parameter) are stack-scoped and unique per stack. However, **physical resource names** set via props like `repositoryName`, `logGroupName`, `clusterName`, `family`, and `ruleName` are account-global. Always include `PROJECT_ENV` and `PROJECT_NONCE` to avoid collisions when multiple stacks deploy to the same account.

```typescript
// Bad — collides across stacks
repositoryName: `${prefix}-operations`

// Good — scoped per stack
repositoryName: `${prefix}-operations-${PROJECT_ENV}-${PROJECT_NONCE}`
```

Props that need scoping include:
- ECR: `repositoryName`
- CloudWatch: `logGroupName`
- ECS: `clusterName`, `family`
- EventBridge: `ruleName`
- SQS: `queueName`
- Any other prop that sets an account-global physical name

See `skill("variables")` for the role of `PROJECT_ENV` and `PROJECT_NONCE`.

## Deployment

```bash
# Deploy to sandbox
PROJECT_ENV=sandbox PROJECT_NONCE=3f9c21ab cdk deploy

# Deploy to production
PROJECT_ENV=production PROJECT_NONCE=ba342b91 cdk deploy
```

Deploys run in CI (see `skill("cicd-deploy")`). Each environment carries its own `PROJECT_NONCE`, 8 lowercase hex characters generated once with `openssl rand -hex 4`. See `skill("github")` for provisioning.

## Lambda with DynamoDB Tables

Pass tables to `JaypieLambda` for automatic permissions and environment wiring:

```typescript
import { JaypieDynamoDb, JaypieLambda } from "@jaypie/constructs";

const table = new JaypieDynamoDb(this, "myApp");

const handler = new JaypieLambda(this, "ApiHandler", {
  code: "../api/dist",
  handler: "index.handler",
  tables: [table],
});
```

**Behavior:**

| Tables Count | Permissions | Environment |
|-------------|-------------|-------------|
| 1 table | `grantReadWriteData()` plus `Query`/`Scan` on `index/*` | `DYNAMODB_TABLE_NAME` set automatically |
| 2+ tables | `grantReadWriteData()` plus `Query`/`Scan` on `index/*` for each | No auto env var — set `CDK_ENV_TABLE` manually |

The explicit `index/*` grant also covers indexes on imported tables, which CDK does not know about.

Single table example — at runtime, use `process.env.DYNAMODB_TABLE_NAME`:

```typescript
const table = new JaypieDynamoDb(this, "myApp");
new JaypieLambda(this, "Handler", {
  tables: [table],
  // DYNAMODB_TABLE_NAME is set automatically
});
```

Multi-table example — set environment variables explicitly:

```typescript
const usersTable = new JaypieDynamoDb(this, "users");
const ordersTable = new JaypieDynamoDb(this, "orders");

new JaypieLambda(this, "Handler", {
  tables: [usersTable, ordersTable],
  environment: {
    USERS_TABLE: usersTable.tableName,
    ORDERS_TABLE: ordersTable.tableName,
  },
});
```

See `skill("dynamodb")` for table key conventions and query patterns.

## Database Migrations

`JaypieMigration` runs DynamoDB migrations as a CloudFormation custom resource on every `cdk deploy`. It wraps a `JaypieLambda` in a `cr.Provider` and re-fires on the deploy nonce, so newly added migrations run on code-only deploys instead of being skipped:

```typescript
import { JaypieDynamoDb, JaypieMigration } from "@jaypie/constructs";

const table = new JaypieDynamoDb(this, "myApp");

new JaypieMigration(this, "SeedData", {
  code: "dist/migrations/seed",
  handler: "index.handler",
  tables: [table],
  dependencies: [table], // Ensures the table exists first
});
```

Use `migrationHandler` from `jaypie` in the migration Lambda so errors propagate as CloudFormation failures. Prefer this construct over a hand-rolled `cr.Provider` + `cdk.CustomResource`, which is easy to key on the table name alone and thereby skip the deploy-nonce re-fire.

See `skill("migrations")` for the full props table, behavior, and handler pattern.

## Lambda with Secrets

Pass secrets as strings (auto-creates `JaypieEnvSecret`) or as construct instances:

```typescript
// String shorthand — creates JaypieEnvSecret from env vars at deploy time
new JaypieLambda(this, "Handler", {
  secrets: ["MONGODB_URI", "ANTHROPIC_API_KEY"],
});

// Construct instances — for generated secrets or custom config
const salt = new JaypieEnvSecret(this, "ProjectSalt", {
  envKey: "PROJECT_SALT",
  generateSecretString: { excludePunctuation: true, passwordLength: 64 },
});

new JaypieLambda(this, "Handler", {
  secrets: [salt, "ANTHROPIC_API_KEY"],
});
```

See `skill("secrets")` for the full secrets pattern including generated secrets and personal environment gotchas.

## Environment Variables

Pass configuration to Lambda via environment variables:

```typescript
const handler = new JaypieLambda(this, "Handler", {
  environment: {
    CDK_ENV_BUCKET: bucket.bucketName,
    CDK_ENV_QUEUE_URL: queue.queueUrl,
    SECRET_MONGODB_URI: "mongodb-connection-string",
  },
});

// Grant permissions
bucket.grantReadWrite(handler);
queue.grantSendMessages(handler);
```

Lambda caps environment variables at 4KB combined. Use `variables` for
non-secret values that would crowd that budget; they go to a Parameter Store
parameter and the handler lifecycle hydrates them into `process.env`:

```typescript
new JaypieLambda(this, "Handler", {
  variables: {
    APP_ASSET_BUCKET: bucket.bucketName,
    APP_JOB_QUEUE_URL: queue.queueUrl,
  },
});
```

Only the pointer occupies the Lambda environment. See `skill("variables")`.

## Datadog Integration

Enable Datadog tracing:

```typescript
const handler = new JaypieLambda(this, "Handler", {
  datadogApiKeyArn: "arn:aws:secretsmanager:...",
  environment: {
    DD_ENV: "production",
    DD_SERVICE: "my-api",
  },
});
```

### LLM Observability passthrough

If `DD_LLMOBS_ENABLED` is set at synth time, `JaypieLambda` (and every derivative) forwards it to the Lambda environment. `DD_LLMOBS_ML_APP` is forwarded too — **unless** observability is disabled (`DD_LLMOBS_ENABLED` resolves to `"false"` or `"0"`). Explicit `environment` props win over `process.env`, including the disable gate, so `environment: { DD_LLMOBS_ENABLED: "false" }` suppresses the `DD_LLMOBS_ML_APP` passthrough. This is the deploy-time half of the runtime opt-in documented in `skill("llm")`.

## JaypieNextJs

Deploy Next.js applications:

```typescript
import { JaypieNextJs } from "@jaypie/constructs";

new JaypieNextJs(this, "App", {
  nextjsPath: "../nextjs",
  domainName: "app.example.com",
  hostedZone: "example.com",
  streaming: true,  // Optional: enables response streaming
});
```

**Streaming Note:** When `streaming: true`, also create `open-next.config.ts` in your Next.js app with `wrapper: "aws-lambda-streaming"`. See `skill("streaming")` for details.

## Multiple Hosts

`JaypieDistribution` serves any number of hostnames. Pass an array to `host`; the first entry is primary and supplies `PROJECT_BASE_URL`, the certificate's `domainName`, and the un-suffixed DNS record construct IDs. The rest become certificate subject alternative names. Every entry gets its own A and AAAA record, and all appear in `domainNames`.

```typescript
new JaypieDistribution(this, "Dist", {
  handler,
  host: ["api0.example.com", "api.example.com"],
  zone: "example.com",
});
```

Entries accept the same shapes as a scalar `host` (string or `HostConfig`), duplicates collapse, and `construct.hosts` exposes the resolved list (`construct.host` stays the primary). Adding a host to an existing deployment leaves the primary's records and certificate logical IDs untouched; the certificate resource gains the new name as a SAN, which ACM performs as a replacement.

The main use is a zero-downtime hostname cutover, where `deleteExistingRecord` must name the reclaimed host rather than being set to `true` — see `skill("apigateway")`.

## Security Headers

`JaypieDistribution` ships with default security response headers via a `ResponseHeadersPolicy` (analogous to `helmet` for Express):

- Cache-Control (no-store, no-cache, must-revalidate, proxy-revalidate); `JaypieWebDeploymentBucket` omits it and passes the S3 object's header through
- HSTS (2-year max-age, includeSubDomains, preload)
- X-Content-Type-Options (nosniff)
- X-Frame-Options (DENY)
- Referrer-Policy (strict-origin-when-cross-origin)
- Content-Security-Policy (conservative defaults)
- Permissions-Policy (camera, microphone, geolocation, payment disabled)
- Cross-Origin-Embedder-Policy (unsafe-none)
- Cross-Origin-Opener-Policy (same-origin)
- Cross-Origin-Resource-Policy (same-origin)
- Server header removed

```typescript
// Disable security headers
new JaypieDistribution(this, "Dist", { handler, securityHeaders: false });

// Override specific headers
new JaypieDistribution(this, "Dist", {
  handler,
  securityHeaders: {
    contentSecurityPolicy: "default-src 'self';",
    frameOption: HeadersFrameOption.SAMEORIGIN,
  },
});

// Cache-Control: a string overrides the origin; false passes the origin's through
new JaypieDistribution(this, "Dist", {
  handler,
  securityHeaders: { cacheControl: false },
});

// Full custom policy override
new JaypieDistribution(this, "Dist", {
  handler,
  responseHeadersPolicy: myCustomPolicy,
});
```

## WAF (Web Application Firewall)

`JaypieDistribution` and `JaypieWebDeploymentBucket` attach a WAFv2 WebACL when
`waf` is set. WAF is off by default; `waf: true` enables CommonRuleSet,
KnownBadInputsRuleSet, IP rate limiting, and WAF logging to S3 with Datadog
forwarding.

See **`skill("waf")`** for configuration: `rateLimit` (`perIp`, `exemptIps`), `rateLimitPerIp`, `webAclArn`,
`logBucket`, `logRetention`, `managedRuleOverrides`, `managedRuleScopeDowns`,
`redactedFields`, `redactedHeaders`, the `allow` path-scoped relaxation prop,
and the rule-name ↔ label casing trap.

WAF logs always redact `authorization`, `cookie`, `x-amz-content-sha256`,
`x-amz-security-token`, and `x-api-key`. A `redactedHeaders` list merges with that default rather than
replacing it, so adding a header can only ever redact more.

## Origin Access Control

`JaypieDistribution` with an `IFunction` handler creates a Function URL with
`authType: NONE`, so the Lambda is invokable around CloudFront and the WAF.
`originAccessControl: true` makes CloudFront the only caller:

```typescript
new JaypieDistribution(this, "Dist", {
  handler,
  originAccessControl: true,
});
```

- The Function URL becomes `AWS_IAM`, the origin becomes
  `origins.FunctionUrlOrigin.withOriginAccessControl(...)`, and the construct
  adds the `lambda:InvokeFunction` permission that `withOriginAccessControl`
  omits (Lambda requires both it and `lambda:InvokeFunctionUrl`).
- **Client requirement:** with OAC, Lambda rejects a POST or PUT unless the
  client sends the body SHA-256 in `x-amz-content-sha256`. For a body carrying
  low-entropy secrets, salt it with a nonce so the hash is not reversible. That
  header is redacted from WAF logs by default.
- The prop applies only to the `IFunction` path. A caller-supplied
  `IFunctionUrl` or `IOrigin` owns its own auth; setting the prop there warns
  at synth (`@jaypie/constructs:originAccessControlIgnored`).
- `JaypieWebDeploymentBucket` has its own `originAccessControl` prop for the S3
  case; see `skill("web")`.

## Importing a Lambda by Token ARN

`lambda.Function.fromFunctionArn` on an ARN that is a token (`Fn.importValue`,
a nested-stack output) yields an import with an unresolved environment.
`addPermission()` on it is a silent no-op that only warns
(`UnclearLambdaEnvironment`), so every trigger deploys without invoke
permission. Use
`lambda.Function.fromFunctionAttributes(scope, id, { functionArn, sameEnvironment: true })`
whenever the function is known to be in the same account and region.

## Organization Trail Security Baseline

`JaypieOrganizationTrail` provides organization-wide security monitoring:

- **CloudTrail** with file validation enabled by default
- **Lambda data events** recorded by default
- **IAM Access Analyzer** (ORGANIZATION type) enabled by default
- **S3 data events** opt-in (cost consideration)

```typescript
const orgTrail = new JaypieOrganizationTrail(this, "OrgTrail");
// File validation, Lambda data events, and Access Analyzer all on by default

// Opt out of specific features
new JaypieOrganizationTrail(this, "OrgTrail", {
  enableAccessAnalyzer: false,
  enableLambdaDataEvents: false,
});

// Opt in to S3 data events
new JaypieOrganizationTrail(this, "OrgTrail", {
  enableS3DataEvents: true,
});
```

## See Also

- **`skill("apikey")`** - API key generation, validation, and hashing
- **`skill("dynamodb")`** - DynamoDB key design and query patterns
- **`skill("express")`** - Express handler and Lambda adapter
- **`skill("lambda")`** - Lambda handler wrappers and lifecycle
- **`skill("migrations")`** - JaypieMigration DynamoDB migration custom resources
- **`skill("secrets")`** - Secret management with JaypieEnvSecret
- **`skill("streaming")`** - JaypieDistribution and JaypieNextJs streaming configuration
- **`skill("variables")`** - Environment variables reference
- **`skill("waf")`** - WAF configuration, managed rule overrides, and the `allow` prop
- **`skill("web")`** - JaypieWebDeploymentBucket and JaypieStaticWebBucket for static sites
- **`skill("websockets")`** - JaypieWebSocket and JaypieWebSocketTable constructs
