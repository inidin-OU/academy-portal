---
title: "Documents"
sidebar:
  order: 34
---

**Where:** Menu → Manage → Knowledge sources → tab “Documents”

Every document that was read, from connectors and uploads, with what the analysis found. Only passages, summary and categories are kept; the original stays in its source.

## Search the knowledge

**Search the knowledge** at the top searches the passages of released documents.

- Type words or a question and click **Search**. Each hit shows the passage, its document, its **source** and how it was found: **Words**, **Meaning** or **Words and meaning**. Where the document tells it, the hit also shows where the passage stands (the page, slide, or sheet and rows) and **read in part** when its document couldn't be read completely.
- With a **Source** chosen in the list's filter below, only that source's documents are searched (“only source …”), e.g. to check one import apart from earlier uploads.
- A long passage shows its start; **Show the whole passage** shows all of it, **Show less** only its start again.
- A hit of a document handled as **Search only** shows its names, read live from the source for you (“Names read live from the source for you; the Academy doesn't keep them.”), when the source says who may read it and you are among them. Otherwise it says “Names removed: …”. The course wizard's search never shows such documents.
- “Found by words only (set up embeddings under Integrations to search by meaning).”: without embeddings, search matches words only.

## Search the sources live

**Search the sources live** searches what the sources hold **right now**, through their connectors, and shows for each hit whether the Academy has it yet (“Not in the Academy yet”).

1. Type words and click **Search live**. Each source answers on its own.
2. **Sync now** on a source fetches what is missing (**Sync requested**).

It runs with the connector's access, not yours, so only administrators can use it, and each search is recorded in the audit log. File servers search file names, the other kinds the content; S3 can't search live. A source's message instead of hits: “The connector is offline.”, “The connector didn't answer in time.”, “The source refused the search.”, “This connector can't search live.” When the connector gave a reason, it follows after **Details:**, for example what Microsoft answered to the sign-in; the connector's guide lists what each reason means (for SharePoint: [When something doesn't work](/en/manage/connector-sharepoint/#when-something-doesnt-work)).

## The list

Filter by **Source** (**All sources**), **Status** (**All statuses**), **Topics** and **Type** (**All types**), or **Search titles**. The list shows the document, its type, its topics and its status, 50 to a page (**Previous**, **Next**). While documents are read or analysed, the list refreshes itself every few seconds, so you see what the Academy is doing with each one.

| Status | Colour | Means |
|---|---|---|
| Waiting for content | Grey | Listed by the connector; the file itself hasn't arrived yet |
| Waiting for analysis | Grey | Read, “In the queue for its analysis.”, with the reason when an attempt is repeated |
| Being analysed | Blue (brand) | The analysis works on it now, and says on what: reading its start and cataloguing it, removing the people it names, or describing its layout without the people in it |
| Being read | Blue (brand) | Being read now; a large file shows how far (“120 MB of 1.2 GB read”, “Page 120 of 800”, “Rows 1,200 of 50,000”) |
| Waits for approval | Amber | A trainer's upload, waiting for an administrator (see [Uploads](/en/manage/knowledge-uploads/#trainers-uploads-waiting-for-a-decision)) |
| Ready | Green | In use: search, the companion and courses find it |
| To review | Amber | Waits for a person under [Review](/en/manage/knowledge-review/) |
| Left out | Light blue | Not used, with the reason |
| Skipped | Grey | Not read, with the reason (a file type that can't be read, a limit) |
| Failed | Red | Reading or analysis failed, with the reason |

Next to its status a document may show **Copy-protected**: a PDF that restricts copying, read after your organisation confirmed its rights to its content (see “Copy-protected PDFs” below).

Next to its status a document may show **Read in part** (amber): the Academy couldn't read all of it. Its details say what is missing (see “Read in part” under “Large files and tables” below). Such a document is still used, but an answer must not take it as complete: what isn't read isn't known.

## A document's details

Click a document's row or title (**Show details**): its details open below it, in the list. Click it again (**Hide details**) to close them. They show:

- what its status means and what is open: what the Academy is doing with it now, why it waits for you (for example “The analysis took it for confidential …” or “It has permissions of its own in its source …”), or why it was left out or failed (see the table below);
- **Handling**: how the Academy treats it from now on (see “Handling a document” below);

- the **summary** and **Type** (Policy, Process, Guide, Product, FAQ, Onboarding, Training, Minutes, Template, Other), **Topics**, **Training value** (High to None), **Sensitivity** (Internal, Confidential, Personal), **Department**, **Language**, **Passages**;
- the dates it is valid from and until and its **Version**, with “Read by the AI and not yet confirmed: it has no effect until you confirm it” or “Confirmed” (see “Version and validity” below);
- **Permissions**: “Has permissions of its own in the source” when it doesn't simply inherit them;
- **Duplicate** (the same text in another document) and **Almost the same** (nearly the same text as another). Two documents with nearly the same text but a different number, word or date are not marked as “Almost the same” unless confirmed dates say which one applies; until then they stay both and are checked for a contradiction (see Contradictions);
- **Readers (from the source)** and **Labels**, or “Not given by the source: the source's audience applies”;
- **Changed** (in the source), **Analysed**, and **Original**: the link to the file in its source;
- what was removed for data protection (“Personal data removed: 3 names, 1 e-mail address. The subject matter stays.”), never what it was;
- what the Academy couldn't read of it, when it is **Read in part** (for example “2 pages gave no text: blank, or not readable”);
- the reason, when it waits, was left out or failed (see the table below);
- **Stored passages** (released documents and those under review): every passage the Academy keeps of it, in full and in order, 200 at a time (**Load more**), and **Save all as a text file**. Use it to check that every row of a table or every page arrived. Reading them is recorded in the audit log. Documents still waiting for their analysis don't show them: their passages may still hold names the analysis removes.

Buttons:

- **Release** (status To review): it is used, for its source's audience.
- **Leave out:** it isn't used; its passages are deleted.
- **Analyse again:** reads and analyses it again, e.g. after a fix in the source or a new rule.
- **Read again:** fetches it from its source again and processes it from the start, whatever its status, also when it hangs (waiting, being read, being analysed) or failed. What runs for it now stops, its source is asked for it at once, and it is analysed anew. An upload is analysed again from its passages; one without passages you upload again.
- **Confirm version and validity:** opens **Valid from**, **Valid until** and **Version** with what the AI read. Correct them where needed (leave a field empty when the document gives none) and click **Confirm**, or **Cancel**.
- **View original:** fetches the file live through the connector and shows it once; a file that could run scripts is saved instead of opened. Nothing is kept.

## Version and validity

The analysis reads a document's version and the dates it is valid from and until from its text, never from the file's name or when it was saved. That is a proposal: it is shown, and the knowledge assistant names it as “stated in the document, not confirmed”, but it decides nothing. Once you confirm it with **Confirm version and validity**:

- a document whose confirmed **Valid until** date has passed no longer answers questions;
- of two documents with nearly the same text, the one whose confirmed validity has ended, or the one whose confirmed **Valid from** date is later and has begun, applies; the other is marked “Almost the same”.

A later upload or a newer date alone never decides which document applies: without a confirmed validity a contradiction stays open, and the assistant tells people what each document says. New content in a document makes its values a proposal again. Rules the AI took from a document's structure (“Rules it states (read by AI, not confirmed)”) are a proposal too: the assistant says so when it uses them.

## Why a document waits, was left out or failed

| Reason shown | What to do |
|---|---|
| Waiting for a language model | Connect one under Integrations → AI |
| An analysis attempt failed / The language model took too long to answer; it is tried again in a few minutes | Nothing; if it stays, check the language model or review model under Integrations → AI |
| The analysis ran into its time limit again and again and was given up | Check the review model or language model (is its server slow or down?), then **Analyse again** |
| The organisation's AI budget for today is used up | Nothing; the analysis goes on tomorrow, or raise the budget |
| Your organisation's document limit / storage limit is reached | It is taken on a later sync once there is room; delete what you don't need, or ask for a storage add-on |
| Today's files to read are used up | Nothing; it is read on a later sync. The day is your organisation's, in its time zone |
| Left out: it is about people (an application, a personnel file, a review and the like) | Nothing: such documents are never kept (see “Documents about people” below). It is skipped from now on; to use it without its people, choose **Process anyway** or **Search only** under **Handling** |
| Skipped by an administrator: it isn't analysed again | Choose another handling under **Handling** to have it read again |
| Left out: a document about people whose layout couldn't be recognised safely | Nothing; neither text nor description is kept |
| People were removed, but the document is longer than the search for them reached | Check it under Review before it is used |
| Its text seems to give instructions to an AI, or hides text a reader does not see | Check it under Review; leave it out if it isn't meant |
| The file carries something that runs or launches (macros, scripts, embedded programs) | Save it without macros (e.g. as .docx instead of .docm) in the source |
| The malware scanner found malware in the file | Tell your IT; the file was deleted unread |
| The malware scanner wasn't available / The document reader wasn't available | Nothing; it is read on the next sync |
| The file's content isn't what its name says | Check the file in the source; it may be renamed or damaged |
| The file is encrypted or protected by a password | Save it without protection (no password) and upload it again, or replace it in the source. This holds for PDFs, Office files and OpenDocument spreadsheets. An encrypted file can't be checked for active content, and its text needs the password |
| The PDF is encrypted and restricts copying (copy-protected) | Confirm your organisation's rights to its content, knowing it can't be checked for active content: a source's document with **Confirm rights and read** in its details, an upload by uploading it again (see “Copy-protected PDFs” below) |
| The text recognition (OCR) failed on this file | Check the scan's quality; scan it again, or save it as a PDF with text |
| This file type can't be read / This kind of content isn't processed yet | Leave it out with **Leave out** in the source's patterns |
| The table couldn't be read / is too large | Check the file; split a very large table |
| The organisation has no speech recognition of its own connected | Connect one under Integrations → AI, then **Analyse again** |
| The recording is longer than the platform allows | Shorten it, or leave it out |
| The connector couldn't deliver it | See the source's last sync; it is asked for again when it changes, or click **Analyse again** |
| Waits for your review model … | See [Data protection](/en/manage/knowledge-privacy/) |
| Waited seven days for its analysis: its text was deleted | Nothing; it is read again on the source's next sync |
| Left out under the earlier rule, which left out every document naming a person | **Analyse again** (connector) or upload it again to apply today's rule |

## Copy-protected PDFs

Some PDFs are encrypted, often only to restrict what may be done with them, for example copying text. The Academy doesn't decrypt them: it checks what is readable of them for active content (scripts in the unencrypted part refuse them), but can't look into the encrypted part. It reads them only once your organisation confirmed that it may use their content, knowing that:

- **A source's document:** it waits with “The PDF restricts copying.” In its details, **Confirm rights and read** asks whether your organisation has the right to use the content for its knowledge, although the PDF restricts copying. Confirm, and the document is asked for again from its source and read. Only administrators confirm.
- **An upload:** the person uploading confirms with the upload (**Confirm rights and send again**, see [Uploads](/en/manage/knowledge-uploads/)); the Academy keeps no files, so an upload is confirmed by sending it again.
- Each confirmation is recorded with the document and in the audit log (who, when). The document then shows **Copy-protected**.
- A PDF that needs a password to open stays out: the document reader finds that after the confirmation, and the document shows “The file is encrypted or protected by a password”. A PDF encrypted with certificates, or with scripts in its readable part, stays refused, whatever is confirmed.

## Handling a document

Under **Handling** in a document's details, choose how the Academy treats it from now on. Other than **Skip from now on**, a change has it analysed again (with your organisation's AI).

- **Automatic:** the rules decide, as described under “Documents about people” below.
- **Skip from now on:** it is left out and not analysed again, also when it changes in its source; content a connector sends for it anyway isn't taken. When the rules leave a document out, this is ticked by itself (“Set by itself: the rules left this document out.”). Choose another handling to have it read again; **Analyse again** does the same and sets it back to Automatic. Choosing it yourself deletes its passages at once.
- **Process anyway:** it is never left out for its people. They are removed from every passage (names become “[Person 1]”, e-mail addresses, phone numbers and the like their kind), passages on health, beliefs and the like still go whole, and the document gives a result, even when the search for its people didn't reach its end. Use it for a staff plan or a contact list whose subject matter you need, without the people.
- **Search only:** processed like Process anyway, but used only by the search and the knowledge bot, never by courses or the mentor. A hit shows its passage with the real names, read live from the source, and only to people who may read the original there; nothing with the names is kept in the Academy. Use it for what people may look up anyway, for example who works in IT, from a contact list your directory already shows them. The Academy asks you to confirm: your organisation decides that this is right for the document.

The choice is recorded in the audit log, with what it was before.

## Documents about people

- An application, a CV, a review, a warning or a sick note is left out automatically: neither its text nor a summary is kept.
- Of a payslip, a shift or staff plan, a timesheet, a contract or a form only the **structure** is kept: every value (names, amounts, dates, ids, addresses, initials in a plan) is taken out by where it stands, your organisation's model explains the layout that remains, and that explanation is checked against the original's values before it is kept. A layout that can't be recognised safely is left out instead.
- In other documents, people are removed and the subject matter stays: names become “[Person 1]”, “[Person 2]” (the same person, the same number), e-mail addresses, phone numbers, IBANs and user names become their kind, and passages on health, beliefs or the like are removed whole. A name finder on the platform's own server reads every passage first, without your AI budget; your organisation's model reads as well for short documents and where special categories may be in it.
- How each step works: [Data protection](/en/manage/knowledge-privacy/).

## Large files and tables

- Files of any size are read in blocks, never whole; a restart of the server goes on where reading stopped.
- **Tables** (CSV, TSV, Excel, OpenDocument) are read row by row. Each sheet gets a profile first (its rows, and per column what it holds), then its rows, each passage with the header. A sheet of more than 20,000 rows is found by its words, ids and names (full-text search) rather than by meaning.
- **PDFs** are read 50 pages at a time, up to 5,000 pages per file.
- **Read in part:** what goes past a limit isn't cut silently; the document says how much was left out and why (your storage, the rows of a sheet, the pages of a PDF). It also says what the reader couldn't read:
  - **The document reader finished only part of it:** some pages or parts are missing (it ran out of time, or a page failed). Try **Read again**; split a very long file.
  - **The text recognition (OCR) failed on part of it:** the text of those pages of a scan is missing. Scan them again in better quality.
  - **Pictures weren't read:** past the most pictures per document, not describable by your AI model, or no picture description set up. What a picture shows isn't known to search or answers. Small icons and a picture that comes back again and again (a logo on every slide, a template's background) aren't counted: they hold no knowledge. Your AI model sees each picture once per document; one it called decoration (a logo, for example) isn't sent to it again for 30 days, in any of your documents, so repeated logos don't cost your AI budget again. Pictures with content are described every time.
  - **Pages gave no text:** blank pages, or scanned pages the text recognition couldn't read. Check the pages named in the original.
  - **Its pages couldn't be counted:** whether every page was read can't be checked.
  - **Speaker notes couldn't be read:** the Academy reads a presentation's speaker notes and keeps them with their slide; this names the slides whose notes it couldn't read (a damaged file). Save the presentation again in PowerPoint.
  - **Cells with a formula but no saved result:** the Academy doesn't calculate formulas, it reads the result your spreadsheet program saved. Files written by other programs sometimes carry no result: open the file in Excel or LibreOffice, save it and send it again.
  - Where the reader named the pages of an error, they are listed with it (“On pages 4, 7.”).
- **Where a passage stands:** each passage keeps its place in the original where the format says it: the page of a PDF (or the pages of a run, when not every page gave text), the slide of a presentation, and the sheet and rows of a table, numbered as in the sheet (empty rows counted).
- **Largest file:** 10 GB for text and CSV, 2 GB for Office files and PDFs (the platform may set less). Other kinds above 100 MB (pictures, recordings) aren't read.
