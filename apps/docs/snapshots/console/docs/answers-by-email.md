# Answers to tickets by email

People answer a ticket by replying to its email. The reply address is a plus address of one address you choose, for example `support+k4j…@academy.example.com`; the part after the plus names the ticket and the person it was sent to. The admin console reads the mailbox every minute, writes each answer into its ticket and deletes the mail afterwards (ADR 0006).

Set it under **Mail → Answers**: off, or one of three ways.

## 1. A connected mailbox

- **IMAP** with TLS (port 993): the mailbox's server, user name and password. The password is sealed with `MAIL_SETTINGS_KEY`.
- **Microsoft 365**: the app under **Sending → Microsoft 365** reads the mailbox through Microsoft Graph. Give the app the application permission **Mail.ReadWrite** (with admin consent) and, as for sending, limit it to that mailbox with an application access policy. Exchange Online offers no IMAP with a password.

The mailbox must deliver plus addresses to itself (`support+anything@…` arrives in `support@…`); most providers do, Microsoft 365 since 2022 (enabled per organisation: `Set-OrganizationConfig -AllowPlusAddressInRecipients $true` on older tenants).

## 2. A mail server on the console's machine

The console reads a **Maildir** folder that a mail server on its own machine delivers into. The mail server is a prerequisite you install and run; the console ships no install script for it. What it needs:

1. **DNS**: an MX record of the address's domain (or a subdomain only for answers, e.g. `answers.academy.example.com`) pointing at this machine, and port **25** open inbound.
2. **Delivery** of `support@…` and every `support+…@…` into one Maildir, for example `/var/mail/academy/Maildir/` (with `new/`, `cur/`, `tmp/`).
3. **Rights**: the group `academy-admin` (the console's user) may read and delete in that Maildir (`chgrp -R academy-admin`, `chmod -R g+rwX`, setgid on the folders so new files keep the group).
4. **A milter that checks DMARC** and adds `Authentication-Results` with its own authserv-id, for example **rspamd** or **OpenDMARC**, and removes headers of that authserv-id that arrive from outside. Enter that authserv-id under **Mail → Answers**: an answer counts only when that header (the topmost of that id) says `dmarc=pass`.
5. Nothing else: no relaying for other domains, no local users.

### Example: Postfix (text only, adapt it to your system)

`/etc/postfix/main.cf` (excerpt):

```
myhostname = answers.academy.example.com
mydestination = answers.academy.example.com
recipient_delimiter = +
home_mailbox = Maildir/
smtpd_tls_cert_file = /etc/letsencrypt/live/answers.academy.example.com/fullchain.pem
smtpd_tls_key_file = /etc/letsencrypt/live/answers.academy.example.com/privkey.pem
smtpd_tls_security_level = may
smtpd_relay_restrictions = permit_mynetworks, reject_unauth_destination
smtpd_milters = inet:127.0.0.1:11332
non_smtpd_milters = $smtpd_milters
milter_default_action = accept
alias_maps = hash:/etc/aliases
```

A local user `support` whose home is `/var/mail/academy` (so `support` and `support+…` land in `/var/mail/academy/Maildir/`), the group `academy-admin` on that folder as above, and rspamd's milter on port 11332 with `milter_headers { use = ["authentication-results"]; }`.

Then **Mail → Answers**: choose **A mail server on this machine (Maildir)**, the path `/var/mail/academy/Maildir`, the address `support@answers.academy.example.com` and the authserv-id rspamd writes (by default the host name).

## What the console does with a mail

- It takes only mails to a plus address of the configured address whose token it knows, and only from the address the ticket's mail went to; an organisation's address only while that person still administers the organisation; never for the platform's side (it answers in the console).
- It drops automatic replies and bounces, and mails over 25 MB.
- It keeps the answer above the quoted email; attachments are not taken (the message says to upload them in the portal).
- It deletes every mail it read, also a refused one. **Log** in the console names why one was refused, never its content or sender.
- A ticket solved more than 30 days ago takes no answer.

## An earlier Postfix of the portal

The portal no longer installs or runs a mail server (its ADR 0460). A Postfix its earlier deploy installed is left as it is; it is no longer the platform's: stop it, or reuse it as the local mail server above.
