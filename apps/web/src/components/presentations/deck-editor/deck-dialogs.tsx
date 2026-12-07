// What opens over the editor: the presentation itself, the Studio's recordings, links, uploads, the
// presenter, and whiteboards and diagrams (choosing one, taking its picture, editing a whiteboard).
import type { CanvasDeck } from "@academy/contracts";
import { useI18n } from "@/lib/i18n";
import { BoardPicker, DiagramPicture, LinkDialog, StudioPicker, UploadDialog, WhiteboardDialog } from "../boards";
import { DeckPlayer } from "../deck-player";
import { PresenterDialog } from "../presenter";
import type { DeckActions } from "./deck-actions";
import type { DeckMedia } from "./use-deck-media";

export interface DeckDialogsProps {
  presentationId: string;
  imageBase: string;
  deck: CanvasDeck;
  errorText: (e: unknown) => string;
  setSaveError: (error: string | null) => void;
  presenting: boolean;
  stopPresenting: () => void;
  presenterDialog: boolean;
  setPresenterDialog: (open: boolean) => void;
  actions: Pick<DeckActions, "savePresenter" | "removePresenter">;
  media: DeckMedia;
}

export function DeckDialogs({
  presentationId,
  imageBase,
  deck,
  errorText,
  setSaveError,
  presenting,
  stopPresenting,
  presenterDialog,
  setPresenterDialog,
  actions,
  media,
}: DeckDialogsProps) {
  const { t } = useI18n();
  const { videos, upload, picker, snap, editBoard } = media;
  return (
    <>
      {presenting && (
        <div className="fixed inset-0 z-[70] flex flex-col bg-slate-950">
          <DeckPlayer
            deck={deck}
            imageBase={imageBase}
            videos={videos}
            presenterFor={presentationId}
            presenter
            className="min-h-0 flex-1"
          />
          <button
            type="button"
            onClick={stopPresenting}
            className="absolute top-3 right-3 rounded-full bg-white/10 px-3 py-1.5 text-xs font-medium text-white backdrop-blur hover:bg-white/20"
          >
            {t("studio.presentations.editor.stopPresenting")}
          </button>
        </div>
      )}
      {media.studio && (
        <StudioPicker
          onPick={media.pickRecording}
          onUpload={media.uploadFromStudio}
          onLink={media.linkFromStudio}
          onClose={media.closeStudio}
        />
      )}
      {media.linking && <LinkDialog onAdd={media.addEmbed} onClose={media.closeLink} />}
      {upload && (
        <UploadDialog
          key={upload.file.name + upload.file.size}
          file={upload.file}
          state={upload.asset ? (videos[upload.asset] ?? null) : null}
          onStart={(transcribe) => void media.startUpload(transcribe)}
          onClose={() => media.setUpload(null)}
        />
      )}
      {presenterDialog && (
        <PresenterDialog
          presentationId={presentationId}
          presenter={deck.presenter}
          onSave={actions.savePresenter}
          onRemove={actions.removePresenter}
          onClose={() => setPresenterDialog(false)}
        />
      )}
      {picker && (
        <BoardPicker
          source={picker}
          onPick={(ref) => media.takeBoard({ source: picker, ref })}
          onClose={() => media.setPicker(null)}
        />
      )}
      {snap?.source === "diagram" && (
        <DiagramPicture
          diagramId={snap.ref}
          onDone={(picture) => void media.boardPictureTaken(snap, picture)}
          onError={(e) => {
            media.setSnap(null);
            media.setBusy(null);
            setSaveError(errorText(e));
          }}
        />
      )}
      {editBoard && (
        <WhiteboardDialog
          id={editBoard.ref}
          onClose={(changed) => {
            const b = editBoard;
            media.setEditBoard(null);
            if (changed) media.takeBoard({ source: "whiteboard", ref: b.ref, item: b.item });
          }}
        />
      )}
    </>
  );
}
