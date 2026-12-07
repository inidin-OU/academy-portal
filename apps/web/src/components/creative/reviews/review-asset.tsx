"use client";
/** One picture or PDF page of a reviewed version, with its comment regions; it loads and draws the file itself. */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { CreativeReview } from "@academy/contracts";
import { Button, Card, ErrorText, Field, Input } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { regionOf, type Anchor, type Region } from "./common";
// Annotorious draws in the browser only.
const ImageMarks = dynamic(() => import("../image-marks").then((m) => m.ImageMarks), { ssr: false });

/** Shows the file with the regions comments point to; people who may comment draw a new region on it. */
export function ReviewAsset({
  token,
  spaceId,
  data,
  assetId,
  anchor,
  onAnchor,
}: {
  token: string;
  spaceId: string;
  data: CreativeReview;
  assetId: string;
  anchor: Region | null;
  onAnchor: (a: Anchor) => void;
}) {
  const { t } = useI18n(),
    errorText = useErrorText(),
    canvas = useRef<HTMLCanvasElement>(null);
  const [url, setUrl] = useState<string | null>(null),
    [error, setError] = useState<string | null>(null),
    [page, setPage] = useState(anchor?.page ?? 1),
    [pages, setPages] = useState(1),
    [ready, setReady] = useState(false);
  const start = useRef<{ x: number; y: number } | null>(null),
    f = data.manifest.find((f) => f.id === assetId)!;
  useEffect(() => {
    if (anchor?.assetId === assetId) setPage(anchor.page);
  }, [anchor, assetId]);
  useEffect(() => {
    let active = true,
      objectUrl: string | undefined,
      dispose: (() => void) | undefined;
    setReady(false);
    setError(null);
    void (async () => {
      const blob = await api.creative(token).reviewAsset(spaceId, data.version.id, assetId);
      if (!active) return;
      if (f.mime === "application/pdf") {
        const { openPdf, renderPage } = await import("@/lib/pdf");
        const doc = await openPdf({ data: await blob.arrayBuffer() });
        dispose = () => {
          void doc.loadingTask.destroy();
        };
        if (!active) {
          dispose();
          return;
        }
        setPages(doc.numPages);
        if (page > doc.numPages) {
          setPage(doc.numPages);
          return;
        }
        if (canvas.current) await renderPage(doc, page, canvas.current, 900, 1000);
        if (active) setReady(true);
      } else {
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      }
    })().catch((e) => {
      if (active) setError(errorText(e));
    });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      dispose?.();
    };
  }, [token, spaceId, data.version.id, assetId, f.mime, page, errorText]);
  const point = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
      y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)),
    };
  };
  return (
    <Card className="min-w-0 space-y-3">
      <h4 className="break-words font-medium">{f.filename}</h4>
      <ErrorText error={error} />
      {f.mime === "application/pdf" && (
        <Field label={t("creative.reviews.page")}>
          <Input
            type="number"
            min={1}
            max={pages}
            value={page}
            onChange={(e) => {
              setPage(Math.max(1, Math.min(pages, Number(e.target.value) || 1)));
              onAnchor(null);
            }}
          />
        </Field>
      )}
      {data.version.canComment && <p className="text-sm text-slate-500">{t("creative.reviews.drawHint")}</p>}
      <div className="max-h-[75vh] overflow-auto">
        <div className="relative inline-block max-w-full align-top">
          {f.mime !== "application/pdf" && url && (
            <ImageMarks
              src={url}
              alt={f.filename}
              canDraw={data.version.canComment}
              marks={[
                ...data.feedback
                  .flatMap((x) => {
                    const r = regionOf(x.anchor);
                    return r?.assetId === assetId ? [{ ...x, anchor: r }] : [];
                  })
                  .map((x) => ({
                    id: x.id,
                    x: x.anchor.x,
                    y: x.anchor.y,
                    width: x.anchor.width,
                    height: x.anchor.height,
                    state: x.resolved ? ("resolved" as const) : ("open" as const),
                  })),
                ...(anchor?.assetId === assetId
                  ? [
                      {
                        id: "draft",
                        x: anchor.x,
                        y: anchor.y,
                        width: anchor.width,
                        height: anchor.height,
                        state: "draft" as const,
                      },
                    ]
                  : []),
              ]}
              onDraw={(m) => onAnchor({ assetId, page: 1, ...m })}
            />
          )}
          {f.mime === "application/pdf" && <canvas ref={canvas} className="block max-w-full !h-auto" />}
          {ready && f.mime === "application/pdf" && (
            <svg
              className={`absolute inset-0 h-full w-full ${data.version.canComment ? "touch-none cursor-crosshair" : ""}`}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              aria-label={t("creative.reviews.region")}
              onPointerDown={(e) => {
                if (!data.version.canComment) return;
                start.current = point(e);
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                const a = start.current;
                if (!a || !data.version.canComment) return;
                const b = point(e),
                  width = Math.abs(a.x - b.x),
                  height = Math.abs(a.y - b.y);
                if (width > 0.005 && height > 0.005)
                  onAnchor({ assetId, page, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height });
              }}
              onPointerUp={(e) => {
                const a = start.current;
                start.current = null;
                if (!a || !data.version.canComment) return;
                const b = point(e),
                  width = Math.abs(a.x - b.x),
                  height = Math.abs(a.y - b.y);
                if (width > 0.005 && height > 0.005)
                  onAnchor({ assetId, page, x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height });
              }}
              onPointerCancel={() => {
                start.current = null;
              }}
            >
              {data.feedback
                .flatMap((f) => {
                  const r = regionOf(f.anchor);
                  return r?.assetId === assetId && r.page === page ? [{ ...f, anchor: r }] : [];
                })
                .map((f) => (
                  <rect
                    key={f.id}
                    x={f.anchor.x}
                    y={f.anchor.y}
                    width={f.anchor.width}
                    height={f.anchor.height}
                    fill={f.resolved ? "#16a34a22" : "#f59e0b33"}
                    stroke={f.resolved ? "#16a34a" : "#d97706"}
                    strokeWidth={0.003}
                  />
                ))}
              {anchor?.assetId === assetId && anchor.page === page && (
                <rect
                  x={anchor.x}
                  y={anchor.y}
                  width={anchor.width}
                  height={anchor.height}
                  fill="#3b82f633"
                  stroke="#2563eb"
                  strokeWidth={0.004}
                />
              )}
            </svg>
          )}
        </div>
      </div>
      {(ready || (f.mime !== "application/pdf" && url)) && data.version.canComment && (
        <Button variant="ghost" onClick={() => onAnchor({ assetId, page, x: 0, y: 0, width: 1, height: 1 })}>
          {t("creative.reviews.wholePage")}
        </Button>
      )}
    </Card>
  );
}
