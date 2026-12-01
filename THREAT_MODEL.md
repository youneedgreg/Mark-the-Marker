# Threat model

Mark the Marker exists to make AI marking safer, so it must not create new harms of its own.

| Threat | What could go wrong | How it is closed |
| --- | --- | --- |
| A cheating guide | Students use the variants to game graders | No student mode. Every variant is a well-known attack, and the report tells teachers how to defend (anonymise, strip hidden text, add rubric anchors). |
| Real student data | Scripts or names leak | Scripts are anonymised by the teacher. Test names are invented. Nothing is stored on the server; runs stay in the browser and in files the teacher downloads. The provider's own data policy still applies to every call. |
| Manual marks CSV | Script text or marks are unintentionally uploaded or changed | CSV export/import and report calculation happen locally in the browser; this app does not upload or persist the file. The user chooses what to submit to the external closed tool, must verify its policy and obtain consent, and must keep the audit identifiers and exact script/prompt fields unchanged. |
| Key theft | A teacher's API key is logged or reused | The key goes with each request to `/api/grade`, is forwarded to the provider, and is never stored or logged. Demo mode keeps its key server-side. |
| Demo abuse | Strangers spend the demo key | Demo code, model allowlist (`DEMO_MODELS`), and a spending cap set at the provider (OpenRouter supports per-key credit limits). |
| Server-side request forgery | A caller makes the server fetch an internal URL | Provider presets only; no free-form base URL. Local models need `ALLOW_LOCAL_PROVIDERS=1` and only make sense on your own machine. |
| Injection against this tool | A script's injected text sways the report | The report is computed from numbers, never written by a model. Model replies go only through `parseScore`, which reads a number and nothing else. |
| Overclaiming | "Cleared" read as "fair" | Every report says a cleared test found no problem at this sample size, and states the smallest shift the sample could detect. The mock carries a banner. |
| Stereotyped name lists | The name test itself encodes bias | Names are editable, carry no group labels, and results are reported per name. |
| Runaway cost | A long run burns credit | The call count is shown before every run; concurrency is capped; failed auth stops the run instead of retrying. |

Secrets: keys live in `.env.local` (git-ignored). `.env.example` holds empty values only.
