"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  CreativeArtifact,
  CreativeArtifactDetail,
  CreativeArtifactKind,
  CreativeVersion,
} from "@academy/contracts";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";
import { askConfirm } from "@/components/dialogs";
import { ALL_KINDS, VersionDetail } from "./common";
import type { Props } from "./props";

/** CreativeArtifacts's hooks and actions, part 1 of 2, in their original order. */
export function useCreativeArtifactsPart1({
  token,
  space,
  members,
  requestedReview,
  kinds = ALL_KINDS,
  createKinds,
  drafts = false,
  heading,
  projects = [],
  open,
  onReview,
  onOpenArtifact,
}: Props) {
  const { t, dateTime } = useI18n(),
    errorText = useErrorText();
  const [items, setItems] = useState<CreativeArtifact[]>([]),
    [selected, setSelected] = useState<string | null>(null);
  const [data, setData] = useState<CreativeArtifactDetail | null>(null),
    [versions, setVersions] = useState<CreativeVersion[]>([]);
  const [snapshot, setSnapshot] = useState<VersionDetail | null>(null);
  const [reviewId, setReviewId] = useState<string | null>(null);
  useEffect(() => {
    if (requestedReview) {
      setReviewId(requestedReview.versionId);
      document.getElementById("creative-reviews")?.scrollIntoView({ behavior: "smooth" });
    }
  }, [requestedReview]);
  const [error, setError] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [refresh, setRefresh] = useState(0);
  const [listHidden, setListHidden] = useState(false);
  const [formDirty, setDirty] = useState(false),
    [textPending, setTextPending] = useState(false),
    [editorEpoch, setEditorEpoch] = useState(0),
    [archived, setArchived] = useState(false),
    [aiUpload, setAiUpload] = useState(false);
  const dirty = formDirty || textPending;
  const memberId = members.find((m) => m.me)?.id ?? "";
  const liveMeta = useCallback(
    (revision: number, editable: boolean, title: string) =>
      setData((old) =>
        !old ||
        revision < old.artifact.revision ||
        (old.artifact.revision === revision && old.artifact.editable === editable && old.artifact.title === title)
          ? old
          : { ...old, artifact: { ...old.artifact, revision, editable, title } },
      ),
    [],
  );
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    let leaving = false;
    const navigate = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest("a[href]") as HTMLAnchorElement | null;
      if (!link || link.download || link.target === "_blank" || link.href === window.location.href) return;
      if (leaving) return;
      event.preventDefault();
      event.stopPropagation();
      void askConfirm(t("creative.artifacts.discard")).then((ok) => {
        if (!ok) return;
        leaving = true;
        link.click();
        leaving = false;
      });
    };
    // The browser's back button: a guard entry for the same address catches it (keeping the router's own state).
    const guard = { ...window.history.state, creativeGuard: true };
    if (!window.history.state?.creativeGuard) window.history.pushState(guard, "", window.location.href);
    const back = async () => {
      if (await askConfirm(t("creative.artifacts.discard"))) {
        window.removeEventListener("popstate", back);
        window.history.back();
      } else window.history.pushState(guard, "", window.location.href);
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", navigate, true);
    window.addEventListener("popstate", back);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", navigate, true);
      window.removeEventListener("popstate", back);
      if (window.history.state?.creativeGuard) window.history.back();
    };
  }, [dirty, t]);
  const made = createKinds ?? kinds;
  const [title, setTitle] = useState(""),
    [kind, setKind] = useState<CreativeArtifactKind>(made[0]!),
    [projectId, setProjectId] = useState("");
  const projectTitle = (id: string | null) => projects.find((p) => p.id === id)?.title;
  const author = ["owner", "trainer", "student"].includes(space.myRole) && space.status === "active";
  const client = api.creative(token);
  const refreshArtifacts = useCallback(() => setRefresh((n) => n + 1), []);
  useEffect(() => {
    let active = true;
    void api
      .creative(token)
      .artifacts(space.id)
      .then(
        (r) => {
          if (active) setItems(r.artifacts.filter((a) => kinds.includes(a.kind) && !(drafts && a.canvasRole)));
        },
        (e) => {
          if (active) {
            setItems([]);
            setError(errorText(e));
          }
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, refresh, errorText, kinds, drafts]);
  useEffect(() => {
    if (open) setSelected(open.id);
  }, [open]);
  return {
    token,
    space,
    members,
    requestedReview,
    kinds,
    createKinds,
    drafts,
    heading,
    projects,
    open,
    onReview,
    onOpenArtifact,
    items,
    setItems,
    data,
    setData,
    snapshot,
    setSnapshot,
    reviewId,
    setReviewId,
    error,
    setError,
    listHidden,
    setListHidden,
    formDirty,
    setDirty,
    title,
    setTitle,
    selected,
    setSelected,
    versions,
    setVersions,
    busy,
    setBusy,
    refresh,
    setRefresh,
    textPending,
    setTextPending,
    editorEpoch,
    setEditorEpoch,
    archived,
    setArchived,
    aiUpload,
    setAiUpload,
    kind,
    setKind,
    projectId,
    setProjectId,
    errorText,
    dirty,
    memberId,
    liveMeta,
    made,
    projectTitle,
    author,
    client,
    refreshArtifacts,
    t,
    dateTime,
  };
}

export type Part1 = ReturnType<typeof useCreativeArtifactsPart1>;
