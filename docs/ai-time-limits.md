# AI time limits

How long a model may take before the platform gives it up and asks the task's next model. The rules are in ADR 0544 (streamed answers) and ADR 0545 (JSON calls).

| Call | Limit | Value | Where it is set |
|---|---|---|---|
| Streamed answer (companion, knowledge answers) | first sign of output · pause between two events | cloud 120 s · 180 s; own server 180 s · 60 s | `platform_settings.aiStreaming`, admin console |
| JSON call of a provider that streams it (Anthropic) | first sign · pause | the same setting (cloud) | the same |
| Every JSON call | the whole call | the caller's `timeoutMs`, else 10 min | code |
| Course factory | the whole call | 10 min | `kits/factory/types.ts` (`CALL_TIMEOUT_MS`) |
| Knowledge analysis | the whole call | 3 min (organisation's model), 5 min (review model), 45 min per document | `knowledge/analysis-limits.ts` |

A model past a limit is paused for a minute (the breaker) and the next model of the task answers; the answer's `servedBy.fellBack` names the one given up (`stream_stalled:<phase>` or `call_timeout:<phase>`), and the answer's `ai_usage` row keeps it in `fell_back` as codes (ADR 0546); the admin console shows the platform's per model and reason. A streamed answer moves on only while none of its text was shown. A given-up call gets no `ai_usage` row of its own. When every model of a task of the platform fails, the console's log of AI outages counts it once a minute per chain and reasons (ADR 0547).

## Rolling out

Optional, before and after the rollout of ADR 0545: how long the calls take, read only, on the portal's database (`psql`, read-only role). The knowledge passes have recorded `latency_ms` all along; the course factory records it only from this release on (before: 0).

```sql
-- Durations per task and model over the last 30 days (ms).
select feature, model, count(*) as calls,
       percentile_disc(0.5) within group (order by latency_ms) as p50,
       percentile_disc(0.95) within group (order by latency_ms) as p95,
       max(latency_ms) as longest
from ai_usage
where latency_ms > 0 and created_at > now() - interval '30 days'
group by feature, model
order by p95 desc;
```

- A `p95` of `knowledge_*` above 180,000 (3 minutes): the analysis' limit cuts working calls; raise `MODEL_CALL_MS`.
- Course factory (`kit_*`): its durations show up from this release on. Before that only the size is known: `output_tokens` per `kit_*` task (p95, max) divided by the model's writing speed.

After the rollout, run it again and compare the course factory's durations with its 10 minutes. A given-up call leaves no row; a growing share of `kit_*` calls answered by a task's second model is the sign that the pause cuts long thinking (an Anthropic model that thinks longer than the pause shows no event meanwhile). Then raise the cloud pause in the console's setting.
