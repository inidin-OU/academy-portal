---
title: "Uploads"
sidebar:
  order: 33
---

**Where:** Menu → Manage → Knowledge sources → tab “Uploads”

Upload areas hold files people upload in the browser, without a connector: single files or a whole folder. Each area has its own audience (everyone or chosen classes) and its topics of the course factory. Administrators and trainers upload; learners don't. Trainers upload under Teach → Upload files (see the trainers' handbook); their uploads wait for an administrator.

The tab has four parts, one at a time: **Upload**, **Uploaded files**, **Waiting for a decision** (with its count) and **Upload areas** (with its count). A running upload goes on while another part is open.

## Create an upload area first

1. Part **Upload areas** → **Add an upload area**.
2. **Name:** e.g. `Processes`, `Security training`, `Policies`.
3. **For whom:** the whole organisation or chosen classes.
4. **Topics of the course factory:** as for a source (see [Sources](/en/manage/knowledge-add-source/#topics-of-the-course-factory)).
5. **Save.** The area shows how many classes and documents it has; **Delete** removes it and everything read from its files.

## Upload files

1. Part **Upload**, choose the **Upload area**.
2. **What is the material?** Every upload says it:
   - **For analysis only – deleted after approval** (the default): material you may only evaluate, such as a bought book or a standard. Its text is deleted after 90 days at the latest.
   - **Permanent – our own material:** your organisation's own material. Its text stays until you delete it or upload a new version.
   - **Permanent – the licence allows keeping it:** licensed material whose licence allows keeping and evaluating it. Enter the **Licence proof** in words, e.g. the contract with its number and date.
3. For the two permanent choices, tick the confirmation that the material is yours or licensed. The choice, the confirmation and the proof are logged with your name and the time.
4. **Choose files** or **Choose a folder**, then **Upload 12 files**. The list shows each file's state; **Clear the list** empties it when it is done. “10 of 12 sent, 2 refused” counts them.

## What happens to a file

- Each file is checked like a connector's (type by its content, active content such as macros and scripts, the malware scan), read, and **deleted right after**. Only the text read from it stays.
- Personal data, malware and active content are not taken in.
- An encrypted PDF that may only **restrict copying** (copy-protected) is refused until you confirm your organisation's rights: its line says so, with **Confirm rights and send again**. The Academy doesn't decrypt it, so it can't check the encrypted part for scripts; answer the question whether your organisation may use the content for its knowledge anyway, and the file is sent again and read. If it needs a password to open, it stays out. Your confirmation is recorded with your name and the time in the audit log, and the document is then marked **Copy-protected**. A copy-protected PDF with scripts in its readable part stays refused.
- What was read is analysed like any document and appears under [Documents](/en/manage/knowledge-documents/).
- Uploading is a person's step in the web app: it isn't available to AI assistants or access tokens.

## Uploaded files

The part lists what was uploaded, with its kind (**Analysis only**, **Own**, **Licensed**), its area and its state. **Delete** removes it and everything read from it at once. Backups expire as the booked backup service promises.

## Trainers' uploads: waiting for a decision

A trainer's upload is read but **not used** until an administrator decides.

1. Part **Waiting for a decision** → **Look and decide** on an upload. A window shows the text read from it (“More passages follow; these are the first.” when it is long).
2. Optional: a **Note (optional, for the log)**.
3. **Approve** (it is used from now on) or **Reject and delete** (it is deleted).

Undecided uploads are deleted after 30 days (“waits until …”). The trainer gets an email either way; you get one a day at most while uploads wait.

## Own material in public courses

Documents declared own material, or licensed for keeping, may be quoted in your organisation's public courses when their area is given to the topic. Everything else is told in own words.
