---
title: "Access areas"
sidebar:
  order: 37
---

**Where:** Menu → Manage → Knowledge sources → tab “Access areas”

Who may read a document in the Academy comes from its source: the people, groups and labels SharePoint, the file server, Confluence or Google Drive report, inside the audience of its source (**For whom**). Search, the AI companion and course drafts use only what a person may see. Administrators see everything. This holds within a conversation too: before each answer, the passages of earlier answers are checked again, and those of documents the person may no longer read, or that were deleted or are no longer ready, go to no AI provider.

This tab is for what the Academy can't settle by itself: groups it can't look into, labels that should restrict reading, and what trainers may see beyond their own permissions. It has four folded parts, each with its number of entries; click one to open it.

## How the Academy knows who people are in the sources

- By their **email address** and its domain.
- Through the **company sign-in**: with Microsoft, their Entra groups (and the Windows ids of groups synced from Active Directory); with Google, their Google groups. For this the sign-in's app registration needs `GroupMember.Read.All` and `User.Read.All` (see [Company sign-in](/en/manage/company-sign-in/)).
- Through the **teams** you give to a group here.

People's groups are read again every day. **Read everyone's groups again** does it now (“12 people are read again within the next minutes.”), e.g. after you changed groups in Entra.

## Groups from the sources

Every group a source names, with its system (Entra, Windows, Google, SharePoint, Confluence) and how many documents it opens.

- **Entra and Google groups** are matched with people automatically.
- **SharePoint site groups** (“Owners”, “Members”, “Visitors” of a site), **Confluence groups** and **Windows groups without Entra** can't be: for each, click **Add team…** and choose the teams whose members belong to it. “Members of:” then lists them. Remove one with its ×.
- “No groups yet: they appear once connectors report permissions.”: no source has reported permissions yet (S3 never does).
- No teams to choose: create them under Manage → Teams, or sync them from your directory (see [Teams](/en/manage/teams/)).

## Labels

Labels on documents: sensitivity labels from Microsoft Purview, Drive labels, Confluence page labels.

- Tick **Restricts reading** for a label that should keep documents to chosen people, e.g. *Confidential – HR*. Then choose the teams under **Cleared:** with **Add team…**. Only their members read documents with this label, on top of the source's permissions.
- Labels without the tick are only shown, they restrict nothing.

## Trainers

Trainers see what their own permissions allow. To make training for an area, they may need more:

- **All knowledge:** the trainer sees every document, like an administrator.
- **Areas:** with **Add group or label…**, give the groups and labels of the areas they make training for, e.g. the group *IT* or the label *Confidential – HR*.

## What does a person see?

Choose a person. The part shows “Reads 120 of 340 documents; as a trainer 180.”, when their groups were last read (**Groups read** …), and why: by **address**, **directory**, **team** or **assigned**. **Read groups again** reads that one person's groups now.

## Courses from knowledge

A course drafted from documents, or made by the course factory from them, may be taken only by people who may read all of its sources. The editor shows who that is under **Who may take this course**; the course wizard shows **Who could take it** before drafting. Enrolling someone else, assigning a class or making the course required for a team with such people is refused, naming them; so is opening it to the whole organisation or the catalog unless everyone may read the sources.
