"use client";

import { useState } from "react";
import type { CourseDetail } from "@academy/contracts";
import { PublishVersionDialog } from "@/components/course-versions";
import { useDialog } from "@/components/form-dialog";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "@/lib/use-error-text";

/**
 * The course editor's "Publish" in its header. A draft publishes on the click. A published course
 * (with `versions`) offers "Publish a new version" instead: the window asks what changed and
 * whether people train again (ADR 0040); what came of it shows beside the button.
 */
export function PublishButton({
  token,
  course,
  blockedHint,
  versions,
  onChange,
  onError,
}: {
  token: string;
  course: CourseDetail;
  /** Why publishing isn't possible yet (no content); the button is off while set. */
  blockedHint?: string;
  /** Published courses record versions (not programmes). */
  versions?: boolean;
  onChange: (c: CourseDetail) => void;
  onError: (error: string | null) => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const dialog = useDialog();
  const [publishing, setPublishing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const published = course.status === "published";

  async function publish() {
    setPublishing(true);
    onError(null);
    try {
      onChange((await api.publishCourse(token, course.id)).course);
    } catch (err) {
      onError(errorText(err));
    } finally {
      setPublishing(false);
    }
  }

  if (published && versions)
    return (
      <>
        <Button variant="secondary" onClick={() => dialog.show()} data-testid="publish-new-version">
          {t("author.versions.publish")}
        </Button>
        {notice && (
          <p className="basis-full text-sm text-green-700 sm:text-right dark:text-green-400" role="status">
            {notice}
          </p>
        )}
        {dialog.open && (
          <PublishVersionDialog
            token={token}
            course={course}
            onClose={dialog.hide}
            onPublished={(c, text) => {
              onChange(c);
              setNotice(text);
            }}
          />
        )}
      </>
    );
  return (
    <Button onClick={publish} disabled={publishing || !!blockedHint || published} title={blockedHint}>
      {published
        ? t("author.editor.published")
        : publishing
          ? t("author.editor.publishing")
          : t("author.editor.publish")}
    </Button>
  );
}
