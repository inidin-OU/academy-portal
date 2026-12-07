"use client";

/**
 * The Studio recorder's provider: it keeps one recorder session for the whole app, ties it to the page and draws
 * its panel. The state, the actions, the effects and the panels are in ./recorder-bar/.
 */

import { createContext, useContext, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { can, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { canRecord } from "@/lib/studio-recorder";
import { useErrorText } from "@/lib/use-error-text";
import { AnnotationOverlay } from "./annotation-overlay";
import { recorderActions } from "./recorder-bar/actions";
import { SIDEBAR } from "./recorder-bar/common";
import {
  useAutoPreview,
  useCameraAccess,
  useHostClosed,
  useLeaveGuard,
  useLiveSink,
  useMarkShortcuts,
  useMeter,
  usePreviewRelease,
  usePreviewSink,
  useRecorderRelease,
  useResultUrl,
  useSidePanel,
  useSlowStart,
  useStoredBackground,
  useWindowSize,
} from "./recorder-bar/effects";
import { viewOf, wantsPreview } from "./recorder-bar/machine";
import { RecorderPanel } from "./recorder-bar/panel";
import { RecorderSession } from "./recorder-bar/session";

interface RecorderControls {
  /** Opens the recorder (call from a click): in its own window where possible. */
  open(): void;
  isOpen: boolean;
  /** Goes up whenever a recording was saved, so the library can reload. */
  savedCount: number;
}

const RecorderContext = createContext<RecorderControls>({ open: () => {}, isOpen: false, savedCount: 0 });

/** The recorder's controls for any page: open it, whether it is open, and how many recordings were saved. */
export const useRecorder = () => useContext(RecorderContext);

/**
 * The Studio recorder. All state, the recording and the upload live here, in the main window; the
 * controls are drawn into a window of their own (Picture-in-Picture: always on top, outside any
 * tab recording; else a popup), so people can switch tabs or windows and still control the
 * recording. Without such a window they show as a side panel, cut out of a recording of this tab.
 * Marks are drawn over the pages of this tab (see AnnotationOverlay).
 */
export function RecorderProvider({ children }: { children: ReactNode }) {
  const { session: auth } = useAuth();
  const { t, locale, dateTime } = useI18n();
  const errorText = useErrorText();
  const [session] = useState(() => new RecorderSession());
  const { cropTo, setMarks } = session;
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getSnapshot);
  const previewVideo = useRef<HTMLVideoElement>(null);
  const live = useRef<HTMLVideoElement>(null);
  const view = viewOf(state);
  const { isOpen, host, phase, armed } = state;
  const actions = recorderActions(session, state, { t, dateTime, locale, errorText, auth });

  useSidePanel(view.inline);
  useLeaveGuard(session, host);
  useRecorderRelease(session);
  useStoredBackground(session);
  usePreviewRelease(session);
  const wantPreview = wantsPreview(state) && canRecord();
  useCameraAccess(session, wantPreview);
  useAutoPreview(session, {
    wantPreview,
    mode: state.mode,
    cameraAccess: state.cameraAccess,
    showPreview: actions.showPreview,
  });
  useSlowStart(session, state.starting);
  usePreviewSink({ video: previewVideo, preview: state.preview, host, cameraMode: view.cameraMode, phase });
  useResultUrl(state.result);
  useLiveSink({ video: live, session, phase, isOpen, host });
  useWindowSize(host, view.compact);
  useMeter(session, phase);
  useMarkShortcuts(session, { marking: view.marking, armed, host });
  useHostClosed(session, host);

  const controls: RecorderControls = { open: () => void actions.open(), isOpen, savedCount: state.savedCount };
  const show = isOpen && auth && can(auth.user, "teach");
  const panel = (
    <RecorderPanel state={state} view={view} actions={actions} t={t} previewVideo={previewVideo} live={live} />
  );

  return (
    <RecorderContext.Provider value={controls}>
      {children}
      {show && (
        <>
          {/* What a recording of this tab shows: everything but the side panel. */}
          <div
            ref={cropTo}
            aria-hidden
            className="pointer-events-none fixed inset-y-0 left-0"
            style={{ right: view.inline ? SIDEBAR : 0 }}
          />
          {view.marking && (
            <AnnotationOverlay
              armed={armed}
              color={state.color}
              fadeSeconds={state.fade ? 5 : null}
              marks={state.marks}
              setMarks={setMarks}
              onDrawn={() => actions.arm(null)}
            />
          )}
          {host ? (
            createPortal(panel, host.container)
          ) : (
            <div
              className="fixed inset-y-0 right-0 z-[2147483001] border-l border-slate-700 shadow-[-4px_0_16px_rgba(0,0,0,0.25)]"
              style={{ width: SIDEBAR }}
            >
              {panel}
            </div>
          )}
        </>
      )}
    </RecorderContext.Provider>
  );
}
