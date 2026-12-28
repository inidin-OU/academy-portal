"use client";

// An organisation's security build of its own lab image (ADR 0602): the button, each build's node states and
// the verdict per original finding before anyone takes it on.

import { askConfirm } from "@/components/dialogs";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { OrgSecurityBuild } from "@/lib/api/lab";

/** A FROM reference without its digest: the base and its tag. */
const tagOf = (ref: string) => ref.replace(/@sha256:[0-9a-f]{64}$/, "");

/**
 * An image's security state (ADR 0602): "Build security state" makes a new version on the bases' newest builds,
 * which the organisation's nodes build without cache beside the version they run; the platform's security watch checks
 * it at once and says per finding whether it is fixed. Taking it on all nodes is a click of its own, here; until then
 * new courses keep the version the nodes run, and running courses keep theirs.
 */
export function SecurityBuild({
  image,
  nodeName,
  build,
  takeOn,
}: {
  image: { key: string; archivedAt: string | null; securityBuilds: OrgSecurityBuild[] };
  nodeName: (id: string) => string;
  build: () => void;
  takeOn: (nodeIds: string[], version: number) => void;
}) {
  const { t, dateTime } = useI18n();
  const b = image.securityBuilds[0];
  const open = b?.nodes.filter((n) => n.state !== "active" && n.state !== "assigned") ?? [];
  async function ask() {
    const yes = await askConfirm(t("lab.images.securityBuild.confirm", { key: image.key }), {
      title: t("lab.images.securityBuild.build"),
      confirm: t("lab.images.securityBuild.build"),
    });
    if (yes) build();
  }
  async function takeAll() {
    if (!b) return;
    const yes = await askConfirm(t("lab.images.securityBuild.takeAllConfirm", { key: image.key, version: b.number }), {
      title: t("lab.images.securityBuild.takeAll"),
      confirm: t("lab.images.securityBuild.takeAll"),
    });
    if (yes)
      takeOn(
        open.map((n) => n.nodeId),
        b.number,
      );
  }
  return (
    <section className="space-y-2 rounded border border-slate-200 p-3 dark:border-slate-700">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-medium">{t("lab.images.securityBuild.title")}</h3>
        {!image.archivedAt && (
          <Button variant="secondary" onClick={() => void ask()}>
            {t("lab.images.securityBuild.build")}
          </Button>
        )}
      </div>
      <p className="text-xs text-slate-600">{t("lab.images.securityBuild.hint")}</p>
      {b && (
        <div className="space-y-1">
          <p>
            {t("lab.images.securityBuild.version", {
              number: b.number,
              from: b.fromNumber,
              at: dateTime(b.requestedAt),
            })}
          </p>
          <p className="text-xs text-slate-600">
            {b.bases.length
              ? t("lab.images.securityBuild.bases", { bases: b.bases.map((x) => tagOf(x.to)).join(", ") })
              : t("lab.images.securityBuild.noBases")}
          </p>
          <ul className="flex flex-wrap gap-x-4 text-xs">
            {b.nodes.map((n) => (
              <li key={n.nodeId}>
                {nodeName(n.nodeId)}: {t(`lab.images.securityBuild.states.${n.state}`)}
              </li>
            ))}
          </ul>
          <Verdict build={b} />
          {open.length > 0 && (
            <Button variant="secondary" onClick={() => void takeAll()}>
              {t("lab.images.securityBuild.takeAll")}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** The platform's check of the build: per finding it was to fix, fixed or not. */
function Verdict({ build: b }: { build: OrgSecurityBuild }) {
  const { t, dateTime } = useI18n();
  const r = b.result;
  return (
    <div className="space-y-1 text-xs">
      <p className="text-slate-600">
        {b.checkedAt && r
          ? t("lab.images.securityBuild.checked", { at: dateTime(b.checkedAt), count: r.nodes })
          : t("lab.images.securityBuild.unchecked")}
      </p>
      {b.checkError && <p className="text-red-700">{t("lab.images.securityBuild.checkError")}</p>}
      {r && r.findings.length === 0 && <p>{t("lab.images.securityBuild.noTargets")}</p>}
      {r && (
        <ul className="space-y-0.5">
          {r.findings.map((f) => (
            <li key={`${f.advisory}|${f.package}`} className="flex flex-wrap gap-2">
              <span className="font-mono">{f.package}</span>
              <span>{f.advisory}</span>
              <span className={f.fixed ? "text-green-700" : "text-red-700"}>
                {f.fixed
                  ? t("lab.images.securityBuild.fixed")
                  : t("lab.images.securityBuild.notFixed", { version: f.now ?? "?" })}
              </span>
            </li>
          ))}
        </ul>
      )}
      {r && <p className="text-slate-600">{t("lab.images.securityBuild.other", { count: r.other })}</p>}
    </div>
  );
}
