// The product's name and logo for the docs site's header, and who runs the site for its footer
// (ADR 0274). They are the operator's data in the database (ADR 0269), so the code names no one:
// when the deploy gives the portal's API address (DOCS_API_URL), the build reads GET /v1/public/operator,
// its logo and GET /v1/legal into src/brand/ (not committed). Without it, or when the API doesn't
// answer, the site keeps its plain title and a footer that names no one.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { footerOf, websiteOf } from "../src/footer.mjs";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../src/brand");
const EXT = { "image/png": "png", "image/svg+xml": "svg", "image/jpeg": "jpg", "image/webp": "webp" };

rmSync(dir, { recursive: true, force: true });
mkdirSync(dir, { recursive: true });
const write = (brand) => writeFileSync(resolve(dir, "brand.json"), `${JSON.stringify(brand, null, 2)}\n`);
const plain = { product: null, logo: null, footer: null };

const api = process.env.DOCS_API_URL?.trim().replace(/\/$/, "");
// Where the legal texts are: the website beside the docs site.
const website = websiteOf(process.env.DOCS_SITE_URL, process.env.DOCS_WEBSITE_URL);
if (!api) {
  write(plain);
  console.log("brand: no DOCS_API_URL, plain title and footer");
} else {
  try {
    const res = await fetch(`${api}/v1/public/operator`, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`operator: ${res.status}`);
    const operator = await res.json();
    let logo = null;
    if (operator.logo?.url) {
      const img = await fetch(`${api}${operator.logo.url}`, { signal: AbortSignal.timeout(10_000) });
      const ext = EXT[img.headers.get("content-type")?.split(";")[0] ?? ""];
      if (img.ok && ext) {
        writeFileSync(resolve(dir, `logo.${ext}`), Buffer.from(await img.arrayBuffer()));
        logo = { file: `logo.${ext}`, alt: operator.logo.alt ?? operator.product ?? "" };
      }
    }
    // The published legal texts; unknown when the API doesn't list them (the footer then links the two every site has).
    let documents = null;
    try {
      const legal = await fetch(`${api}/v1/legal`, { signal: AbortSignal.timeout(10_000) });
      if (legal.ok) documents = (await legal.json()).documents ?? null;
    } catch {
      // Left unknown.
    }
    const footer = footerOf(operator, documents, website);
    write({ product: operator.configured === false ? null : (operator.product ?? null), logo, footer });
    console.log(
      `brand: ${operator.product ?? "no product name"}${logo ? ", with its logo" : ""}; footer ${footer ? `with ${footer.legal.length} legal links` : "without operator"}`,
    );
  } catch (err) {
    write(plain);
    console.warn(`brand: the API didn't answer (${err.message}); plain title and footer`);
  }
}
