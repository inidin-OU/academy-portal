# Creative integrations: bounded source evaluation

This records the source checks of the integrations below; it is not a claim of a completed production or load test.

## CanvyDocs

Examined upstream commit 3a060f7f6538548df07a72908e62aa17d0e59da0 using the repository tree, app package manifest, editor route and database schema.

The README describes a canvas/document product, but the inspected editor route loads a K8s cluster configuration through its own authentication and database. The inspected schema defines accounts, subscriptions and cluster configurations; it provides no document/board model. The app manifest pins Next 14 and React 18, and does not list Excalidraw or EditorJS. This does not provide a usable embedded editor entry point for Academy's Next 16 / React 19 application. No upstream source has been copied into Academy.

Decision for the current delivery: use the existing Academy editor components and implement the Creative persistence/access adapter. Reconsider CanvyDocs when a runnable canvas/document entry point and an explicit embedding contract are available. No time is spent installing a separate application whose inspected entry point does not implement the intended feature.

Sources:
- [Pinned app manifest](https://github.com/CanvyDocs/CanvyDocs/blob/3a060f7f6538548df07a72908e62aa17d0e59da0/apps/nextjs/package.json)
- [Pinned editor route](https://github.com/CanvyDocs/CanvyDocs/blob/3a060f7f6538548df07a72908e62aa17d0e59da0/apps/nextjs/src/app/%5Blang%5D/%28editor%29/editor/cluster/%5BclusterId%5D/page.tsx)
- [Pinned database schema](https://github.com/CanvyDocs/CanvyDocs/blob/3a060f7f6538548df07a72908e62aa17d0e59da0/packages/db/prisma/schema.prisma)

## Existing collaboration components

Academy's live whiteboard already uses Excalidraw reconcileElements and transmits deleted elements. Its save callback removes tombstones; that callback cannot be used as the durable collaboration state. Creative storage must retain tombstones, acknowledge persisted revisions and resynchronize late/reconnecting clients.

The current Yjs server uses tenant/hub metadata and system-level persistence. Creative needs a dedicated scoped adapter that rechecks membership and artifact shares, persists before acknowledging, and closes or refuses connections after revocation. Passing a synthetic tenant ID is not an acceptable shortcut.

Executable convergence, reconnect, revocation and immutable-snapshot tests remain part of the editor implementation.

## Discourse

DiscourseConnect is the selected protocol. The official documentation confirms email-based matching on first connection; the integration must validate scope and verified email, and refuse a conflicting pre-existing external identity. A distinct forum instance per organisation avoids same-email collisions between Academy's deliberately independent organisational identities.

A live instance is still required to prove first-login matching, email changes, revocation, logout and restoration. Protocol unit tests alone do not satisfy that acceptance.

Source: [Official DiscourseConnect documentation](https://meta.discourse.org/t/setup-discourseconnect-official-single-sign-on-for-discourse-sso/13045).
