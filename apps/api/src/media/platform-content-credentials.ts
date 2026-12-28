/** The console's Content Credentials settings, read from the database and put over the server's own. */
import { X509Certificate } from "node:crypto";
import type { Sql } from "../db/client.js";
import type { Config } from "../config.js";
import type { PlatformKms } from "../crypto/kms.js";
import { certificateRequest, type CsrSubject } from "./csr.js";
import { OkmsKeySource, type OkmsSettings } from "./key-source.js";
import {
  contentCredentialsError,
  contentCredentialsKeyProtection,
  contentCredentialsOn,
  contentCredentialsProduct,
  timeStampsMissedCount,
} from "./provenance.js";
import { selfTest } from "./self-test.js";
import { testChainFor } from "./test-chain.js";
import { warnIgnored } from "../logging/ignored.js";

/**
 * How Content Credentials are signed, as set under Admin console → Operations → Content Credentials
 * (ADR 0364) and kept in `platform_content_credentials_settings`: the mode, the key service and the
 * access to it, the certificate chain, the time-stamp authority, compression. Read on start and
 * every minute, like the payment providers' accounts, and put over the server's own settings, so a
 * change needs neither a deploy nor a restart. Without a row the server's settings stand.
 *
 * The console never calls the API. What it asks for it writes into the row (a certificate request
 * for the key, a test chain), and the API answers there; so does what the API made of the settings.
 * No signing key is ever in the row: only the access to the service that holds it, sealed.
 * Times are compared to the millisecond: the database keeps them finer than this process reads them.
 */
interface Row {
  mode: "test" | "production" | "off";
  keySource: "server" | "okms";
  okmsEndpoint: string | null;
  okmsId: string | null;
  okmsKeyId: string | null;
  okmsClientCert: string | null;
  okmsClientKey: Buffer | null;
  certChain: string | null;
  tsaUrl: string | null;
  tsaHeader: Buffer | null;
  compress: boolean;
  ingestSigned: boolean;
  updatedAt: Date;
  csrRequestedAt: Date | null;
  csrSubject: CsrSubject | null;
  csrMadeAt: Date | null;
  testChainRequestedAt: Date | null;
  samplesRequestedAt: Date | null;
  samplesMadeAt: Date | null;
  loadedFor: Date | null;
}

type Settings = Config["contentCredentials"];

/** Applies the console's settings row to the running signer and answers the console's requests in that row. */
export class PlatformContentCredentials {
  /** The server's own settings, as they were before any row was put over them. */
  private readonly own: Settings;
  private applied: string | null = null;

  constructor(private readonly deps: { sql: Sql; kms: PlatformKms; config: Config; product?: () => Promise<string> }) {
    this.own = { ...deps.config.contentCredentials };
  }

  /** The operator's product name, which files are labelled and signed with (ADR 0500); kept as it was when it can't be read. */
  private async applyProduct(): Promise<void> {
    const name = await this.deps
      .product?.()
      .catch(warnIgnored("media.c2pa-product", "the operator's product name couldn't be read: it stays as it was"));
    contentCredentialsProduct(name);
  }

  /** The access to the key service a row names; null where it names none. */
  private okmsOf(r: Row): OkmsSettings | null {
    if (r.keySource !== "okms") return null;
    return {
      endpoint: r.okmsEndpoint!,
      okmsId: r.okmsId!,
      keyId: r.okmsKeyId!,
      chainPem: r.certChain ?? "",
      clientCertPem: r.okmsClientCert!,
      clientKeyPem: this.deps.kms.openSecret(r.okmsClientKey!),
    };
  }

  async refresh(): Promise<void> {
    const { sql, config } = this.deps;
    await this.applyProduct();
    const [r] = await sql<Row[]>`
      select mode, key_source, okms_endpoint, okms_id, okms_key_id, okms_client_cert, okms_client_key, cert_chain, tsa_url, tsa_header, compress, ingest_signed,
             updated_at, csr_requested_at, csr_subject, csr_made_at, test_chain_requested_at, samples_requested_at, samples_made_at, loaded_for
      from platform_content_credentials_settings`;
    if (!r) {
      if (this.applied !== null) Object.assign(config.contentCredentials, this.own);
      this.applied = null;
      return;
    }
    // What the console asked for comes first: a test chain changes the settings that are applied next.
    if (r.testChainRequestedAt) return this.makeTestChain(r);
    if (r.csrRequestedAt && (!r.csrMadeAt || r.csrMadeAt < r.csrRequestedAt)) await this.makeRequest(r);

    this.apply(r);
    await this.writeStatus(r);
    // The self-test runs with the settings as they now are.
    if (r.samplesRequestedAt && (!r.samplesMadeAt || r.samplesMadeAt < r.samplesRequestedAt)) await this.makeSamples(r);
  }

  /** Puts a new version of the settings row into the running signer's settings; a version already applied stays. */
  private apply(r: Row): void {
    const { kms, config } = this.deps;
    const version = r.updatedAt.toISOString();
    if (this.applied !== version) {
      const header = r.tsaHeader ? kms.openSecret(r.tsaHeader) : null;
      const at = header ? header.indexOf(":") : -1;
      const okms = this.okmsOf(r);
      Object.assign(config.contentCredentials, {
        mode: r.mode,
        // The key service from the console goes before a key the server's settings name; "server" leaves those as they are.
        okms: okms ?? this.own.okms,
        transit: okms ? null : this.own.transit,
        tsaUrl: r.tsaUrl,
        tsaHeaders:
          header && at > 0 ? [[header.slice(0, at).trim(), header.slice(at + 1).trim()] as [string, string]] : [],
        compress: r.compress,
        ingestSigned: r.ingestSigned,
      } as unknown as Partial<Settings>);
      this.applied = version;
    }
  }

