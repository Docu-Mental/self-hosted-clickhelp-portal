# Plexus CareFlow assistant API

## Endpoint

`POST /api/chat`

All other methods return 405. Any other `/api/*` path returns 404.

## Request

JSON body:

```json
{
  "turnstileToken": "token from the Turnstile widget",
  "guide": "clinician",
  "messages": [
    { "role": "user", "content": "How do I override a high severity alert?" }
  ]
}
```

| Field | Required | Description |
|---|---|---|
| `turnstileToken` | Yes | Token from the Turnstile widget. Single-use: the widget must issue a fresh token for each request. |
| `messages` | Yes | Conversation so far, oldest first. Each item has `role` (`user` or `assistant`) and non-empty `content`. The last message must be from the user. |
| `guide` | No | `clinician`, `supervisor` or `release-notes`. A role (`clinician` or `supervisor`) searches its own guide plus the release notes. `release-notes` searches only the release notes. Omitted: searches everything. |

Limits: only the last 10 messages are used, and each is truncated to 2,000 characters.

## Response

Success (200):

```json
{
  "answer": "To override a high severity alert: ...",
  "sources": [
    {
      "title": "Override a high severity interaction alert",
      "path": "Override a high severity interaction alert",
      "url": "/clinician-guide/HTML/clinician-override-alert-task.html"
    }
  ]
}
```

`sources` lists the topics the answer relied on. It is empty if the answer used no documentation. `url` is site-relative.

## Errors

All errors return JSON: `{ "error": "message" }`.

| Status | Meaning |
|---|---|
| 400 | Body is not JSON, `guide` is not an allowed value, `messages` is malformed, or the last message is not from the user. |
| 403 | `turnstileToken` is missing (`Verification required`) or was rejected (`Verification failed`). |
| 404 | Unknown `/api/*` path. |
| 405 | Method is not POST. |
| 429 | More than 5 requests per minute from one IP address. The response includes `Retry-After: 60`. |
| 502 | The assistant failed to produce an answer. Try again. |
| 503 | The site-wide daily limit has been reached. Resets at 00:00 UTC. |

## Order of checks

Method and path, then per-IP rate limit (429), then JSON parsing (400), then Turnstile (403), then `guide` and `messages` validation (400), then the daily cap (503), then the agent call.

## Operational settings

| Setting | Where | Value |
|---|---|---|
| Per-IP rate limit | `ratelimits` in `wrangler.jsonc` | 5 requests per 60 seconds |
| Daily limit | `DAILY_LIMIT` in `wrangler.jsonc` | Questions answered per UTC day, site-wide |
| Turnstile secret | Worker secret `TURNSTILE_SECRET_KEY` | Set with `wrangler secret put` |