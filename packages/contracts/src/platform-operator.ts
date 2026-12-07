/** How the platform is run (ADR 0269): as a service for organisations, or one company's own instance. */
export type OperationMode = "saas" | "single";

/**
 * Who runs this Academy (ADR 0269), from platform_operator: shown in headers, footers, the imprint
 * and the public pages. Unset fields are null; `configured` is false until the operator saved its data.
 */
export interface OperatorView {
  configured: boolean;
  mode: OperationMode;
  product: string;
  description: string | null;
  company: string | null;
  /** Postal address lines, the country last. */
  address: string[];
  /** The commercial register's code and the VAT number, as the imprint shows them (E-Commerce Directive Art. 5). */
  registrationNumber: string | null;
  vatNumber: string | null;
  email: string | null;
  phone: string | null;
  websiteUrl: string | null;
  websiteLabel: string | null;
  /** The logo for light surfaces, at /v1/public/operator/logo (with a version for caches), or none. */
  logo: { url: string; width: number; height: number; alt: string } | null;
}
