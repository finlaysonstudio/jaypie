# CLAUDE.md - @jaypie/constructs

## Overview

AWS CDK constructs for Jaypie applications. Provides opinionated, production-ready constructs for Lambda, CloudFront, Route53, SQS, Secrets Manager, and more with built-in Datadog integration and consistent tagging.

## Package Structure

```
packages/constructs/
├── src/
│   ├── index.ts                 # Package exports
│   ├── constants.ts             # CDK constants (environments, tags, roles)
│   ├── helpers/                 # Utility functions
│   │   ├── index.ts
│   │   ├── addDatadogLayers.ts
│   │   ├── constructEnvName.ts
│   │   ├── constructName.ts
│   │   ├── constructParameterName.ts
│   │   ├── constructStackName.ts
│   │   ├── constructTagger.ts
│   │   ├── envHostname.ts
│   │   ├── extendDatadogRole.ts
│   │   ├── githubOidcSubjects.ts
│   │   ├── isEnv.ts
│   │   ├── isValidHostname.ts
│   │   ├── isValidSubdomain.ts
│   │   ├── jaypieLambdaEnv.ts
│   │   ├── mergeDomain.ts
│   │   ├── resolveCertificate.ts
│   │   ├── resolveDatadogForwarderFunction.ts
│   │   ├── resolveDatadogLayers.ts
│   │   ├── resolveDatadogLoggingDestination.ts
│   │   ├── resolveEnvironment.ts
│   │   ├── resolveHostedZone.ts
│   │   ├── resolveParamsAndSecrets.ts
│   │   └── resolveSecrets.ts
│   ├── Jaypie*.ts               # Construct classes
│   ├── types/
│   │   └── globals.d.ts
│   └── __tests__/               # Unit tests
└── docs/                        # Documentation (empty)
```

## Key Constructs

### Stacks

| Construct | Description |
|-----------|-------------|
| `JaypieStack` | Base stack with automatic naming and tagging; warns at synth on a non-hex `PROJECT_NONCE` |
| `JaypieAppStack` | Application stack (default key: "app") |
| `JaypieInfrastructureStack` | Infrastructure stack (default key: "infra") |

### Lambda

| Construct | Description |
|-----------|-------------|
| `JaypieLambda` | Full-featured Lambda with Datadog, secrets, VPC support |
| `JaypieExpressLambda` | Lambda optimized for Express APIs (30s timeout, API role) |
| `JaypieQueuedLambda` | Lambda with SQS queue integration (FIFO by default, optional DLQ) |
| `JaypieBucketQueuedLambda` | Lambda triggered by S3 bucket events via queue |

### Networking & Distribution

| Construct | Description |
|-----------|-------------|
| `JaypieCertificate` | Standalone ACM certificate with provider/consumer pattern |
| `JaypieDistribution` | CloudFront distribution with SSL, DNS, logging, security headers |
| `JaypieHostedZone` | Route53 hosted zone with query logging |
| `JaypieDnsRecord` | DNS record management |
| `JaypieApiGateway` | API Gateway configuration |
| `JaypieWebSocket` | WebSocket API Gateway v2 with custom domain |
| `JaypieWebSocketLambda` | Lambda optimized for WebSocket handlers |
| `JaypieWebSocketTable` | DynamoDB table for connection tracking |

### Secrets

| Construct | Description |
|-----------|-------------|
| `JaypieSecret` | Plain Secrets Manager secret (no provider/consumer pattern) |
| `JaypieEnvSecret` | Environment-aware secrets (provider/consumer pattern; deprecated, removed in 2.0) |
| `JaypieDatadogSecret` | Datadog API key secret |
| `JaypieMongoDbSecret` | MongoDB connection secret |
| `JaypieOpenAiSecret` | OpenAI API key secret |
| `JaypieTraceSigningKeySecret` | Trace signing key secret |

### Storage & Monitoring

| Construct | Description |
|-----------|-------------|
| `JaypieAccountLoggingBucket` | Centralized logging bucket |
| `JaypieDatadogBucket` | S3 bucket with Datadog forwarding |
| `JaypieDatadogForwarder` | Datadog log forwarder Lambda |
| `JaypieDynamoDb` | DynamoDB table with Jaypie single-table design |
| `JaypieStaticWebBucket` | Static website hosting bucket |
| `JaypieWebDeploymentBucket` | Web deployment artifacts bucket |

### Other

| Construct | Description |
|-----------|-------------|
| `JaypieEventsRule` | EventBridge rule |
| `JaypieSesIntake` | SES inbound email receiving (identity, DKIM, MX, receipt rules) |
| `JaypieGitHubDeployRole` | GitHub Actions OIDC deploy role |
| `JaypieNextJs` | Next.js deployment (uses cdk-nextjs-standalone) |
| `JaypieOrganizationTrail` | CloudTrail for AWS Organizations |
| `JaypieSsoPermissions` | AWS SSO permission sets (Administrator, Agent, Analyst, Developer) |
| `JaypieSsoSyncApplication` | SSO sync application |

## Constants (CDK Object)

The `CDK` constant provides standardized values:

- `CDK.ACCOUNT.*` - Account types (development, production, sandbox, etc.)
- `CDK.BUILD.*` - Build types (personal, ephemeral, static)
- `CDK.DATADOG.*` - Datadog configuration (site, layer versions)
- `CDK.DURATION.*` - Lambda timeouts (EXPRESS_API: 30s, LAMBDA_WORKER: 900s)
- `CDK.ENV.*` - Environments (production, development, sandbox, personal, etc.)
- `CDK.IMPORT.*` - Cross-stack import names
- `CDK.LAMBDA.*` - Lambda defaults (LOG_RETENTION: 90, MEMORY_SIZE: 1024)
- `CDK.ROLE.*` - Resource role tags (api, deploy, storage, processing, etc.)
- `CDK.SERVICE.*` - Service tags
- `CDK.SES.*` - SES intake defaults (DKIM record count/TTL, object key prefix)
- `CDK.SQS.DLQ.*` - Dead-letter queue defaults (MAX_RECEIVE_COUNT: 3, RETENTION_DAYS: 14)
- `CDK.TAG.*` - Tag key names
- `CDK.VARIABLES.*` - Non-secret variables bundle (`ENV` pointer name, `PARAMETER` suffix)
- `CDK.VENDOR.*` - Third-party vendor tags

## Environment Variables

Required by various constructs:

| Variable | Description |
|----------|-------------|
| `PROJECT_ENV` | Environment (production, sandbox, personal, etc.) |
| `PROJECT_KEY` | Project identifier |
| `PROJECT_SPONSOR` | Organization/sponsor name |
| `PROJECT_NONCE` | 8 lowercase hex characters, unique per environment |
| `PROJECT_COMMIT` | Git commit hash |
| `PROJECT_VERSION` | Package version |
| `PROJECT_SERVICE` | Service name (passed through to Lambdas from process.env; `serviceTag` prop sets `DD_SERVICE` instead) |
| `CDK_DEFAULT_ACCOUNT` | AWS account ID |
| `CDK_DEFAULT_REGION` | AWS region |
| `CDK_ENV_HOSTED_ZONE` | Default hosted zone domain |
| `CDK_ENV_API_SUBDOMAIN` | API subdomain |
| `CDK_ENV_API_HOSTED_ZONE` | API hosted zone (overrides default) |
| `CDK_ENV_PERSONAL` | Flag for personal/ephemeral builds |

## Usage Patterns

### Lambda with Secrets

```typescript
import { JaypieLambda, JaypieEnvSecret } from "@jaypie/constructs";

new JaypieLambda(this, "MyLambda", {
  code: "dist/lambda",
  handler: "index.handler",
  secrets: ["MONGODB_URI", "API_KEY"], // Auto-creates JaypieEnvSecret
  environment: ["NODE_ENV", { DEBUG: "true" }], // Mixed array syntax
});
```

### Queued Lambda with a Dead-Letter Queue

`JaypieQueuedLambda` creates its queue without a redrive policy by default, so a
poison message retries until retention lapses. `dlq` adds the dead-letter queue
and redrive policy; `JaypieBucketQueuedLambda` inherits it.

```typescript
new JaypieQueuedLambda(this, "Worker", { code: "dist", dlq: true }); // maxReceiveCount 3
new JaypieQueuedLambda(this, "Worker", { code: "dist", dlq: 5 });    // maxReceiveCount 5
new JaypieQueuedLambda(this, "Worker", {
  code: "dist",
  dlq: { maxReceiveCount: 3, retentionPeriod: Duration.days(14) },
});
```

`true` uses `CDK.SQS.DLQ` defaults (3 receives, 14-day retention); a number is
shorthand for `maxReceiveCount`; the object form also accepts an existing
`queue`. The DLQ matches the source queue's `fifo` setting — SQS rejects a
redrive policy across the FIFO boundary. Exposed as `.dlq` so consumers can
alarm on its depth; a dead-letter queue nobody watches is a place messages go to
be ignored.

`dlq` is distinct from the inherited `deadLetterQueue` prop, which configures
the Lambda's asynchronous-invocation DLQ and does nothing for SQS event-source
failures.

### SES Inbound Email

`JaypieSesIntake` packages domain identity, DKIM CNAMEs, MX, a receipt rule set
writing raw MIME to S3, and rule-set activation.

```typescript
import { JaypieSesIntake } from "@jaypie/constructs";

// Owns the worker
new JaypieSesIntake(this, "Intake", {
  code: "../api/dist",
  handler: "email.handler",
  tables: [table],
  zone: "example.com",
});

// Attaches to an existing worker
const worker = new JaypieBucketQueuedLambda(this, "EmailWorker", { ... });
new JaypieSesIntake(this, "Intake", { bucket: worker, zone: "example.com" });
```

Encoded specifics, each of which is a silent failure otherwise:

