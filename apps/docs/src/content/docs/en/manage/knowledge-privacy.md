---
title: "Data protection"
sidebar:
  order: 38
---

**Where:** Menu → Manage → Knowledge sources → tab “Data protection”

How every document is checked for personal data before anything is kept, and two things you can add: your own **review model**, and the **protection mode** for organisations whose documents are always sensitive.

## How a document is checked

The part **How a document is checked** shows seven steps, the same for every document:

1. **Read:** the file is read and its text lies sealed in a review area. Nothing searches it and no model reads it yet.
2. **First cleaning:** fixed patterns and the name finder on the platform's own server take out names, e-mail addresses, phone numbers and the like. Only then does the analysis read the start and decide what kind of document it is.
3. **Your review model:** where you set one, or where the platform hosts one for you (then the summary and this step name it), it reads the document again and finds what the filter missed; of a document about people it separates labels from values. In the protection mode it is required.
4. **Understanding:** your organisation's model gets only cleaned text, or of a document about people only its skeleton, and explains content and structure.
5. **Check before keeping:** if a value of the original appears in the result (a number, a date, a name, initials), nothing is kept as ready: the document waits under [Review](/en/manage/knowledge-review/).
6. **State:** Ready (used), Review (a person decides) or Left out (with the reason).
7. **Tidying up:** the raw text in the review area is deleted once the document is done, after seven days at most.

## Your review model (optional)

A language model on a server of your own that reads every document once more before anything else. It finds people the filter missed and understands layouts the platform doesn't. A small model of 2–3 billion parameters on a CPU is enough.

1. Run a model server you control: **vLLM**, **Ollama** or **llama.cpp**, reachable over **https** with a key.
2. In the part **Your review model**, enter the **Address of the server**, the **Model** as the server lists it (e.g. `qwen3.5:2b`) and the **Key**.
3. Tick that the server belongs to your organisation or runs under its control and gives no document text to third parties.
4. Click **Check and save**. The part shows **Ready**, the address and certificate it saw (“Seen at …, certificate …”) and when it was checked.

Rules that keep it safe:

- Cloud vendors' APIs (OpenAI, Anthropic, Mistral, Azure OpenAI and the like) are refused: it must be your own server.
- The address and certificate are checked every day. If they change, the state turns **Changed: confirm again** and documents wait until you click **Check again** and confirm.
- Nothing falls back to another model: while the review model is set but **Not reachable**, documents wait and are tried again shortly.
- **Remove** takes it out; documents are then checked without it (except in the protection mode).

### Hosted by the platform

On a separate order, the platform can host a review model for your organisation as an additional service; that order sets out its terms. Once the platform has set it up, it shows as **Hosted by the platform**, with the model it uses but without its address and key (**Configured by the platform**), and your own fields are read-only while it is on. If its server changed, it says **Changed: the platform checks it**.

- **Use the review model the platform hosts** switches it on or off. You decide; the switch shows who changed it and when.
- Off, your own review model (if you set one) serves again.
- In the protection mode, switching it off without a review model of your own makes documents wait.

## Protection mode

For organisations whose documents are always sensitive: clinics, practices, care services, law firms, tax advisers and other holders of professional secrets. In the protection mode:

- documents are read **only through your review model** (yours or the platform's); without one, they wait;
- what is derived from case files waits under Review for a person's approval;
- raw text waits for its analysis seven days at most;
- questions about your documents ("Ask AI" with the company knowledge, the Teams and Slack bot) are answered only by the provider you set for **Knowledge answers** under Integrations → AI providers and tasks. Nothing is taken over from the learning companion or Standard; without such a provider those questions are refused, and people see that no provider is set up yet.

To ask for it, fill in the four parts of the declaration, tick the confirmation and click **Ask for the protection mode**:

1. **Organisation and responsibility:** who asks, on whose behalf, your data protection contact.
2. **Purpose and legal basis:** what for, whose data, the basis under Art. 6 and the exception under Art. 9 GDPR, your data protection impact assessment.
3. **Contract and data flow:** your processors, where your review model runs, where data lies, when it is deleted.
4. **Readiness:** your review model tested, who approves documents, who may see what.

The state turns **Requested: the operator checks it**. The platform's operator checks the declaration and switches it **On**, or **Declined**. The legal basis stays your organisation's responsibility.