  /** Writes back for the console what came of loading this version: loaded or why not, and the certificate. */
  private async writeStatus(r: Row): Promise<void> {
    const { sql, config } = this.deps;
    // Each version is tried once, and what came of it is written back for the console.
    const fresh = r.loadedFor?.getTime() !== r.updatedAt.getTime();
    const socket = config.contentCredentials.socket;
    const on = r.mode === "off" || socket ? false : await contentCredentialsOn(config);
    const error = on
      ? null
      : r.mode === "off"
        ? null
        : socket
          ? "the signer runs in its own container on this server; it keeps its own key and certificate (docs/deploy.md)"
          : (contentCredentialsError() ?? "not loaded");
    const leaf = r.certChain && r.keySource === "okms" ? certificateOf(r.certChain) : null;
    await sql`
      update platform_content_credentials_settings set
        loaded_for = ${r.updatedAt},
        loaded_at = ${fresh ? (on ? new Date() : null) : sql`case when ${on} then coalesce(loaded_at, now()) else null end`},
        load_error = ${error},
        key_protection = ${on ? contentCredentialsKeyProtection(config) : null},
        cert_subject = ${leaf?.subject ?? null}, cert_issuer = ${leaf?.issuer ?? null}, cert_not_after = ${leaf?.notAfter ?? null},
        time_stamps_missed = ${timeStampsMissedCount()},
        status_at = now()
      where date_trunc('milliseconds', updated_at) = ${r.updatedAt}`;
  }

  /** The signer's self-test: a file of each kind, signed and read back, kept for the console (ADR 0367). */
  private async makeSamples(r: Row): Promise<void> {
    const { sql, config } = this.deps;
    let error: string | null = null;
    try {
      const files = await selfTest(config);
      await sql.begin(async (tx) => {
        await tx`delete from platform_content_credentials_samples`;
        for (const f of files) {
          await tx`
            insert into platform_content_credentials_samples (format, media_type, data, bytes, outcome, state, signer, says_ai, time_stamped, version, error)
            values (${f.format}, ${f.mediaType}, ${f.data}, ${f.data?.length ?? 0}, ${f.outcome}, ${f.state}, ${f.signer?.slice(0, 300) ?? null}, ${f.saysAi}, ${f.timeStamped}, ${f.version}, ${f.error})`;
        }
      });
    } catch (err) {
      error = (err as Error).message.slice(0, 500);
    }
    await sql`
      update platform_content_credentials_settings set samples_made_at = now(), samples_error = ${error}
      where date_trunc('milliseconds', samples_requested_at) = ${r.samplesRequestedAt}`;
  }

  /** A certificate request for the key in the key service, signed there, to hand to a certification authority. */
  private async makeRequest(r: Row): Promise<void> {
    const { sql } = this.deps;
    let pem: string | null = null;
    let error: string | null = null;
    try {
      const settings = this.okmsOf(r);
      if (!settings) throw new Error("a certificate request needs the key service set up first");
      if (!r.csrSubject?.country || !r.csrSubject.organization || !r.csrSubject.commonName)
        throw new Error("the request needs a country, an organisation and a common name");
      const source = new OkmsKeySource(settings);
      const key = await source.key();
      pem = await certificateRequest(r.csrSubject, key, (data) => source.signWith(key.curve, data));
    } catch (err) {
      error = (err as Error).message.slice(0, 500);
    }
    await sql`update platform_content_credentials_settings set csr_pem = ${pem}, csr_error = ${error}, csr_made_at = now() where date_trunc('milliseconds', csr_requested_at) = ${r.csrRequestedAt}`;
  }

  /** A test chain for the key in the key service: made here, put in as the chain, marked as a test. */
  private async makeTestChain(r: Row): Promise<void> {
    const { sql } = this.deps;
    try {
      const settings = this.okmsOf(r);
      if (!settings) throw new Error("a test certificate needs the key service set up first");
      const key = await new OkmsKeySource(settings).key();
      const chain = testChainFor(
        key,
        (await this.deps
          .product?.()
          .catch(
            warnIgnored(
              "media.c2pa-product",
              "the operator's product name couldn't be read: the test chain says Academy",
              null,
            ),
          )) ?? "Academy",
      );
      // A new version of the settings: the next look applies it.
      await sql`
        update platform_content_credentials_settings
        set cert_chain = ${chain}, cert_is_test = true, test_chain_requested_at = null, test_chain_error = null, updated_at = now()
        where date_trunc('milliseconds', test_chain_requested_at) = ${r.testChainRequestedAt}`;
    } catch (err) {
      await sql`
        update platform_content_credentials_settings set test_chain_requested_at = null, test_chain_error = ${(err as Error).message.slice(0, 500)}
        where date_trunc('milliseconds', test_chain_requested_at) = ${r.testChainRequestedAt}`;
    }
  }
}

/** The signing certificate of a chain, as far as the console shows it; null where it can't be read. */
function certificateOf(chain: string): { subject: string; issuer: string; notAfter: Date } | null {
  try {
    const first = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/.exec(chain)?.[0];
    if (!first) return null;
    const cert = new X509Certificate(first);
    return {
      subject: cert.subject.replace(/\n/g, ", ").slice(0, 300),
      issuer: cert.issuer.replace(/\n/g, ", ").slice(0, 300),
      notAfter: new Date(cert.validTo),
    };
  } catch {
    return null;
  }
}
