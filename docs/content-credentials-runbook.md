# Content Credentials: running the signer

The signer's runbook (the first set-up, the yearly renewal, a key or access in the wrong hands, what the C2PA conformance programme expects) is the platform team's and lives in the admin console's handbook: **Runbooks → Content Credentials: the signer** (the console's `docs/handbooks/platform/en/runbooks.md`). Everything is done under the console's Operations → Content Credentials and in the key service's account.

What stays here, because it is the portal's code: each manifest carries `CONTENT_CREDENTIALS_PRODUCT_VERSION` (`apps/api/src/media/provenance-types.ts`); raise it in the same change as anything C2PA must hear of before it goes live. How signing is built: [deploy.md](deploy.md#content-credentials-c2pa-on-ai-media), ADR 0303, ADR 0362, ADR 0364, ADR 0366.
