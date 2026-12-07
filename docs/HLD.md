# Academy — High-Level Design (HLD)

| | |
|---|---|
| **Document** | High-Level Design, v1.0 |
| **Status** | Original target design; superseded where the ADRs decided otherwise |
| **Date** | 2026-10-05 |
| **Scope** | Unified learning platform: Live Webinars, Asynchronous Video, Self-Paced Learning, AI Mentoring, Collaborative Workspaces |

> **Read this as the starting design, not as the built system.** The platform was built step by step, and the architecture decision records chose leaner equivalents for much of what is drawn here: PostgreSQL with row-level security, Redis streams and one server with systemd and nginx instead of Kafka, Temporal, Kubernetes, ClickHouse and OpenSearch; a self-hosted LiveKit server for live video; vendor-neutral AI connections per organisation. The open questions at the end were answered by ADRs. What exists today: [What Academy does](features.md); what is left: [Future features](future-features.md). The split between the portal and the admin console (the schemas `public`, `platform`, `admin` and `site`): [architecture](architecture.md), ADR 0478.

---

## Table of Contents

1. [Purpose, Goals & Non-Goals](#1-purpose-goals--non-goals)
2. [Design Principles](#2-design-principles)
3. [The Unified Learning Flywheel](#3-the-unified-learning-flywheel)
4. [System Context](#4-system-context)
5. [Logical Architecture](#5-logical-architecture)
6. [Service Catalog](#6-service-catalog)
7. [Pillar 1 — Live Webinars](#7-pillar-1--live-webinars)
8. [Pillar 2 — Asynchronous Video](#8-pillar-2--asynchronous-video)
9. [Pillar 3 — Self-Paced Learning](#9-pillar-3--self-paced-learning)
10. [Pillar 4 — AI & Human Mentoring](#10-pillar-4--ai--human-mentoring)
11. [Pillar 5 — Collaborative Workspaces & Labs](#11-pillar-5--collaborative-workspaces--labs)
12. [Cross-Cutting: Real-Time Fabric](#12-cross-cutting-real-time-fabric)
13. [Cross-Cutting: Event Backbone & Async Processing](#13-cross-cutting-event-backbone--async-processing)
14. [Data Architecture](#14-data-architecture)
15. [Analytics Engine](#15-analytics-engine)
16. [Standards & Interoperability](#16-standards--interoperability)
17. [Frontend Architecture](#17-frontend-architecture)
18. [Security, Privacy & Compliance](#18-security-privacy--compliance)
19. [Non-Functional Requirements](#19-non-functional-requirements)
20. [Deployment Topology](#20-deployment-topology)
21. [Observability & Operations](#21-observability--operations)
22. [Technology Stack Summary](#22-technology-stack-summary)
23. [Delivery Roadmap](#23-delivery-roadmap)
24. [Risks & Open Questions](#24-risks--open-questions)

---

## 1. Purpose, Goals & Non-Goals

### 1.1 Purpose
This document describes the high-level architecture of **Academy**, a web-based learning platform that unifies real-time synchronous delivery, asynchronous video, adaptive self-paced learning, AI/human mentoring and collaborative workspaces into **one cohesive learning workflow**, rather than five bolted-together tools.

### 1.2 Goals
| # | Goal | Measurable outcome |
|---|------|--------------------|
| G1 | Every learning artifact flows into every other pillar | A live session is searchable, chaptered, quiz-enriched and RAG-indexed **≤ 30 min** after it ends |
| G2 | Adaptive, mastery-based progression | Skill paths re-plan after every assessment event (< 2 s) |
| G3 | Grounded, safe AI mentoring | ≥ 95 % of AI answers cite course sources; hallucination rate < 2 % on eval set |
| G4 | Real-time collaboration at scale | 10 k concurrent attendees per webinar; 50 concurrent editors per canvas/doc |
| G5 | Standards-compliant | SCORM 1.2/2004, xAPI, cmi5, LTI 1.3 import/export |
| G6 | Works anywhere | Offline-capable PWA, responsive, WCAG 2.2 AA |

### 1.3 Non-Goals (v1)
- Native mobile apps (PWA first; native wrappers later).
- Building our own LLM foundation model (we orchestrate hosted/open models).
- Payment/e-commerce marketplace (integrate via Stripe, out of core scope).
- Full HR/LMS replacement features (payroll, compliance HR records).

---

## 2. Design Principles

1. **Event-first integration.** Pillars never call each other synchronously for side-effects; they publish domain events (`session.ended`, `video.indexed`, `assessment.scored`) and react. This is what makes the "flywheel" possible without tight coupling.
2. **One content model.** Every piece of learning material — live recording, uploaded video, micro-unit, whiteboard, document — is a **Learning Object (LO)** with shared metadata, skill tags, transcript and embeddings.
3. **One learner model.** A single **Learner Knowledge State** (mastery per skill, memory/decay parameters, preferences) is consumed by the path engine, AI mentor, practice generator and analytics.
4. **Every interaction is an xAPI statement.** Telemetry is standardised at the source, feeding the LRS, analytics and adaptivity uniformly.
5. **Real-time where it matters, eventual elsewhere.** Media and co-editing use dedicated low-latency planes; everything else is eventually consistent via the event bus.
6. **Tenant-isolated, privacy by design.** Multi-tenant SaaS with per-tenant data partitioning, EU data residency, and minimal PII in AI prompts.
7. **Build vs. buy pragmatism.** Use proven OSS/managed components for commodity problems (SFU, CRDT, transcoding, search) and invest engineering in the learning intelligence.

---

## 3. The Unified Learning Flywheel

The defining characteristic of the platform: outputs of one pillar are inputs to the next.

```mermaid
flowchart LR
    L[1. Live Webinar] -- recording + transcript + chat + polls + Q&A --> P[[AI Media Pipeline]]
    P -- chapters, keyframes, quizzes, search index --> V[2. On-Demand Video]
    P -- embeddings + knowledge chunks --> K[(Knowledge Base / Vector Index)]
    V -- micro-clips become knowledge objects --> S[3. Self-Paced Paths]
    S -- assessment results --> LM[(Learner Knowledge State)]
    LM -- weak skills --> M[4. AI Mentor & Human Mentors]
    K -- RAG grounding --> M
    M -- practice drills, study plan, lab assignments --> W[5. Workspaces & Labs]
    W -- artifacts, whiteboards, code submissions --> P
    W -- peer activity / mastery evidence --> LM
    LM -- cohort gaps --> L
    Q[Unanswered live Q&A] -.-> M
```

**Concrete end-to-end example**

1. An instructor runs a live webinar *"Kubernetes Networking"*. Questions are upvoted; three are left unanswered.
2. When the host ends the session, the recording, transcript, chat, poll results and Q&A log are emitted as `session.ended`.
3. The **Media Pipeline** transcodes to HLS/DASH, generates chapters, extracts keyframes/slides, produces in-video quiz candidates, and indexes transcript segments into search and the vector store.
4. The recording appears in the on-demand library and is auto-linked as a Knowledge Object in the *"K8s Fundamentals"* skill path.
5. The unanswered questions are answered by the **AI Mentor** (grounded in the recording + course docs) and posted back to the session's Q&A thread, flagged for instructor verification.
6. A learner who failed the poll on *Services vs. Ingress* gets that concept's mastery lowered; their path inserts a 5-minute micro-clip and the mentor generates a targeted drill.
7. The drill opens a pre-provisioned **lab sandbox**; the learner's solution is auto-graded; mastery evidence flows back into the Learner Knowledge State.
8. Analytics show the instructor that 40 % of the cohort struggled with Ingress — the next webinar agenda is seeded with it.

---

## 4. System Context

```mermaid
flowchart TB
    subgraph Users
        LR[Learner]
        IN[Instructor / Author]
        MN[Human Mentor]
        AD[Tenant Admin]
    end

    ACA((Academy Platform))

    LR --> ACA
    IN --> ACA
    MN --> ACA
    AD --> ACA

    ACA <--> IDP[Enterprise IdP<br/>SAML / OIDC / SCIM]
    ACA <--> LLM[LLM Providers<br/>hosted + self-hosted]
    ACA <--> CAL[Calendars<br/>Google / Microsoft 365]
    ACA <--> LMS[External LMS / LXP<br/>LTI 1.3, SCORM, xAPI LRS]
    ACA <--> HRIS[HRIS / Skills taxonomy<br/>e.g. ESCO, Workday]
    ACA --> NOTIF[Email / Push / SMS]
    ACA <--> STOR[Object Storage + CDN]
    ACA <--> GIT[Git providers<br/>for lab templates]
```

---

## 5. Logical Architecture

```mermaid
flowchart TB
    subgraph Client["Client Tier"]
        WEB[Web App / PWA<br/>Next.js + React]
        SW[Service Worker<br/>offline cache + sync queue]
    end

    subgraph Edge["Edge Tier"]
        CDN[CDN<br/>static, HLS/DASH segments]
        WAF[WAF + DDoS + Bot mgmt]
        TURN[TURN / STUN<br/>edge relays]
    end

    subgraph Access["Access Tier"]
        GW[API Gateway<br/>authN, rate limit, routing]
        BFF[GraphQL BFF<br/>federated schema]
        RTG[Real-time Gateway<br/>WebSocket / SSE]
    end

    subgraph Media["Media Plane"]
        SFU[SFU Cluster<br/>WebRTC, simulcast/SVC]
        EGR[Egress / Recorder<br/>composite + track recording]
        LIVE[Live Transcription<br/>+ Translation]
    end

    subgraph Domain["Domain Services"]
        ID[Identity & Tenant]
        CAT[Catalog & Content]
        SES[Live Session]
        ENG[Engagement<br/>polls, Q&A, chat]
        VID[Video Library]
        PATH[Skill Path & Adaptivity]
        ASM[Assessment]
        MENT[Mentoring & Booking]
        AIM[AI Mentor Orchestrator]
        COL[Collaboration<br/>canvas, docs, hubs]
        LAB[Lab / Sandbox]
        NOTI[Notifications]
        SRCH[Search]
        LRS[LRS / Telemetry]
    end

    subgraph Async["Async Processing"]
        BUS[(Event Bus<br/>Kafka)]
        WF[Workflow Engine<br/>Temporal]
        MP[Media Pipeline Workers<br/>GPU + CPU pools]
    end

    subgraph AI["AI Platform"]
        GWAI[LLM Gateway<br/>routing, guardrails, caching]
        EMB[Embedding Service]
        EVAL[Eval & Safety]
    end

    subgraph Data["Data Tier"]
        PG[(PostgreSQL<br/>OLTP, per-domain schemas)]
        RD[(Redis<br/>presence, cache, pub/sub)]
        OS[(OpenSearch<br/>full-text + transcripts)]
        VEC[(Vector DB<br/>pgvector / Qdrant)]
        GR[(Graph DB<br/>Neo4j - skills)]
        OBJ[(Object Store<br/>S3-compatible)]
        CH[(ClickHouse<br/>analytics)]
    end

    WEB --> CDN
    WEB --> WAF --> GW
    GW --> BFF
    GW --> RTG
    WEB <-. WebRTC .-> TURN <-.-> SFU
    BFF --> Domain
    RTG <--> RD
    SFU --> EGR --> OBJ
    SFU --> LIVE
    Domain --> BUS
    BUS --> WF --> MP
    MP --> OBJ
    AIM --> GWAI
    MP --> EMB --> VEC
    Domain --> PG
    SRCH --> OS
    PATH --> GR
    LRS --> CH
    BUS --> CH
```

### 5.1 Tier responsibilities

| Tier | Responsibility |
|------|---------------|
| **Client** | SPA/PWA rendering, media capture/playback, local-first CRDT docs, offline queue (IndexedDB) |
| **Edge** | Static asset + video segment delivery, TLS termination, WAF, TURN relays geographically close to users |
| **Access** | Single authenticated entry point; GraphQL federation for queries/mutations; persistent WebSocket connections for real-time |
| **Media plane** | Selective Forwarding Units for interactive rooms; HLS/LL-HLS fan-out for very large audiences; recording |
| **Domain services** | Bounded contexts owning their data, exposing gRPC internally and GraphQL subgraphs externally |
| **Async processing** | Durable, retryable multi-step workflows (transcode → transcribe → index → enrich) |
| **AI platform** | Central LLM access with guardrails, cost control, model routing, prompt registry and evals |
| **Data** | Polyglot persistence chosen per access pattern (see §14) |

---

## 6. Service Catalog

| Service | Bounded context / key responsibilities | Primary store | Key events published |
|---|---|---|---|
| **Identity & Tenant** | Users, orgs, roles (RBAC + ABAC), SSO, SCIM provisioning, consent | PostgreSQL | `user.created`, `tenant.configured` |
| **Catalog & Content** | Courses, modules, Learning Objects, versioning, authoring, skill tagging, SCORM/cmi5 package import | PostgreSQL, Object store | `lo.published`, `course.updated` |
| **Live Session** | Scheduling, rooms, stage/backstage, breakout orchestration, roles, recording control | PostgreSQL, Redis | `session.started`, `session.ended`, `breakout.opened` |
| **Engagement** | Polls, Q&A w/ upvoting, chat threads, reactions, handouts | Redis (hot), PostgreSQL (cold) | `poll.closed`, `question.asked`, `question.unanswered` |
| **Video Library** | Video assets, renditions, chapters, overlays, in-video checks, playback state | PostgreSQL, Object store | `video.ready`, `video.watched` |
| **Media Pipeline** | Transcode, ASR, diarization, translation, chaptering, keyframes, OCR, quiz generation | Object store, Temporal | `media.transcoded`, `media.indexed`, `media.enriched` |
| **Search** | Unified search over catalog, transcripts (timestamp-level), docs, discussions; hybrid lexical + semantic | OpenSearch, Vector DB | — |
| **Skill Path & Adaptivity** | Skill graph, learner knowledge state, path planning, spaced repetition scheduling | Neo4j, PostgreSQL | `path.replanned`, `review.due` |
| **Assessment** | Item bank, quizzes, diagnostics, auto-grading (incl. code), rubric grading, IRT calibration | PostgreSQL | `assessment.scored`, `mastery.updated` |
| **AI Mentor Orchestrator** | Tutor conversations, RAG, study plans, practice generation, assignment feedback, memory | PostgreSQL, Vector DB | `practice.generated` (answers raise no event: ADR 0138) |
| **Mentoring & Booking** | Mentor profiles, matching, availability, booking, session notes, review workflows | PostgreSQL | `mentoring.booked`, `review.completed` |
| **Collaboration** | Whiteboards, docs, project hubs, files, discussions; CRDT sync + persistence | PostgreSQL, Object store, Redis | `hub.updated`, `artifact.saved` |
| **Lab / Sandbox** | Ephemeral isolated dev environments, templates, auto-grading hooks, snapshots | Kubernetes, Object store | `lab.started`, `lab.submitted` |
| **LRS / Telemetry** | xAPI statement ingestion/validation, cmi5 launch, statement forwarding | ClickHouse, PostgreSQL | `xapi.statement` |
| **Analytics** | Dashboards, heatmaps, drop-off, completion probability models | ClickHouse, Feature store | `risk.flagged` |
| **Notifications** | Email, push, in-app, digest, quiet hours, localisation | PostgreSQL, Redis | — |

---

## 7. Pillar 1 — Live Webinars

### 7.1 Features → components

| Feature | Component(s) |
|---|---|
| Multi-speaker stage, backstage/green room | Live Session svc + SFU room with role-based publish permissions |
| Breakout rooms without re-joining | SFU **sub-rooms within one signalling session**; client switches subscriptions, keeps one PeerConnection |
| Real-time polls, upvoted Q&A, threaded chat, reactions | Engagement svc over Real-time Gateway (Redis Streams + CRDT counters for votes) |
| Instant downloadables | Handout = pre-signed object-store URL pushed via WS event |
| Live auto-transcription + translation | Audio fork from SFU → streaming ASR → MT → caption track over WebRTC DataChannel / WS |
| Stream-to-asset pipeline | Egress recorder → object store → `session.ended` → Temporal workflow |

### 7.2 Media architecture — hybrid delivery

Interactive participants (speakers, breakout members, ≤ ~500 per room) use WebRTC via the SFU. Large audiences (up to 10 k+ per session; 100 k with CDN) receive **LL-HLS** (2–4 s latency) produced by an egress composer, and are promoted to WebRTC instantly when brought on stage ("raise hand → join stage").

```mermaid
flowchart LR
    SP1[Speaker A] -- WebRTC --> SFU
    SP2[Speaker B] -- WebRTC --> SFU
    SFU -- simulcast layers --> IA[Interactive attendees<br/>WebRTC ≤500/room]
    SFU --> CMP[Egress Compositor]
    CMP -- LL-HLS --> CDN --> VA[Viewer audience<br/>10k–100k]
    CMP --> REC[(Recording<br/>object store)]
    SFU -- audio fork --> ASR[Streaming ASR] --> MT[Machine Translation] --> CAP[Captions<br/>via WS/DataChannel]
    SFU <-- cascade --> SFU2[SFU in other region]
```

- **SFU:** LiveKit (or mediasoup) cluster, Kubernetes-hosted, autoscaled by room count/bitrate; **cascading** between regions so speakers in EU and US each connect to their nearest node.
- **Codecs:** VP8/H.264 simulcast, AV1/VP9 SVC where supported; Opus with DTX/FEC.
- **TURN:** coturn at the edge (TCP/TLS 443 fallback for corporate firewalls).
- **Recording:** both *composite* (what viewers saw) and *per-track* (for speaker-specific clips & diarization ground truth).

### 7.3 Breakout room flow (no re-join)

```mermaid
sequenceDiagram
    participant H as Host
    participant LS as Live Session svc
    participant RTG as Real-time Gateway
    participant C as Attendee client
    participant SFU
    H->>LS: openBreakouts(strategy=auto, n=8, duration=15m)
    LS->>LS: assign attendees (random / skill-balanced / manual)
    LS-->>RTG: breakout.opened {assignments}
    RTG-->>C: you → room 3 (token with new grants)
    C->>SFU: update subscription (same PeerConnection, new track set)
    Note over C,SFU: main-stage tracks unsubscribed, breakout tracks subscribed<br/>~300 ms switch, no ICE renegotiation of transport
    LS-->>RTG: breakout.closing (60s warning)
    LS-->>RTG: breakout.closed
    C->>SFU: resubscribe to main stage
    LS->>LS: persist breakout whiteboards → Collaboration hub
```

Skill-balanced assignment uses the Learner Knowledge State to mix strong/weak learners per group (optional).

### 7.4 Engagement data model (hot path)

- **Q&A:** Redis sorted set per session (`score = upvotes`, tie-break by time); writes are idempotent per (user, question). Moderation states: `pending → visible → answered | dismissed`.
- **Polls:** counters in Redis (`HINCRBY`), results broadcast at ≤ 4 Hz to avoid fan-out storms; final results persisted on close.
- **Chat:** Redis Streams per channel, threaded via `parent_id`; message persistence async to PostgreSQL; profanity/PII filter inline.
- At session end, all engagement data is snapshotted into the session's asset bundle for the pipeline.

### 7.5 Stream-to-asset pipeline trigger
On `session.ended`, the Live Session service emits a single event referencing: composite recording, per-track recordings, transcript (live, low-quality draft), chat log, Q&A log, poll results, shared slides/handouts and breakout whiteboards. The **Media Pipeline** (§8.3) takes over.

---

## 8. Pillar 2 — Asynchronous Video

### 8.1 Features → components

| Feature | Component(s) |
|---|---|
| Dynamic chaptering | Pipeline: transcript topic segmentation (LLM) + slide/scene change detection |
| Interactive overlays (quizzes in video) | Video Library *overlay track* (JSON cue list, like WebVTT metadata) rendered by custom player |
| Variable speed w/ pitch correction | Client-side: Web Audio / `preservesPitch` + WSOLA fallback worklet |
| Transcript-based search with jump-to-timestamp | Search svc indexes transcript segments with `start_ms`/`end_ms`; deep link `?t=` |
| Slide overlays, contextual links | Keyframe/OCR → slide detection; entity linking → glossary / docs |
| In-video knowledge checks | Overlay cue with `pause=true`, `gate=true`; answers → Assessment svc |
| Adaptive bitrate | HLS + DASH (CMAF, single set of fMP4 segments) |

### 8.2 Player architecture
- Built on **Shaka Player** (HLS + DASH, DRM-ready via Widevine/FairPlay/PlayReady when required).
- Layers: video surface → caption layer (multi-language WebVTT) → overlay layer (quizzes, links, slide thumbnails) → chapter timeline with **engagement heatmap**.
- Emits xAPI *video profile* statements (`played`, `paused`, `seeked`, `completed`, `interacted`) batched every 10 s.
- Resume position synced per user across devices (and stored offline).

### 8.3 AI Media Pipeline (shared by uploads, live recordings, lab recordings)

Orchestrated as a **Temporal workflow** — each step idempotent, retryable, observable; steps fan out in parallel where independent.

```mermaid
flowchart TB
    IN([Source: upload / session.ended / screen-record]) --> PROBE[Probe & validate]
    PROBE --> TC[Transcode → CMAF ladder<br/>1080p/720p/480p/360p + audio]
    PROBE --> AUD[Extract audio]
    AUD --> ASR[Batch ASR high-accuracy<br/>+ diarization + word timestamps]
    ASR --> TR[Translate captions<br/>N languages]
    PROBE --> KF[Scene detection & keyframes]
    KF --> OCR[Slide OCR + code-on-screen detection]
    ASR --> SEG[Topic segmentation → chapters]
    OCR --> SEG
    SEG --> SUM[Summaries, key takeaways, glossary]
    SEG --> QG[Quiz item generation<br/>→ Assessment draft bank]
    SEG --> SKL[Skill tagging<br/>map to skill graph]
    ASR --> CHUNK[Chunk transcript + slides + chat]
    CHUNK --> EMB[Embed] --> VEC[(Vector index)]
    CHUNK --> OSI[(Search index<br/>timestamped segments)]
    TC --> PUB{Human review<br/>required?}
    SUM --> PUB
    QG --> PUB
    SKL --> PUB
    PUB -- auto-publish policy --> READY([video.ready + lo.published])
    PUB -- review queue --> AUTH[Instructor review UI] --> READY
```

**SLOs:** 60-min recording → playable in ≤ 10 min (720p first, rest progressive); fully enriched in ≤ 30 min.

**Compute:** CPU pool for transcoding (or managed MediaConvert-class service), GPU pool for ASR (Whisper-class), OCR and embeddings; KEDA autoscaling on queue depth; spot instances for non-urgent backfills.

**Quality guardrails:** AI-generated quiz items and chapters are tagged `ai_generated`, confidence-scored; low-confidence items go to the instructor review queue; tenants choose auto-publish policy.

### 8.4 Semantic video search
Hybrid retrieval: BM25 over transcript text + dense vector kNN, fused with Reciprocal Rank Fusion, re-ranked by a cross-encoder. Results are returned at **segment granularity** (`video_id`, `start_ms`, snippet, thumbnail) so a click jumps to the exact moment. Filters: course, speaker, language, date, skill.

---

## 9. Pillar 3 — Self-Paced Learning

### 9.1 Features → components

| Feature | Component(s) |
|---|---|
| Graph-based adaptive skill paths | Skill Graph (Neo4j) + Path Planner |
| Diagnostic placement | Assessment svc (Computerized Adaptive Testing using IRT) |
| Micro-learning units (3–7 min) + practice | Catalog: Knowledge Objects; clip extraction from long videos via chapters |
| Automated knowledge checks | Assessment svc item bank, auto-grading |
| Spaced repetition | Scheduler using FSRS algorithm per (learner, knowledge component) |
| Offline progress syncing | PWA Service Worker + IndexedDB + sync queue; xAPI statements queued offline |
| SCORM / xAPI / cmi5 | Content runtime + LRS (§16) |

### 9.2 Knowledge model

```mermaid
erDiagram
    SKILL ||--o{ SKILL : "prerequisite_of"
    SKILL ||--o{ KNOWLEDGE_COMPONENT : "decomposes_into"
    KNOWLEDGE_COMPONENT }o--o{ LEARNING_OBJECT : "taught_by"
    KNOWLEDGE_COMPONENT }o--o{ ASSESSMENT_ITEM : "measured_by"
    LEARNER ||--o{ MASTERY_STATE : has
    MASTERY_STATE }o--|| KNOWLEDGE_COMPONENT : for
    LEARNER ||--o{ GOAL : sets
    GOAL }o--|| SKILL : targets
    LEARNING_OBJECT {
        uuid id
        enum type "video_clip|reading|lab|quiz|scorm|live_recording"
        int duration_s
        float difficulty
        string languages
    }
    MASTERY_STATE {
        float p_mastery "BKT / IRT theta"
        float stability "FSRS"
        float difficulty "FSRS"
        timestamp next_review
        int evidence_count
    }
```

- **Skills** can be imported from external taxonomies (ESCO, O*NET, tenant-defined) and mapped.
- **Knowledge Components (KCs)** are the fine-grained units the system reasons about.

### 9.3 Adaptivity engine

1. **Estimate** — Bayesian Knowledge Tracing per KC (cold start), upgraded to a learned Deep Knowledge Tracing model once enough data exists; IRT θ from diagnostics seeds priors.
2. **Plan** — Given goal skill *G*, compute the prerequisite subgraph, drop KCs with `p_mastery ≥ 0.95`, order the remainder topologically, and pick LOs per KC by a scoring function:
   `score = w1·learning_gain + w2·modality_preference + w3·freshness − w4·duration_penalty − w5·already_seen`
3. **Schedule** — FSRS sets `next_review` per mastered KC; due reviews are injected as 2-minute retrieval-practice cards into the daily plan.
4. **React** — any `assessment.scored`, `video.watched` (with in-video check), `lab.submitted` or live-poll result updates mastery → `path.replanned` event within < 2 s (stream processor).

### 9.4 Offline sync

```mermaid
sequenceDiagram
    participant UI
    participant SW as Service Worker
    participant IDB as IndexedDB
    participant API as Sync API
    UI->>SW: pin module for offline
    SW->>API: fetch manifest (LOs, encrypted video segments, items)
    SW->>IDB: store content + license expiry
    Note over UI,IDB: device goes offline
    UI->>IDB: record progress / answers / xAPI statements (ULID ids)
    Note over UI,API: device back online (Background Sync)
    SW->>API: POST /sync batch (idempotent, ordered by ULID)
    API->>API: validate, dedupe, resolve conflicts (max-progress wins, all attempts kept)
    API-->>SW: ack + server deltas (path changes, new reviews)
    SW->>IDB: apply deltas
```

Offline video segments are encrypted with a per-user key and an expiry; quiz answer keys are never shipped to the client — grading of offline attempts happens on sync (instant feedback for practice items uses hashed hints only).

---

## 10. Pillar 4 — AI & Human Mentoring

### 10.1 Features → components

| Feature | Component(s) |
|---|---|
| 24/7 AI tutor, contextual video/document Q&A | AI Mentor Orchestrator + RAG over tenant knowledge base |
| "Ask about this moment" in video | Context injection: current `video_id` + `t ± 90 s` transcript window + current slide |
| Personalized study plans | Orchestrator tool-call into Path Planner + calendar availability |
| Automated assignment feedback | Rubric-driven grading agent + code test results from Lab svc |
| Adaptive practice prompts / synthetic scenarios | Practice Generator using lowest-mastery KCs |
| Memory / context retention | Tiered memory: session, episodic summaries, learner profile facts |
| Human mentor matching, booking, notes, reviews | Mentoring & Booking svc |
| LLM guardrails | LLM Gateway safety layer |

### 10.2 AI Mentor architecture

```mermaid
flowchart TB
    U[Learner message + UI context<br/>course, video t, doc selection] --> ORCH[Mentor Orchestrator<br/>agent loop]
    ORCH --> IG[Input guardrails<br/>prompt-injection, PII redaction, policy]
    IG --> PLAN[Intent & tool planning]
    PLAN --> RET[Retriever]
    RET --> HYB[Hybrid search<br/>vector + BM25, tenant & course ACL filters]
    HYB --> RR[Cross-encoder rerank]
    PLAN --> TOOLS[Tools]
    TOOLS --> T1[getLearnerState]
    TOOLS --> T2[getPath / replan]
    TOOLS --> T3[generatePractice]
    TOOLS --> T4[searchVideoMoments]
    TOOLS --> T5[runCode in sandbox]
    TOOLS --> T6[bookHumanMentor]
    MEM[(Memory<br/>short-term, episodic, profile)] <--> ORCH
    RR --> GEN[LLM Gateway → generation<br/>with citations]
    T1 & T2 & T3 & T4 & T5 & T6 --> GEN
    GEN --> OG[Output guardrails<br/>grounding check, citation verify,<br/>academic-integrity policy, toxicity]
    OG --> RESP[Streamed response<br/>+ citations w/ timestamps]
    OG -- low confidence --> ESC[Escalate: suggest human mentor<br/>/ instructor queue]
```

**RAG details**
- **Corpus:** course docs, LO text, video transcripts (timestamped), slide OCR, instructor-verified Q&A, glossary. Learner's own notes optionally (private scope).
- **Chunking:** structure-aware (headings, chapters); 300–800 tokens with overlap; each chunk carries `tenant_id`, `course_id`, `lo_id`, `acl`, `source_uri`, `start_ms`.
- **ACL enforcement in the retrieval filter**, never post-hoc — a learner can only retrieve content they're entitled to.
- **Citations** are mandatory; answers without supporting chunks fall back to "I'm not sure from the course material — here's general guidance (unverified)" or escalate.

**Pedagogical modes** (tenant/instructor configurable): *Explain*, *Socratic* (guides, never gives final answers on graded work), *Quiz me*, *Review my work*. Graded-assessment contexts automatically force Socratic mode.

**Memory**
- *Short-term:* conversation window.
- *Episodic:* LLM-summarised past sessions, embedded and retrievable.
- *Profile:* structured facts (goals, preferred language, misconceptions observed) — user-visible and deletable ("What the mentor remembers about me").

### 10.3 LLM Gateway
Central service all AI features use. Every call goes to the language model the tenant connected (a hosted vendor with the tenant's key, or the tenant's own OpenAI-compatible server); without one, the tenant's AI features are off. The one exception is the AI learning companion, which serves learners across tenants and uses the platform's own model, set by platform administrators in the database (`platform_ai`) and switched on or off there (ADR 0018).
- **Model routing** by task (small/fast model for classification, guardrails, chaptering; frontier model for tutoring and feedback; self-hosted open model for tenants requiring no external processing).
- **Prompt registry** with versioning, A/B tests.
- **Semantic + exact caching**, per-tenant **token budgets** and rate limits.
- **Safety:** input/output classifiers, PII redaction (names/emails replaced with tokens before leaving the boundary), jailbreak detection.
- **Audit log** of prompts/responses (retention per tenant policy).
- **Fallback chain** across providers for availability.

### 10.4 Evaluation & quality loop
- Offline eval sets per course (golden Q&A, adversarial prompts), run on every prompt/model change (CI gate).
- Online metrics: thumbs up/down, citation click-through, escalation rate, "answer led to correct next attempt" (learning-impact metric).
- LLM-as-judge for groundedness + periodic human review sample.

### 10.5 Assignment feedback workflow

```mermaid
sequenceDiagram
    participant L as Learner
    participant A as Assessment svc
    participant LAB as Lab svc
    participant AI as Feedback Agent
    participant M as Human Mentor
    L->>A: submit assignment (code / essay / diagram)
    A->>LAB: run hidden tests (if code)
    LAB-->>A: test report
    A->>AI: rubric + submission + tests + course refs
    AI-->>A: per-criterion score, comments, line annotations, confidence
    alt high-stakes or low confidence
        A->>M: queue for human review (AI draft pre-filled)
        M-->>A: approve / edit
    end
    A-->>L: feedback + suggested practice
    A--)A: emit assessment.scored → mastery update
```

### 10.6 Human mentorship
- **Matching:** score = skill-gap coverage (mentor expertise ∩ learner weak KCs) + availability overlap + language/time-zone + past ratings + diversity/fairness constraints. Solved as weighted bipartite matching for cohorts; ranked list for self-serve.
- **Booking:** two-way calendar sync (Google/Microsoft Graph), buffer rules, reminders; sessions run on the same SFU (1:1 room) with optional recording → pipeline → private notes.
- **Session notes:** structured template (goals, discussed, action items), AI-drafted from transcript, mentor-approved, linked to learner record.
- **Review workflows:** queue, SLAs, rubric, rework loop.

---

## 11. Pillar 5 — Collaborative Workspaces & Labs

### 11.1 Features → components

| Feature | Component(s) |
|---|---|
| Infinite canvas: sticky notes, shapes, mind maps, grouping | Canvas app (tldraw-style engine) on Yjs CRDT |
| Real-time co-editing for markdown / rich docs | TipTap/ProseMirror + Yjs |
| Code co-editing | Monaco + y-monaco, bound to a lab container |
| Presence indicators | Yjs Awareness protocol (cursors, selections, avatars) |
| Shared sandboxes | Lab svc: per-hub or per-learner isolated containers |
| Persistent team hubs | Collaboration svc: hub = files + canvases + docs + threads + linked sessions |

### 11.2 Why CRDT (Yjs) over OT
- Works **offline and peer-to-peer**, merges deterministically — aligns with the offline-first requirement.
- Single sync engine for canvas, rich-text and code.
- Server is a relay + persistence node, not a transformation authority → horizontally scalable.
- OT is retained only if a third-party embedded editor requires it.

### 11.3 Collaboration sync architecture

```mermaid
flowchart LR
    C1[Client A<br/>Y.Doc] <-- y-websocket --> RTG[Real-time Gateway]
    C2[Client B<br/>Y.Doc] <-- y-websocket --> RTG
    RTG <--> CS[Collab Doc Server<br/>Hocuspocus-style<br/>sticky by doc_id]
    CS <--> RP[(Redis pub/sub<br/>cross-node fan-out)]
    CS -- debounced updates --> PG[(PostgreSQL<br/>update log)]
    CS -- periodic snapshot --> OBJ[(Object store<br/>compacted state)]
    CS -- doc.changed (throttled) --> BUS[(Event bus)]
    BUS --> IDX[Search + RAG indexer]
    BUS --> HIST[Version history / snapshots]
```

- **Routing:** consistent hashing on `doc_id` so a document's live state lives on one node; Redis pub/sub handles overflow & failover.
- **Persistence:** append incremental updates; compact into snapshots every N updates/minutes; named versions for history & restore.
- **Authorization:** checked on connect and on every awareness/role change; read-only clients receive updates but writes are rejected server-side.
- **Large boards:** spatial chunking (viewport-based lazy loading of canvas regions) for > 10 k shapes.
- **AI assist on canvas:** "cluster these sticky notes", "turn this mind map into a study outline", "summarise this brainstorm" — via the AI Mentor orchestrator with canvas content as context.

### 11.4 Lab / Sandbox architecture

```mermaid
flowchart TB
    subgraph K8S[Isolated sandbox node pool - untrusted workloads]
        SB1[gVisor / Kata / Firecracker microVM<br/>per sandbox]
        NP[NetworkPolicy:<br/>egress allow-list only]
        RQ[ResourceQuota:<br/>CPU, RAM, disk, PIDs, TTL]
    end
    REQ[Start lab request] --> LABS[Lab svc]
    LABS --> POOL{Warm pool<br/>for template?}
    POOL -- yes --> ASSIGN[Assign pre-booted sandbox]
    POOL -- no --> CREATE[Create sandbox]
    ASSIGN & CREATE --> K8S
    K8S --> PROXY[Sandbox proxy<br/>terminal, ports, LSP over WS]
    PROXY --> IDE[Browser IDE<br/>Monaco + xterm.js]
    K8S --> GRADE[Grader hooks<br/>tests, checks]
    GRADE --> BUS[(lab.submitted)]
    K8S --> SNAP[(Workspace snapshots<br/>object store)]
```

- **Isolation:** strong sandboxing (gVisor or Firecracker microVMs), dedicated node pool, no access to cluster/service network, egress allow-list (package mirrors), no privileged containers.
- **Lifecycle:** idle timeout → snapshot → stop; resume restores workspace from snapshot; hard TTL.
- **Templates:** defined as container image + init script + grading spec, sourced from Git, versioned per course.
- **Shared sandboxes:** one sandbox bound to a hub; multiple users share terminal (read/write roles) and Yjs-synced editors.
- **Cost control:** warm pool sized by predictive scheduling (upcoming live labs, cohort deadlines), scale-to-zero otherwise.

### 11.5 Persistent team hubs
A **Hub** is a long-lived container aggregating: members & roles, canvases, docs, file library (versioned), threaded discussions, linked live sessions (e.g., breakouts auto-save their boards here), lab sandboxes, task board, and an AI hub assistant scoped to hub content. All hub content is indexed (search + RAG, hub-scoped ACL) so the mentor can answer *"what did our team decide last week about the schema?"*.

---

## 12. Cross-Cutting: Real-Time Fabric

| Channel | Technology | Use |
|---|---|---|
| Media | WebRTC (SFU), LL-HLS | Audio/video, screen share |
| Low-latency messages | WebSocket via Real-time Gateway | Chat, polls, Q&A, presence, notifications, live captions |
| CRDT sync | y-websocket protocol over the same gateway | Canvas, docs, code |
| Server-sent streams | SSE / HTTP streaming | LLM token streaming |
| Background | Web Push | Reminders, review due, mentor replies |

**Real-time Gateway**
- Stateless connection terminators (Node.js/Go, or Centrifugo) behind L4 load balancer; ~100 k connections per node.
- Topic subscription model: `tenant:{t}/session:{s}/qa`, `user:{u}/inbox`, `doc:{d}`.
- Backplane: Redis Cluster pub/sub (NATS JetStream as scale-out option) for cross-node fan-out.
- Presence: Redis with TTL heartbeats.
- Back-pressure: per-topic rate limiting & coalescing (e.g., poll tallies, cursor positions throttled to 20 Hz).
- Auth: short-lived JWT on connect, re-validated on subscribe; per-topic authorization via policy engine.

---

## 13. Cross-Cutting: Event Backbone & Async Processing

### 13.1 Event bus (Kafka)
- **Envelope:** CloudEvents spec, schema in Schema Registry (Avro/Protobuf), `tenant_id` mandatory, partitioned by aggregate id.
- **Outbox pattern:** services write domain change + outbox row in the same DB transaction; Debezium CDC publishes → exactly-once *effect* with idempotent consumers.
- **Key topics:**

| Topic | Producers | Consumers |
|---|---|---|
| `live.session.v1` | Live Session | Media Pipeline, Analytics, Notifications, Collaboration |
| `engagement.v1` | Engagement | Adaptivity (poll answers as evidence), AI Mentor (unanswered Qs), Analytics |
| `media.v1` | Media Pipeline | Video Library, Search, Catalog, Assessment (draft items) |
| `content.v1` | Catalog | Search, RAG indexer, Adaptivity |
| `assessment.v1` | Assessment | Adaptivity, Analytics, AI Mentor, Notifications |
| `learner.state.v1` | Adaptivity | AI Mentor, Mentoring (matching), Analytics, Live Session (balanced breakouts) |
| `collab.v1` | Collaboration, Lab | Search, RAG indexer, Assessment |
| `xapi.statements.v1` | All clients via LRS | Analytics, Adaptivity, external LRS forwarders |

### 13.2 Workflow engine (Temporal)
Used for long-running, multi-step, failure-prone processes: media pipeline, SCORM package import, cohort enrolment, bulk re-indexing, lab provisioning, mentor review SLAs, GDPR erasure across stores.

### 13.3 Stream processing
Flink (or Kafka Streams) jobs for: mastery updates from evidence streams, real-time engagement heatmaps, drop-off detection, live session KPIs.

---

## 14. Data Architecture

### 14.1 Store selection

| Store | Data | Rationale |
|---|---|---|
| **PostgreSQL** (Citus / Aurora) | Users, tenants, catalog, sessions, assessments, bookings, hubs metadata, CRDT update logs | Relational integrity, transactions; schema-per-service; Row-Level Security by `tenant_id` |
| **Redis Cluster** | Presence, session hot state, Q&A ranking, poll counters, rate limits, caches | Sub-ms latency, data structures |
| **OpenSearch** | Full-text: catalog, transcripts (segment docs), discussions, docs | Lexical relevance, faceting, highlighting |
| **Vector DB** (pgvector for start → Qdrant/OpenSearch k-NN at scale) | Chunk embeddings, episodic memory | Semantic retrieval with metadata filters |
| **Neo4j** (or PG + recursive CTEs initially) | Skill graph, prerequisites, LO↔KC mapping | Graph traversals for path planning |
| **ClickHouse** | xAPI statements, playback events, engagement, analytics facts | Columnar, high-ingest, fast aggregations |
| **Object store** (S3-compatible) + CDN | Video renditions, recordings, uploads, SCORM packages, snapshots | Cheap durable blobs, lifecycle tiers |
| **Feature store** (Feast on Redis/ClickHouse) | ML features for completion prediction, recommendations | Online/offline parity |
| **Data lake** (Iceberg on object store) | Long-term raw events, model training | Cheap retention, reproducible ML |

### 14.2 Core domain entities

```mermaid
erDiagram
    TENANT ||--o{ USER : has
    TENANT ||--o{ COURSE : owns
    COURSE ||--o{ MODULE : contains
    MODULE ||--o{ LEARNING_OBJECT : contains
    LEARNING_OBJECT ||--o| VIDEO_ASSET : "may be"
    VIDEO_ASSET ||--o{ CHAPTER : has
    VIDEO_ASSET ||--o{ OVERLAY_CUE : has
    VIDEO_ASSET ||--o{ TRANSCRIPT_SEGMENT : has
    LIVE_SESSION ||--o| VIDEO_ASSET : "produces recording"
    LIVE_SESSION ||--o{ BREAKOUT_ROOM : has
    LIVE_SESSION ||--o{ POLL : has
    LIVE_SESSION ||--o{ QUESTION : has
    USER ||--o{ ENROLLMENT : has
    ENROLLMENT }o--|| COURSE : in
    USER ||--o{ ATTEMPT : makes
    ATTEMPT }o--|| ASSESSMENT : of
    USER ||--o{ MENTOR_CONVERSATION : has
    USER ||--o{ BOOKING : books
    BOOKING }o--|| MENTOR_PROFILE : with
    HUB ||--o{ HUB_MEMBER : has
    HUB ||--o{ COLLAB_DOC : contains
    HUB ||--o{ LAB_SANDBOX : uses
    COLLAB_DOC {
        enum kind "canvas|richtext|code"
        bytes snapshot
    }
```

### 14.3 Multi-tenancy
- **Pooled model** by default: shared clusters, `tenant_id` on every row, PostgreSQL RLS, index-level filters in search/vector stores, tenant-prefixed object keys.
- **Silo option** for enterprise/regulated tenants: dedicated database + encryption keys (BYOK via KMS) + optional dedicated region.
- Per-tenant quotas (storage, AI tokens, lab hours, concurrent attendees).

### 14.4 Data lifecycle
Hot (Redis/PG) → warm (PG/OpenSearch) → cold (object store Glacier-class) for recordings older than tenant policy; xAPI raw retained in lake; GDPR erasure workflow fans out to every store including vector index and LLM memory.

---

## 15. Analytics Engine

```mermaid
flowchart LR
    SRC[Clients · services · LRS] --> K[(Kafka)]
    K --> FL[Flink: sessionize, enrich, aggregate]
    FL --> CH[(ClickHouse)]
    K --> LAKE[(Iceberg lake)]
    LAKE --> ML[ML training<br/>completion probability,<br/>recommendations, DKT]
    ML --> FS[(Feature store)] --> SERVE[Online scoring]
    SERVE --> RISK[risk.flagged events → nudges, mentor alerts]
    CH --> API[Analytics API]
    API --> DASH[Dashboards<br/>learner · instructor · admin]
```

| Dashboard | Metrics |
|---|---|
| **Learner** | Mastery radar per skill, streaks, due reviews, time on task, predicted completion date |
| **Instructor** | Video drop-off curves & rewatch heatmaps per second, item difficulty/discrimination, in-video check failure points, live engagement (poll participation, Q&A volume, attention proxy), cohort skill gaps |
| **Admin / Org** | Enrolment funnel, completion rates, completion-probability distribution, skills coverage vs. targets, AI usage & cost, mentor utilisation |

- **Completion probability:** gradient-boosted model on engagement features (recency, frequency, mastery velocity, missed reviews), recalibrated weekly; explainable top factors shown to mentors.
- Real-time freshness: < 1 min for operational dashboards; embedded analytics via the same API for tenants' BI (export to Snowflake/BigQuery).
- Privacy: aggregated instructor views enforce k-anonymity thresholds; individual-level views only for authorised roles.

---

## 16. Standards & Interoperability

| Standard | Support |
|---|---|
| **SCORM 1.2 / 2004** | Import packages; runtime API adapter (JS) in sandboxed iframe; CMI data mapped to xAPI statements internally |
| **xAPI** | Built-in conformant LRS (statements, state, activity profile, agent profile APIs); forward to external LRS |
| **cmi5** | Launch & session management for AUs, `moveOn` criteria; native LOs exported as cmi5 |
| **LTI 1.3 / Advantage** | Academy as tool (deep linking, grade passback AGS, NRPS) and as platform (embed external tools) |
| **QTI 3.0** | Assessment item import/export |
| **Open Badges 3.0 / Verifiable Credentials** | Issue skill credentials on mastery |
| **SCIM 2.0, SAML 2.0, OIDC** | Provisioning & SSO |
| **iCalendar / Graph / Google Calendar** | Mentoring and session scheduling |
| **Caliper** (optional) | Event export for education institutions |

---

## 17. Frontend Architecture

- **Framework:** Next.js (React, TypeScript), App Router; SSR for catalog/SEO pages, CSR for interactive workspaces.
- **Structure:** modular monorepo (Turborepo/Nx) with feature modules per pillar sharing a design system (accessible components, Radix + Tailwind), routed under one shell — learners never "leave" the app between pillars.
- **State:** TanStack Query for server state (GraphQL), Yjs for collaborative state, Zustand for local UI state.
- **Key UI surfaces:**
  - *Learning Home* — today's plan (path next steps + due reviews + upcoming live sessions + mentor nudges).
  - *Live Room* — stage, breakout switcher, side panel tabs (chat, Q&A, polls, captions, handouts, notes).
  - *Player* — video + transcript pane (click-to-seek, search), chapters, overlays, "Ask Mentor about this moment".
  - *Path View* — skill-graph visualisation with mastery colouring.
  - *Mentor Panel* — omnipresent drawer, context-aware of the current page.
  - *Hub* — canvas, docs, files, threads, lab.
- **PWA:** Workbox service worker, offline module pinning, Background Sync, Web Push.
- **Accessibility & i18n:** WCAG 2.2 AA, captions on all media, keyboard-operable canvas, RTL support, ICU message format.
- **Performance budgets:** LCP < 2.5 s (p75), INP < 200 ms, JS initial < 200 KB gzip per route; heavy editors (Monaco, canvas) lazy-loaded.

---

## 18. Security, Privacy & Compliance

### 18.1 Identity & access
- OIDC-based auth (Keycloak/Auth0-class) with SSO (SAML/OIDC), MFA, passkeys, SCIM provisioning.
- Authorization: RBAC roles (learner, instructor, TA, mentor, admin, tenant-owner) + ABAC policies (cohort, course, hub membership) evaluated by a central policy engine (OPA/Cedar) — the same policies are applied to API calls, real-time topic subscriptions, search/vector filters and SFU tokens.
- Service-to-service: mTLS via service mesh, workload identity, zero-trust network policies.

### 18.2 Data protection
- Encryption in transit (TLS 1.3, DTLS-SRTP for media) and at rest (KMS, per-tenant keys for silo tenants).
- Media: signed, short-lived CDN URLs; optional DRM; watermarking for premium content.
- Secrets in a vault; no secrets in images.

### 18.3 AI-specific controls
- Tenant data **never used to train** shared models; contracts with LLM providers for zero data retention; option of self-hosted models in-region.
- Prompt-injection defences: retrieved content treated as data (delimited, instruction-stripped), tool calls allow-listed and permission-checked as the requesting user.
- PII minimisation before external model calls; full audit trail.
- Transparency: AI-generated content labelled; users can see and delete mentor memory.
- **EU AI Act:** AI used to evaluate learning outcomes / steer learning paths in education can be classified as *high-risk* → risk management, human oversight (human-in-the-loop for high-stakes grading), logging, accuracy/bias monitoring, technical documentation.

### 18.4 Compliance
GDPR (DPA, data residency in EU, right to access/erasure via automated workflow, consent management, DPIA for analytics and AI), SOC 2 Type II, ISO 27001, FERPA/COPPA modes for education/minors, accessibility (EN 301 549 / Section 508).

### 18.5 Lab & content security
Untrusted code only in hardened sandboxes (§11.4); uploaded files virus-scanned; SCORM content in sandboxed cross-origin iframes with strict CSP; rich-text sanitised.

---

## 19. Non-Functional Requirements

| Category | Target |
|---|---|
| **Availability** | Core learning (catalog, player, paths): 99.95 %; live media: 99.9 % per session; AI mentor: 99.5 % with graceful degradation (search-only fallback) |
| **Live latency** | Glass-to-glass WebRTC < 300 ms (p95, same region); LL-HLS < 4 s; live captions < 2 s |
| **Real-time messaging** | Chat/Q&A/poll fan-out < 250 ms p95 |
| **Co-editing** | Remote update visible < 150 ms p95 same region |
| **API** | p95 < 200 ms reads, < 400 ms writes |
| **Search** | p95 < 300 ms; semantic search incl. rerank < 600 ms |
| **AI mentor** | Time-to-first-token < 1.5 s p95; full answer < 8 s typical |
| **Pipeline** | Playable ≤ 10 min, enriched ≤ 30 min for a 60-min recording |
| **Scale (Year 1)** | 1 M registered learners, 100 k DAU, 50 concurrent webinars × 10 k attendees, 5 k concurrent lab sandboxes, 10 k hours of video ingested/month |
| **Durability** | Object store 11×9s; RPO ≤ 5 min (PG), RTO ≤ 1 h regional failover |
| **Accessibility** | WCAG 2.2 AA |

**Degradation strategy:** if the AI platform is down → mentor shows relevant search results & video moments; if the SFU region fails → clients reconnect to cascaded region; if the pipeline is backlogged → raw recording published first, enrichment follows.

---

## 20. Deployment Topology

```mermaid
flowchart TB
    subgraph Global
        DNS[GeoDNS / Anycast]
        CDN[Global CDN + WAF]
        EDGE[Edge TURN relays<br/>many PoPs]
    end
    subgraph EU["Region: EU (primary for EU tenants)"]
        subgraph K8S_EU[Kubernetes]
            APP_EU[App services]
            RT_EU[Real-time gateway]
            SFU_EU[SFU pool]
            GPU_EU[GPU pool: ASR, embeddings, self-hosted LLM]
            LAB_EU[Sandbox node pool<br/>isolated]
        end
        DB_EU[(PG primary + replicas<br/>Redis, OpenSearch, ClickHouse, Kafka)]
        S3_EU[(Object store)]
    end
    subgraph US["Region: US"]
        K8S_US[Kubernetes — same layout]
        DB_US[(Regional data stores)]
        S3_US[(Object store)]
    end
    DNS --> CDN
    CDN --> K8S_EU
    CDN --> K8S_US
    EDGE --- SFU_EU
    EDGE --- K8S_US
    SFU_EU <-. cascade for cross-region sessions .-> K8S_US
    DB_EU -. async DR replica (same jurisdiction) .-> DR[(EU DR region)]
```

- **Cells:** each region is split into cells (shards of tenants) to limit blast radius; a global control plane holds only tenant → cell/region routing.
- **Data residency:** tenant data pinned to its home region; cross-region live sessions cascade media only, not stored data.
- **Platform:** Kubernetes (EKS/GKE/AKS or on-prem), GitOps (Argo CD), Terraform, service mesh (Istio/Linkerd), KEDA autoscaling, Karpenter for node provisioning.
- **CI/CD:** trunk-based, preview environments per PR, canary + feature flags (OpenFeature), automated DB migrations with expand/contract.

---

## 21. Observability & Operations

- **Telemetry:** OpenTelemetry traces/metrics/logs across services, workers, gateway, and the browser (RUM), stitched by trace context including WebSocket and Kafka hops.
- **Media QoS:** WebRTC stats (packet loss, jitter, RTT, freeze rate, MOS estimate) collected per participant → live dashboards and post-session quality reports.
- **AI observability:** per-request traces of retrieval, tool calls, tokens, latency, cost, guardrail verdicts; eval drift dashboards.
- **SLOs & alerting:** error-budget-based alerts per user journey (join session, play video, ask mentor, open canvas, start lab).
- **Runbooks & chaos testing:** regional failover drills, SFU node kill, Kafka broker loss, LLM provider outage simulation.
- **FinOps:** cost attribution per tenant and per feature (GPU minutes, tokens, lab hours, egress).

---

## 22. Technology Stack Summary

| Layer | Primary choice | Alternatives |
|---|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind, Radix | Remix, SvelteKit |
| Video player | Shaka Player | hls.js + dash.js, Video.js |
| Canvas / editors | tldraw-style engine, TipTap/ProseMirror, Monaco | Excalidraw, CodeMirror 6 |
| CRDT | Yjs + Hocuspocus | Automerge |
| API | GraphQL Federation (Apollo/Cosmo) + gRPC internal | REST + OpenAPI |
| Services | TypeScript (Node.js) for product services, Go for gateway/infra, Python for AI/ML | Kotlin/Java |
| Real-time gateway | Centrifugo / custom Go WS | Socket.IO, Ably/Pusher (managed) |
| SFU / media | LiveKit (+ Egress, Ingress) | mediasoup, Janus, Jitsi |
| TURN | coturn | Managed TURN (Twilio, Cloudflare) |
| Transcoding | FFmpeg workers / managed transcoder | AWS MediaConvert, Mux |
| ASR / translation | Whisper-class self-hosted GPU + streaming ASR vendor | Deepgram, AssemblyAI, Azure Speech |
| LLM | Frontier hosted models via LLM Gateway + self-hosted open models | — |
| Workflow | Temporal | Argo Workflows, Step Functions |
| Event bus | Kafka + Schema Registry + Debezium | Redpanda, Pulsar, NATS JetStream |
| Stream processing | Apache Flink | Kafka Streams |
| OLTP | PostgreSQL (Citus/Aurora) | CockroachDB |
| Cache / presence | Redis Cluster | Valkey, KeyDB |
| Search | OpenSearch | Elasticsearch, Typesense |
| Vector | pgvector → Qdrant | Weaviate, OpenSearch k-NN |
| Graph | Neo4j | PG recursive CTEs, Amazon Neptune |
| Analytics | ClickHouse + Iceberg lake | Druid, BigQuery |
| Sandboxes | Kubernetes + gVisor / Firecracker | Kata Containers, managed (e.g. E2B-class) |
| Identity | Keycloak | Auth0, Entra ID |
| Policy | OPA / Cedar | SpiceDB (ReBAC) |
| Infra | Kubernetes, Terraform, Argo CD, Istio/Linkerd, KEDA | Nomad |
| Observability | OpenTelemetry, Prometheus, Grafana, Loki, Tempo | Datadog |

---

## 23. Delivery Roadmap

| Phase | Duration | Scope | Exit criteria |
|---|---|---|---|
| **0 — Foundations** | 2 mo | Identity/tenancy, catalog, GraphQL BFF, event bus + outbox, real-time gateway, design system, CI/CD, observability | Tenant can sign up via SSO; event backbone in prod |
| **1 — Video & Self-Paced MVP** | 3 mo | Upload → pipeline (transcode, ASR, chapters, search), player with transcript search, micro-units, quizzes, basic linear paths, xAPI LRS, SCORM import | Learner completes a course; timestamp search works |
| **2 — Live & Flywheel** | 3 mo | SFU webinars, stage/breakouts, polls/Q&A/chat, live captions, recording → pipeline auto-publish | Live session enriched in library ≤ 30 min |
| **3 — AI Mentor** | 3 mo | LLM gateway, RAG over all content, contextual video/doc Q&A, guardrails, evals, practice generation, AI feedback w/ human review | ≥ 95 % cited answers on eval set |
| **4 — Adaptivity & Analytics** | 3 mo | Skill graph, diagnostics (CAT), BKT/FSRS, adaptive replanning, offline PWA sync, instructor/admin dashboards, completion prediction | Path re-plans < 2 s; offline sync verified |
| **5 — Collaboration & Labs** | 3 mo | Canvas, co-edited docs, hubs, code sandboxes, auto-grading, human mentoring & booking | 50 concurrent editors; 1 k concurrent sandboxes load-tested |
| **6 — Scale & Enterprise** | ongoing | Multi-region cells, silo tenancy/BYOK, LTI Advantage, cmi5 export, badges, DKT model, SOC 2 / ISO 27001 | Regional failover drill passes; certifications |

Phases 3 and 4 can run in parallel with separate teams once Phase 2's event contracts are stable.

**Suggested team topology:** stream-aligned teams per pillar (Live, Video, Learning Paths, AI Mentor, Collaboration/Labs) + platform team (infra, real-time fabric, event bus) + data/ML team (analytics, adaptivity models) + enabling team for security/compliance.

---

## 24. Risks & Open Questions

### 24.1 Risks

| Risk | Impact | Mitigation |
|---|---|---|
| LLM hallucination / wrong guidance | Learner harm, trust loss | Mandatory citations, grounding checks, Socratic mode for graded work, escalation, continuous evals |
| AI & GPU cost overrun | Margin erosion | Model routing, caching, per-tenant budgets, batch processing on spot capacity, self-hosted models for high-volume tasks |
| Sandbox escape / abuse (crypto-mining) | Security breach, cost | microVM isolation, egress allow-list, resource quotas, anomaly detection, abuse heuristics |
| Live-event scale spikes | Outages during flagship events | Hybrid WebRTC + LL-HLS, pre-warming by schedule, load tests at 2× target |
| Academic integrity (AI doing the work) | Credential devaluation | Socratic policy, proctoring integrations, AI-use disclosure, oral/mentor checks for high-stakes |
| Regulatory (EU AI Act high-risk, GDPR) | Fines, market access | Human oversight, documentation, DPIA, data residency, auditability from day one |
| Complexity of polyglot persistence | Ops burden | Start lean (PG + pgvector + PG graph CTEs), introduce Neo4j/Qdrant only when metrics justify |
| AI-generated content quality (quizzes/chapters) | Poor learning experience | Confidence thresholds, instructor review queue, item analytics auto-retire weak items |

### 24.2 Open questions
1. Build vs. buy for SFU/streaming (self-hosted LiveKit vs. managed provider) — decide based on expected concurrency and data-residency needs.
2. Which LLM providers satisfy tenant contractual/residency requirements; is a self-hosted model mandatory for some segments?
3. Proctoring requirements for certified assessments?
4. Target skill taxonomy (ESCO vs. tenant-defined vs. both) and ownership of skill mapping curation.
5. Required DRM level for premium video content.
6. Pricing model dependencies (per-seat vs. usage-based for AI tokens and lab hours) affecting quota design.

---

*End of document.*
