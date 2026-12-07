---
title: "Sources"
sidebar:
  order: 32
---

**Where:** Menu → Manage → Knowledge sources → tab “Sources”

A **source** is what a connector reads: a folder on a file server, a SharePoint library, a Confluence space, a Google shared drive, an S3 prefix. A connector is the sign-in to a system; each source says which part of it is read, for whom and how often. One connector can have many sources.

“Add a connector first; a connector at your organisation must have connected once.” means there is no connector yet, or the only one runs at your organisation and was never started (see [Connectors](/en/manage/knowledge-connectors/)).

## Add a source

1. Click **Add source**. A window opens.
2. **Connector:** the connection it reads through.
3. **Name:** how the source is listed, e.g. `HR handbook` or `IT policies`.
4. The kind's own fields follow, e.g. the SharePoint site, the bucket, the folder. A field with **Browse…** lets you pick the folder (library, space, drive) live: **Open** goes into a folder, **Top** back to the start, **Choose** or **Choose this folder** takes it. “Folders can be picked live once the connector is online.” means the connector is offline; start it, or type the path. What each kind asks for is in its guide:
   [SharePoint and OneDrive](/en/manage/connector-sharepoint/#6-add-a-source-per-site-or-onedrive),
   [File server](/en/manage/connector-file-server/#4-add-sources),
   [Confluence](/en/manage/connector-confluence/#4-add-sources),
   [Google Drive](/en/manage/connector-google-drive/#5-add-sources),
   [S3 storage](/en/manage/connector-s3/#3-add-sources).
5. **Include** and **Leave out** (where the kind has them): one pattern per line. `**` means any folders, `*` any name, `{a,b}` either.

   | Pattern | Means |
   |---|---|
   | `**/*.pdf` | every PDF, in any folder |
   | `**/*.{docx,pptx}` | every Word and PowerPoint file |
   | `Policies/**` | everything in the folder Policies |
   | `**/Archive/**` | every folder called Archive (under Leave out: skip them) |
   | `**/~$*` | Office lock files (left out by default) |

6. **What leaves the source:**
   - **Files allowed:** the connector sends the file; the portal reads PDF and Office files itself and drops them right after.
   - **Text only:** files are read next to the connector, by a document reader there (docling-serve, see [Connectors](/en/manage/knowledge-connectors/#run-a-connector-at-your-organisation)); only their text reaches the portal. For a connector at your organisation whose files may not leave your network.
7. **For whom:** **The whole organisation**, or **Chosen classes** (tick them). Only people in this audience find the source's documents, and among them only those the document's own permissions allow.
8. **Topics of the course factory:** see below.
9. **Sync:** every hour, every 3, 6 (the default) or 12 hours, daily, every 72 hours or weekly.
10. Click **Save**. The source is then synced at its interval; **Sync now** starts the first sync at once.

## Topics of the course factory

If your organisation uses the course factory (Material kits), choose which of its topics may read this source:

- **None chosen:** every internal topic reads this source; no topic for public courses does.
- **Some chosen:** only those topics read it. In a topic for public courses, documents declared your own material or licensed for keeping may be quoted; everything else is told in own words.
- “The course factory has no topics yet.”: nothing to choose until it has topics.

## The source in the list

Each source shows its connector, **Files allowed** or **Text only**, its sync interval and:

- **Synced** with the time, or **Not synced yet**;
- how many documents it has;
- **Last sync fine**, **Last sync partly failed** or **Last sync failed**, with “3 problems in the last sync” and what they were;
- **Paused** while it is paused.

Buttons:

- **Sync now:** “The connector syncs it now.” A connector at your organisation must be online.
- **Sync everything again:** reads the whole source again, not only what changed since the last sync. Documents whose content didn't change are not analysed again. Saving another folder or other patterns under **Edit** does this by itself, so files the new patterns take in arrive at once.
- **Edit:** the same window as when adding.
- **Pause** / **Resume:** stops and restarts the regular sync. What was read stays.
- **Delete:** deletes everything derived from the source in the Academy. The source itself (the folder, the library) isn't touched.

## When something doesn't work

| What you see | What to do |
|---|---|
| **Last sync failed** with the system's message | See “When something doesn't work” in the kind's guide |
| **Last sync partly failed** | Some files couldn't be read (moved, locked, too large); the problems name them. The rest is read; the others are tried again on the next sync |
| No documents after a sync | Check **Include**: do the patterns match your files? Check the folder chosen with **Browse…** |
| Documents stay at “Waiting for analysis” | No language model connected yet (Integrations → AI) |
| Documents wait with “limit … reached” | Your organisation's limits are used up; see [Knowledge sources](/en/manage/knowledge-sources/#limits) |