- `Identity.domain(subdomain)` creates no DNS records, and
  `Identity.publicHostedZone(zone)` verifies the apex instead of the subdomain.
  The construct creates the three DKIM CNAMEs itself via `CfnRecordSet` (the L2
  record's name qualification cannot handle the identity's unresolved tokens;
  the same pattern CDK's `EasyDkim.bind` uses). Those CNAMEs resolving IS SESv2
  identity verification — no TXT record is involved.
- `sesActions.S3` must receive the real `s3.Bucket`, not the
  `JaypieBucketQueuedLambda` wrapper. The action locates the bucket's `Policy`
  child to attach the `ses.amazonaws.com` + `aws:SourceAccount` grant and the
  CloudFormation ordering; handed the wrapper it degrades to a warning with no
  policy and no dependency. `bucket` is unwrapped internally.
- CloudFormation has no rule-set activation resource, so activation runs through
  an `AwsCustomResource` whose `onDelete` deactivates. It has to: SES refuses to
  delete an active rule set. That means tearing the stack down disables SES
  receiving account/region-wide.
- One active receipt rule set per account/region. Gate instantiation to one
  environment per account.
- SES sandbox mode restricts sending only; receiving needs no production-access
  request.

### CloudFront Distribution

```typescript
import { JaypieDistribution, JaypieExpressLambda } from "@jaypie/constructs";

const api = new JaypieExpressLambda(this, "Api", { code: "dist/api", handler: "index.handler" });
new JaypieDistribution(this, "Distribution", {
  handler: api,
  host: "api.example.com",
  zone: "example.com",
});
```

#### Multiple Hosts

`host` accepts a string, a `HostConfig`, or an array of either. The first entry is primary: it supplies `PROJECT_BASE_URL`, the certificate's `domainName`, and the un-suffixed DNS record construct IDs. Remaining entries become certificate subject alternative names. Every entry lands in `domainNames` and gets its own A and AAAA record. Duplicates collapse. `construct.hosts` exposes the resolved list; `construct.host` stays the primary.

```typescript
new JaypieDistribution(this, "Distribution", {
  handler: api,
  host: ["api0.example.com", "api.example.com"],
  zone: "example.com",
  deleteExistingRecord: ["api.example.com"], // reclaim only this name
});
```

`deleteExistingRecord` accepts `true` (every host), a hostname, or an array of hostnames. With several hosts, name the hosts being reclaimed from another owner: `true` also force-deletes records this construct already owns, and CloudFormation does not recreate an otherwise-unchanged record, leaving that hostname dark until the next deploy that touches it.

#### Service Attribution

`serviceTag` (parallel to `roleTag`, matching `JaypieLambda`) attributes the distribution to a service. When set, the distribution is tagged with `CDK.TAG.SERVICE` (so metrics carry `service:<value>` instead of `service:N/A`) and the created access-log and WAF-log buckets are tagged with the same value, so the Datadog forwarder attributes their forwarded logs to the service instead of the generic `cloudfront`/source default. Omit to preserve current behavior; external/imported log buckets are not tagged.

```typescript
new JaypieDistribution(this, "Distribution", {
  handler: api,
  host: "api.example.com",
  zone: "example.com",
  serviceTag: "chat_mcp",
});
```

#### Security Headers

`JaypieDistribution` ships with default security response headers (analogous to `helmet` for Express). Headers are applied via a `ResponseHeadersPolicy` attached to the auto-generated default behavior.

**Default headers**: Cache-Control, HSTS, X-Content-Type-Options (nosniff), X-Frame-Options (DENY), Referrer-Policy, Content-Security-Policy, Permissions-Policy, Cross-Origin-Embedder-Policy, Cross-Origin-Opener-Policy, Cross-Origin-Resource-Policy, Server removal.

**Cache-Control**: `JaypieDistribution` overrides it with `no-store, no-cache, must-revalidate, proxy-revalidate`. `JaypieWebDeploymentBucket` passes the S3 object's Cache-Control through, so the deploy's per-object headers (immutable fingerprinted assets, revalidated documents) reach browsers. Set `securityHeaders.cacheControl` to a string to override, or `false` to pass the origin's header through.

```typescript
// Defaults enabled (no config needed)
new JaypieDistribution(this, "Dist", { handler });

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

// Full custom policy
new JaypieDistribution(this, "Dist", {
  handler,
  responseHeadersPolicy: myCustomPolicy,
});
```

#### Log Buckets

The CloudFront access log bucket and WAF log bucket these constructs create block all public access, enforce SSL, are versioned, use SSE-S3, expire objects after `logRetention` (365 days by default), and carry `RemovalPolicy.RETAIN` with no auto-delete. They survive stack deletion. `waf.logRetention` overrides the construct's `logRetention` for the WAF bucket alone. CloudFormation owns the WAF bucket policy, including the `delivery.logs.amazonaws.com` statements, so a statement added out of band is discarded on the next deploy.

#### Origin Access Control

`originAccessControl: true` closes the gap around CloudFront and the WAF on both constructs. It is opt-in; the defaults are unchanged.

On `JaypieDistribution` with an `IFunction` handler, the Function URL becomes `AWS_IAM`, the origin becomes `FunctionUrlOrigin.withOriginAccessControl`, and the construct adds the `lambda:InvokeFunction` permission that `withOriginAccessControl` omits. Clients must then send the body SHA-256 in `x-amz-content-sha256` on POST and PUT; salt a low-entropy body with a nonce so the hash is not reversible. Setting the prop with a handler that supplies its own Function URL or origin warns (`@jaypie/constructs:originAccessControlIgnored`).

On `JaypieWebDeploymentBucket`, the bucket becomes private (`BLOCK_ALL`, `enforceSSL`, no website configuration) and is served through `S3BucketOrigin.withOriginAccessControl` with `defaultRootObject: "index.html"`. Pair it with `spa: true`: the REST endpoint has no error document and OAC grants only `s3:GetObject`, so a miss returns 403 rather than the app shell.

#### WAF (Web Application Firewall)

`JaypieDistribution` attaches a WAFv2 WebACL when `waf` is set. WAF logs always redact `authorization`, `cookie`, `x-amz-content-sha256`, `x-amz-security-token`, and `x-api-key`; `redactedHeaders` merges with that list rather than replacing it, and `redactedFields` passes query string, URI path, and JSON body matchers through. WAF is off by default; `waf: true` enables AWSManagedRulesCommonRuleSet, AWSManagedRulesKnownBadInputsRuleSet, IP rate limiting (2000/5min), and WAF logging to S3 with Datadog forwarding. `JaypieWebDeploymentBucket` follows the same default.

```typescript
// Default: no WAF
new JaypieDistribution(this, "Dist", { handler });

// Enable WAF with logging
new JaypieDistribution(this, "Dist", { handler, waf: true });

// Customize
new JaypieDistribution(this, "Dist", {
  handler,
  waf: { name: "api", rateLimitPerIp: 500 },
});

// Exempt known CIDRs (IPv4 and IPv6) from the per-IP rate rule
new JaypieDistribution(this, "Dist", {
  handler,
  waf: { name: "api", rateLimit: { exemptIps: ["203.0.113.10/32"], perIp: 2000 } },
});

// Existing WebACL
new JaypieDistribution(this, "Dist", {
  handler,
  waf: { name: "api", webAclArn: "arn:aws:wafv2:..." },
});

// Disable WAF logging only
new JaypieDistribution(this, "Dist", {
  handler,
  waf: { name: "api", logBucket: false },
});

// Redact extra headers and keep WAF logs longer than access logs
new JaypieDistribution(this, "Dist", {
  handler,
  waf: { logRetention: 400, name: "api", redactedHeaders: ["x-session-token"] },
});

// Override specific managed rule actions (e.g., allow large request bodies)
new JaypieDistribution(this, "Dist", {
  handler,
  waf: {
    name: "api",
    managedRuleOverrides: {
      AWSManagedRulesCommonRuleSet: [
        { name: "SizeRestrictions_BODY", actionToUse: { count: {} } },
      ],
    },
  },
});

// Scope a managed rule group to (or away from) specific URL patterns
new JaypieDistribution(this, "Dist", {
  handler,
  waf: {
    name: "api",
    managedRuleScopeDowns: {
      AWSManagedRulesCommonRuleSet: {
        notStatement: {
          statement: {
            byteMatchStatement: {
              fieldToMatch: { uriPath: {} },
              positionalConstraint: "STARTS_WITH",
              searchString: "/chat",
              textTransformations: [{ priority: 0, type: "NONE" }],
            },
          },
        },
      },
    },
  },
});

// Path-scoped relaxations: flip specific sub-rules to count only on listed paths
new JaypieDistribution(this, "Dist", {
  handler,
  waf: {
    name: "api",
    allow: [
      {
        path: "/hooks/*", // trailing * → STARTS_WITH; otherwise EXACTLY
        AWSManagedRulesCommonRuleSet: ["ExploitablePaths_URIPATH"],
        AWSManagedRulesKnownBadInputsRuleSet: ["CrossSiteScripting_BODY"],
      },
    ],
  },
});
```

`waf.allow` composes with `managedRuleOverrides`: the baseline overrides apply
to both the relaxed and strict emissions of a group; entries in `allow`
further relax specific (path × sub-rule) intersections. Groups not named in
`allow` keep their existing single-rule emission. `path` and each rule-group
value accept either a single string or an array.

**Rule name ≠ label (casing trap):** AWS matches `managedRuleOverrides`/`allow`
on the exact rule **name**, which differs in casing from the **label** seen in
WAF logs (label `…:core-rule-set:NoUserAgent_Header` → name `NoUserAgent_HEADER`).
`assertValidWafRuleNames` (in `helpers/`) validates names against
`AWS_MANAGED_RULE_GROUPS` at synth and throws `ConfigurationError` listing valid
names; AWS WAF would otherwise silently ignore an unmatched name and keep
blocking. Custom (non-AWS) rule groups are not validated.

### Static Site Bucket

`JaypieWebDeploymentBucket` names its bucket `constructEnvName(component)`, with
`component` defaulting to the literal `"web"` — independent of the construct id
and of `host`. A second instance in the same account and region collides on
`<env>-<key>-web-<nonce>` and fails change-set validation, so it needs a
`component` (or an explicit `name`). Changing either renames the bucket, which
replaces it.

```typescript
new JaypieWebDeploymentBucket(this, "Web", { host: webHost, zone });
new JaypieWebDeploymentBucket(this, "App", { component: "app", host: appHost, zone });
```

Production edge caching rides on the default behavior (`CACHING_OPTIMIZED`;
`CACHING_DISABLED` elsewhere). The construct adds no `/*` behavior, which would
rank ahead of anything added later and shadow it — paths registered with
`distribution.addBehavior("/app/*", origin)` match in every environment.

`defaultBehavior?: Partial<cloudfront.BehaviorOptions>` merges over that
computed behavior (caller keys win; explicit `undefined` is ignored). Merge
rather than replace, unlike `JaypieDistribution`, because the S3 website origin
is created internally — a full replacement would force the caller to rebuild it.

`spa: true` attaches a viewer-request CloudFront Function rewriting
extension-less URIs to `/index.html`, exposed as `.spaFunction` and named
`constructEnvName("<component>-spa")`. It exists because the bucket's
`websiteErrorDocument` renders an SPA deep link but answers 404 — correct HTML,
wrong status for crawlers, uptime checks, and `res.ok` branching. It rides the
default behavior, so a Lambda surface sharing the distribution via `addBehavior`
keeps its genuine 404s; a distribution-wide `errorResponses` 404→`/index.html`
mapping cannot make that distinction. `spa` plus a caller-supplied
viewer-request association throws `ConfigurationError` at synth, since
CloudFront permits one function per event type.

```typescript
new JaypieWebDeploymentBucket(this, "App", { component: "app", host, spa: true, zone });
```

`host` accepts an array, matching `JaypieDistribution`. The first entry stays
primary (certificate `domainName`, un-suffixed `AliasRecord` ID, `.host`); the
rest become certificate SANs, and every entry joins `domainNames` and gets an A
record (`.hosts`). A `{ host, zone }` entry puts a host in its own hosted zone;
`resolveCertificate` then validates through `fromDnsMultiZone` via its `zones`
option. A caller `certificate` still gets every host aliased and recorded. A
host with no zone throws when the construct creates the certificate (#634).

```typescript
new JaypieWebDeploymentBucket(this, "App", {
  component: "app",
  host: [{ component: "app" }, { host: "www.tenant-domain.com", zone: tenantZone }],
  zone,
});
```

The distribution is unconditional. Without a `host` and `zone` the construct
skips the certificate and the Route53 alias record and creates everything else,
so the site serves on the CloudFront default domain. `distribution` and
`distributionDomainName` are always defined, which is what makes a pre-DNS
sandbox reachable and lets a downstream build resolve the URL from the stack
instead of a hand-set variable. Adding `host` and `zone` later adds the
certificate and the record without replacing the distribution.

```typescript
const web = new JaypieWebDeploymentBucket(this, "Web", { spa: true });
web.distributionDomainName; // d111111abcdef8.cloudfront.net
```

### SSO Permission Sets

`JaypieSsoPermissions` creates four permission sets and assigns them to Workspace groups by account.

| Set | Session | Reach |
|-----|---------|-------|
| `Administrator` | 1h | `AdministratorAccess` |
| `Developer` | 4h | `job-function/SystemAdministrator` plus `service:*` across the Jaypie services |
| `Agent` | 8h | `ReadOnlyAccess` plus data-plane writes, with identity change and code execution withheld |
| `Analyst` | 12h | `ReadOnlyAccess` |

`Agent` exists for automated operators. It reads everything Analyst reads and writes items and messages. It cannot change identity, assume another role, or run code under a service execution role. Grants it lacks are not denied either (except privileged role passing), so a customer managed policy linked to the set can add scoped grants.

```typescript
new JaypieSsoPermissions(this, "PermissionSets", {
  agentGroupId: "c4d8a1b2-3e4f-5a6b-7c8d-9e0f1a2b3c4d",
  agentAccountAssignments: { "211125635435": ["Agent"] },
});
```

Encoded specifics:

- The inline policy holds three statements: `AgentWrite`, `AgentDenyIdentity`, and `AgentDenyPrivilegedPassRole`. The denies cover identity change and privileged role passing only.
- A session-policy deny does not follow code into a service execution role (#570). `AgentWrite` therefore grants nothing that runs code under one: no `iam:PassRole`, Lambda invoke, code, configuration, version, alias, or event-source-mapping writes, ECS task definition, run, start, or service updates, `ecr:PutImage` (or layer uploads), `states:StartExecution`/`StartSyncExecution`, or `pipes:StartPipe`. To restore a specific workload, link a customer managed policy granting those actions on that workload's ARNs only. `AgentDenyPrivilegedPassRole` still blocks passing the SSO, organization, and CDK execution roles if such a policy grants `iam:PassRole`.
- Account-wide `secretsmanager:GetSecretValue`, `ssm:PutParameter`, and `s3:PutObject` are not granted: they read credentials for principals above Agent, rewrite configuration workloads and CDK bootstrap read, and replace staged CDK assets. Grant them per resource through a linked policy.
- Item-level deletes are granted (`s3:DeleteObject`, `dynamodb:DeleteItem`, `sqs:DeleteMessage`). Resource deletion, mass-expiry (`s3:PutLifecycleConfiguration`, `dynamodb:UpdateTimeToLive`, `sqs:PurgeQueue`), resource-policy writes, and CloudFormation writes are not granted by the set. No statement denies them, so a linked customer managed policy that grants one takes effect; scope such grants narrowly.
- `sts:AssumeRole` is denied, which also blocks assuming the CDK bootstrap roles from an Agent session.
- Residual triggers remain by design: `sqs:SendMessage*`, `sns:Publish`, `bedrock:Invoke*`, `bedrock-agentcore:Invoke*`, and `states:SendTask*` deliver input to code that already runs under its own role. A consumer of that input must treat it as untrusted.
- Agent confines a session only when no broader permission set is reachable from it. A process holding the SSO token cache can call `GetRoleCredentials` for any role assigned to the user. Use a dedicated `agentGroupId` whose members hold Agent alone, or deliver Agent role credentials without the SSO cache.

### GitHub Actions Deploy Roles

`JaypieGitHubDeployRole` and the deploy role inside `JaypieWebDeploymentBucket`
trust **two** GitHub OIDC `sub` patterns, because GitHub issues newer
repositories an id-embedded subject:

    repo:acme@162184378/widget@1339091097:environment:sandbox

Older repositories still present the plain `repo:<org>/<repo>:*` form, and a
repo-level subject template does not remove the ids, so a policy matching only
the plain form fails with `Not authorized to perform
sts:AssumeRoleWithWebIdentity`. The derived default emits both, wildcarding the
ids it does not know; a GitHub name cannot contain `@`, so `acme@*` matches that
organization alone.

```typescript
// Default: repo:acme/*:* and repo:acme@*/*:* (from CDK_ENV_REPO=acme/widget)
new JaypieGitHubDeployRole(this, "GitHubDeployRole");

// Pin the organization id (prop, CDK_ENV_REPO_ORGANIZATION_ID, or
// PROJECT_REPO_ORGANIZATION_ID): repo:acme/*:* and repo:acme@162184378/*:*
new JaypieGitHubDeployRole(this, "GitHubDeployRole", {
  organizationId: "162184378",
});

// Full override: a string, or an array trusting any one pattern
new JaypieGitHubDeployRole(this, "GitHubDeployRole", {
  repoRestriction: ["repo:acme/*:*", "repo:acme@162184378/*:*"],
});
```

`JaypieWebDeploymentBucket` takes the same `organizationId` and
`repoRestriction` props, scoped to `CDK_ENV_REPO`'s repository rather than the
whole organization. `repoRestriction` also creates the deploy role when
`CDK_ENV_REPO` is unset.

### Streaming Lambda

For streaming responses, use `createLambdaStreamHandler` from `@jaypie/express` with `JaypieDistribution`:

```typescript
import { JaypieExpressLambda, JaypieDistribution } from "@jaypie/constructs";

// Create Lambda (handler uses createLambdaStreamHandler internally)
const streamingApi = new JaypieExpressLambda(this, "StreamingApi", {
  code: "dist/api",
  handler: "index.handler",
});

// Use with CloudFront and streaming enabled
new JaypieDistribution(this, "Distribution", {
  handler: streamingApi,
  streaming: true,
  host: "api.example.com",
  zone: "example.com",
});
```

Note: Streaming requires Lambda Function URLs (not API Gateway). `JaypieDistribution` uses Function URLs by default.

### DynamoDB with Jaypie Single-Table Design

```typescript
import { JaypieDynamoDb, IndexDefinition } from "@jaypie/constructs";

// Basic table - table name is CDK-generated (includes stack name and unique suffix)
// e.g., cdk-sponsor-project-env-nonce-app-JaypieDynamoDbmyAppTable-XXXXX
const table = new JaypieDynamoDb(this, "myApp");

// With explicit table name (overrides CDK-generated name)
const namedTable = new JaypieDynamoDb(this, "myApp", {
  tableName: "my-explicit-table-name",
});

// With custom indexes using IndexDefinition (owned by @jaypie/constructs)
const customTable = new JaypieDynamoDb(this, "myApp", {
  indexes: [
    { pk: ["scope", "model"], sk: ["sequence"] },           // indexScopeModel
    { pk: ["scope", "model", "type"], sparse: true },       // indexScopeModelType
    { name: "byAlias", pk: ["alias"], sk: ["createdAt"] },  // custom name
  ],
});
```

Note: `JaypieDynamoDb` uses its own `IndexDefinition` type for GSI configuration. The shape matches `@jaypie/fabric`'s `IndexDefinition`, so a single object literal can be shared between CDK provisioning and runtime model code without taking a runtime dependency on pre-1.0 fabric. Table names default to CDK-generated names for proper namespacing across environments; use the `tableName` prop only when an explicit name is required.

`JaypieLambda` `tables` (and `JaypieMigration`, which wraps it) grants `grantReadWriteData` plus `dynamodb:Query` and `dynamodb:Scan` on `${tableArn}/index/*`. CDK adds index ARNs to grants only for indexes declared in CDK, so the explicit grant covers indexes on imported tables (#546).

CDK owns indexes (#552). `JaypieDynamoDb` sorts `indexes` by resolved name so `indexes: getAllRegisteredIndexes()` synthesizes the same template regardless of registry order, and exposes the sorted list as `indexes`. `JaypieMigration` grants only `DescribeTable`, `DescribeTimeToLive`, and `DescribeContinuousBackups`, and warns at synth (`@jaypie/constructs:migrationTableWithoutIndexes`) when a `JaypieDynamoDb` in `tables` declares no indexes. A GSI created outside the template blocks every later CloudFormation update to the table, so per-build tags from `constructTagger` and `stackSha` apply to tables like any other resource.

`JaypieMigration` forwards `logGroup`, `logRetention`, and `reservedConcurrentExecutions` to the wrapped `JaypieLambda` (#565). Pass `logGroup` when a compliance baseline requires a KMS-encrypted group or 12-month retention; `logRetention` is inert when `logGroup` is supplied (#568). The migration Lambda serves as both `onEventHandler` and `isCompleteHandler`, so `reservedConcurrentExecutions: 0` throws at synth.

`JaypieMigration` forwards `memorySize` and `ephemeralStorageSize`, and defaults `logRemovalPolicy` to `RETAIN` so the migration log group survives a rollback after a failed create (#638). `JaypieLambda` accepts `logRemovalPolicy` for the log group it creates (default `DESTROY`).

TTL is enabled on the `ttl` attribute by default (matching `@jaypie/dynamodb`'s `DEFAULT_TTL_ATTRIBUTE`). Pass `timeToLiveAttribute: "<name>"` to use a different attribute, or `timeToLiveAttribute: false` to disable TTL. The construct attribute name and the runtime write attribute must match, or expiry silently never fires.

### Next.js Deployment

```typescript
import { JaypieNextJs } from "@jaypie/constructs";

// With custom domain
new JaypieNextJs(this, "MyApp", {
  domainName: "app.example.com",
  hostedZone: "example.com",
  nextjsPath: "../nextjs",
});

// CloudFront URL only (no custom domain)
new JaypieNextJs(this, "MyApp", {
  domainProps: false,  // Forces CloudFront-only deployment
  nextjsPath: "../nextjs",
});
// Access via: https://d123456789.cloudfront.net

// With response streaming enabled
new JaypieNextJs(this, "MyApp", {
  domainName: "app.example.com",
  nextjsPath: "../nextjs",
  streaming: true,  // Enables Lambda response streaming for faster TTFB
});
```

When `domainProps: false`, no Route53/certificate configuration is created and `NEXT_PUBLIC_SITE_URL` is automatically set to the CloudFront distribution URL.

**Streaming Requirement:** When using `streaming: true`, you must also configure OpenNext in your Next.js app. Create `open-next.config.ts` at the same level as `next.config.js`:

```typescript
// nextjs/open-next.config.ts
import type { OpenNextConfig } from "@opennextjs/aws/types/open-next.js";

const config = {
  default: {
    override: {
      wrapper: "aws-lambda-streaming",
    },
  },
} satisfies OpenNextConfig;

export default config;
```

Without this configuration, the Lambda Function URL returns a JSON envelope `{ statusCode, headers, body }` instead of streaming HTML, because Lambda's `RESPONSE_STREAM` invoke mode requires the handler to use `streamifyResponse` (which OpenNext's `aws-lambda-streaming` wrapper provides).

### Plain Secret (no provider/consumer)

`JaypieSecret` always creates a secret in the current stack — it never imports across stacks or emits CloudFormation exports. It reads from `process.env[envKey]`, an explicit `value`, or `generateSecretString`, and supports the same SCREAMING_SNAKE_CASE shorthand as `JaypieEnvSecret`. Accepts `roleTag`/`vendorTag`/`removalPolicy` like `JaypieEnvSecret`.

```typescript
import { JaypieSecret } from "@jaypie/constructs";

// Reads process.env.MY_API_KEY (throws ConfigurationError if unset)
new JaypieSecret(this, "MY_API_KEY");

// Explicit value or generated string
new JaypieSecret(this, "DbPassword", {
  envKey: "DB_PASSWORD",
  generateSecretString: { excludePunctuation: true, passwordLength: 32 },
});
```

`JaypieEnvSecret` extends `JaypieSecret` and is accepted anywhere a `JaypieSecret` is (including `JaypieLambda` `secrets`). `JaypieEnvSecret` is deprecated and will be removed in 2.0.

Synth throws `ConfigurationError` whenever a declared secret source produces no secret string, so a blank credential never defers to runtime. A source is declared by `envKey` or by passing a `value` key, and an empty string counts as empty — `{ value: process.env.MISSING }` fails at synth. A construct with no declared source still creates a secret with a CDK-generated value, preserving the placeholder pattern. `JaypieEnvSecret` skips the guard in consumer environments, where the secret is imported.

`external: true` creates an empty secret: no `SecretString`, and the `GenerateSecretString` CDK adds by default is removed with a property deletion override. The value never enters the template, assets bucket, `cdk.out`, or `cdk diff`. `envKey` still names the runtime variable but is never read. A `CfnOutput` (`ExternalArn`) described by the `envKey` (or id) carries the ARN for a CI `put-secret-value` step. Combining with `value` or `generateSecretString` throws. `createSecret` holds the shared create path for `JaypieSecret` and `JaypieEnvSecret` (#551).

`JaypieSsoSyncApplication` accepts `googleCredentialsSecret` and `scimEndpointAccessTokenSecret` together and deploys SSOSync as "App only". It creates value secrets for admin email, SCIM URL, region, and identity store ID, and passes six complete ARNs in `CrossStackConfig` in the order SSOSync reads them: credentials, admin email, SCIM URL, SCIM token, region, identity store ID. A secret without `secretFullArn` throws. The literal path stays and warns `@jaypie/constructs:ssoSyncLiteralCredentials`. The SSOSync 2.3.3 `CrossApp` rule checks `App` rather than `App only`, so the SAR template does not validate these parameters (#551).

### Lambda with Non-Secret Variables

Lambda caps all environment variables at 4KB combined. `variables` stores
non-secret values in an SSM parameter instead; the handler lifecycle hydrates
them into `process.env` at cold start, so application code reads
`process.env.X` with no resolver function.

```typescript
new JaypieLambda(this, "Handler", {
  code: "dist",
  handler: "index.handler",
  variables: {
    APP_ASSET_BUCKET: bucket.bucketName,
    APP_JOB_QUEUE_URL: queue.queueUrl,
  },
});
```

Accepts the same shapes as `environment` (object, array of `process.env` keys,
or a mixed array). The parameter is named
`/{PROJECT_ENV}/{PROJECT_KEY}/{PROJECT_NONCE}/{path within stack}/variables`
and uses intelligent tiering, allowing up to 8KB. Only the
`CDK_ENV_VARIABLES` pointer occupies the Lambda environment. Secrets belong in
`secrets`; the runtime refuses `SECRET_` prefixed keys from the bundle.

### Provider/Consumer Secrets Pattern

```typescript
// In sandbox stack (provider)
new JaypieEnvSecret(this, "SharedSecret", { provider: true, value: "secret-value" });

// In personal build (consumer) - automatically imports from sandbox
new JaypieEnvSecret(this, "SharedSecret"); // consumer: true auto-detected
```

### Shared Certificate (swap constructs without teardown)

```typescript
import { JaypieCertificate, JaypieDistribution, JaypieApiGateway } from "@jaypie/constructs";

// Create standalone certificate
const cert = new JaypieCertificate(this, "ApiCert", {
  domainName: "api.example.com",
  zone: "example.com",
});

// Use with any certificate-accepting construct
new JaypieDistribution(this, "Dist", { handler: api, certificate: cert });
// OR swap to ApiGateway without recreating certificate
new JaypieApiGateway(this, "Api", { handler: lambda, certificate: cert });

// Certificate also auto-shared when using certificate: true with same domain
// JaypieDistribution and JaypieApiGateway share stack-level certificates
```

## Helper Functions

| Function | Description |
|----------|-------------|
| `constructStackName(key?)` | Generate stack name from env vars |
| `constructTagger(construct)` | Apply standard tags to construct |
| `constructEnvName(name)` | Generate environment-prefixed name (no sponsor segment) |
| `constructName(name, opts?)` | Generate sponsor-first name: `{sponsor}-{env}-{key}-{name}-{nonce}`; honors `PROJECT_SPONSOR`, accepts `{ sponsor, env, key, nonce }` overrides |
| `constructParameterName(scope, opts?)` | Generate SSM path `/{env}/{key}/{nonce}/{path within stack}[/{name}]` |
| `envHostname()` | Get hostname from environment (supports `CDK_ENV_PERSONAL` as leading prefix) |
| `githubOidcSubjects(opts)` | GitHub OIDC `sub` patterns (plain and id-embedded) for a repository or organization |
| `isEnv(env)` / `isProductionEnv()` / `isSandboxEnv()` | Environment checks |
| `isValidHostname(str)` / `isValidSubdomain(str)` | Validation helpers |
| `mergeDomain(subdomain, zone)` | Combine subdomain and zone |
| `resolveCertificate(scope, opts)` | Get or create stack-level certificate (enables sharing) |
| `resolveEnvironment(input)` | Parse environment array/object syntax |
| `resolveHostedZone(scope, { zone })` | Get or import hosted zone |
| `resolveSecrets(scope, input)` | Parse secrets array syntax |
| `addDatadogLayers(fn, opts)` | Add Datadog Lambda layers |
| `extendDatadogRole(scope, opts)` | Extend Datadog IAM role |
| `jaypieLambdaEnv(opts)` | Get standard Lambda environment |

## Dependencies

- `aws-cdk-lib` - AWS CDK core
- `constructs` - CDK constructs library
- `datadog-cdk-constructs-v2` - Datadog CDK integration
- `cdk-nextjs-standalone` - Next.js deployment
- `@jaypie/errors` - Error handling

## Commands

```bash
npm run build      # Build with Rollup
npm run test       # Run tests (vitest run)
npm run typecheck  # TypeScript type checking
npm run lint       # ESLint
npm run format     # Auto-fix lint issues
```

## Key Patterns

1. **Automatic Tagging**: All constructs apply consistent tags (env, project, sponsor, role, etc.)
2. **Datadog Integration**: Lambda functions automatically get Datadog layers and forwarding
3. **Environment-Aware**: Constructs adapt behavior based on `PROJECT_ENV` (e.g., provider/consumer secrets)
4. **Interface Implementation**: Constructs implement CDK interfaces (IFunction, IQueue, IDistribution) for composability
5. **Node.js 24**: Default runtime is `nodejs24.x`
6. **Flexible Constructor Signatures**: Some constructs support multiple calling patterns:
   - `(scope)` - uses environment defaults
   - `(scope, props)` - ID auto-generated from key property (e.g., domain name)
   - `(scope, id, props)` - explicit ID

### Flexible Constructor Pattern

Constructs like `JaypieCertificate` support flexible constructor signatures for convenience:

```typescript
// Minimal - uses environment variables
new JaypieCertificate(this);

// With options - ID auto-generated as "JaypieCert-{domain}"
new JaypieCertificate(this, {
  domainName: "api.example.com",
  zone: "example.com",
});

// Explicit ID - when you need specific construct ID
new JaypieCertificate(this, "MyApiCert", {
  domainName: "api.example.com",
  zone: "example.com",
});
```

The certificate is created at the stack level via `resolveCertificate()` and cached by domain. This means multiple constructs using the same domain share the same certificate, enabling seamless swapping between constructs like `JaypieDistribution` and `JaypieApiGateway` without recreating the certificate.
