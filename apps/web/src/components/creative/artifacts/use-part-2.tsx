"use client";

import { useCallback, useEffect } from "react";
import type { CreativeArtifactDetail } from "@academy/contracts";
import { api } from "@/lib/api";
import { askConfirm } from "@/components/dialogs";
import type { Part1 } from "./use-part-1";

/** CreativeArtifacts's hooks and actions, part 2 of 2, in their original order. */
export function useCreativeArtifactsPart2(c: Part1) {
  const {
    token,
    space,
    setData,
    setSnapshot,
    setError,
    setDirty,
    selected,
    setSelected,
    setVersions,
    setBusy,
    setRefresh,
    setTextPending,
    errorText,
    dirty,
    memberId,
    client,
    t,
  } = c;
  useEffect(() => {
    let active = true;
    setError(null);
    if (selected)
      void Promise.all([
        api.creative(token).artifact(space.id, selected),
        api.creative(token).versions(space.id, selected),
      ]).then(
        ([d, v]) => {
          if (active) {
            setData(d);
            setVersions(v.versions);
          }
        },
        (e) => {
          if (active) setError(errorText(e));
        },
      );
    return () => {
      active = false;
    };
  }, [token, space.id, selected, errorText, setData, setError, setVersions]);
  useEffect(() => {
    setData(null);
    setSnapshot(null);
    setVersions([]);
    setDirty(false);
    setTextPending(false);
  }, [space.id, selected, memberId, setData, setVersions, setSnapshot, setDirty, setTextPending]);
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      setBusy(true);
      setError(null);
      try {
        await fn();
        setRefresh((n) => n + 1);
      } catch (e) {
        setError(errorText(e));
      } finally {
        setBusy(false);
      }
    },
    [errorText, setRefresh, setError, setBusy],
  );
  const apply = (d: CreativeArtifactDetail) => {
    setData(d);
    setDirty(false);
  };
  const choose = async (id: string) => {
    if (!dirty || (await askConfirm(t("creative.artifacts.discard")))) {
      setSelected(id);
      setDirty(false);
    }
  };
  const download = async (id: string, name: string) => {
    if (!selected) return;
    const blob = await client.downloadAsset(space.id, selected, id);
    const url = URL.createObjectURL(blob),
      link = document.createElement("a");
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  };
  return { run, apply, choose, download };
}

export type Part2 = ReturnType<typeof useCreativeArtifactsPart2>;
