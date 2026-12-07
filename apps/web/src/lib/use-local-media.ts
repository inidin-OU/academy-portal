"use client";

import { useEffect, useRef, useState } from "react";
import { BackgroundUnavailableError, withBackground, type CameraBackground } from "./camera-background";

export interface LocalMedia {
  /** The tracks being sent right now (a new object whenever one starts or stops), or null. */
  stream: MediaStream | null;
  camOn: boolean;
  micOn: boolean;
  setCamOn: (on: boolean) => void;
  setMicOn: (on: boolean) => void;
  /** The browser refused the camera or microphone. */
  failed: boolean;
  /** The background effect couldn't start (old browser, no WebAssembly): the plain camera is sent. */
  backgroundFailed: boolean;
}

export interface LocalMediaOptions {
  /** Whether the camera and the microphone may be used at all right now. */
  camera: boolean;
  microphone: boolean;
  /** Chosen devices (deviceId), or the browser's default. */
  cameraId?: string;
  micId?: string;
  /** What is behind the person: blurred or replaced in the browser before anything is sent. */
  background?: CameraBackground;
}

/**
 * Camera and microphone for a live room, each switched on and off on its own. "Off" stops
 * the device (the camera light goes out) instead of sending black frames. A device is only
 * opened while it is both wanted and allowed; losing the right switches it off. The camera
 * picture gets its background effect here, so only the processed picture ever leaves.
 */
export function useLocalMedia({
  camera,
  microphone,
  cameraId,
  micId,
  background = { kind: "none" },
}: LocalMediaOptions): LocalMedia {
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [rawVideo, setRawVideo] = useState<MediaStreamTrack | null>(null);
  const [audio, setAudio] = useState<MediaStreamTrack | null>(null);
  const [video, setVideo] = useState<MediaStreamTrack | null>(null);
  const [failed, setFailed] = useState(false);
  const [backgroundFailed, setBackgroundFailed] = useState(false);

  useEffect(() => {
    if (!camera) setCamOn(false);
  }, [camera]);
  useEffect(() => {
    if (!microphone) setMicOn(false);
  }, [microphone]);

  useDevice(camera && camOn, "video", cameraId, setRawVideo, () => {
    setCamOn(false);
    setFailed(true);
  });
  useDevice(microphone && micOn, "audio", micId, setAudio, () => {
    setMicOn(false);
    setFailed(true);
  });

  // The background effect, restarted when the picture or the choice changes.
  const bgKey = JSON.stringify(background);
  useEffect(() => {
    if (!rawVideo) return setVideo(null);
    const bg = JSON.parse(bgKey) as CameraBackground;
    if (bg.kind === "none") {
      setBackgroundFailed(false);
      return setVideo(rawVideo);
    }
    let cancelled = false;
    let stop = () => {};
    withBackground(new MediaStream([rawVideo]), bg)
      .then((effect) => {
        if (cancelled) return effect.stop();
        stop = effect.stop;
        setBackgroundFailed(false);
        setVideo(effect.stream.getVideoTracks()[0] ?? rawVideo);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        // Better the room as it is than no picture at all.
        if (err instanceof BackgroundUnavailableError) setBackgroundFailed(true);
        setVideo(rawVideo);
      });
    return () => {
      cancelled = true;
      stop();
    };
  }, [rawVideo, bgKey]);

  const [stream, setStream] = useState<MediaStream | null>(null);
  useEffect(() => {
    const tracks = [audio, video].filter((t): t is MediaStreamTrack => t !== null);
    setStream(tracks.length ? new MediaStream(tracks) : null);
  }, [audio, video]);

  return {
    stream,
    camOn,
    micOn,
    setCamOn: (on) => {
      if (on) setFailed(false);
      setCamOn(on);
    },
    setMicOn: (on) => {
      if (on) setFailed(false);
      setMicOn(on);
    },
    failed,
    backgroundFailed,
  };
}

/** Opens one device while `on` (again when another one is chosen), and stops it when switched off or unmounted. */
function useDevice(
  on: boolean,
  kind: "audio" | "video",
  deviceId: string | undefined,
  set: (t: MediaStreamTrack | null) => void,
  onError: () => void,
) {
  const errorRef = useRef(onError);
  errorRef.current = onError;
  useEffect(() => {
    if (!on) return;
    let track: MediaStreamTrack | null = null;
    let cancelled = false;
    const device = deviceId ? { deviceId: { exact: deviceId } } : {};
    navigator.mediaDevices
      .getUserMedia(
        kind === "video"
          ? { video: { width: 1280, height: 720, ...device } }
          : { audio: { echoCancellation: true, noiseSuppression: true, ...device } },
      )
      .then((s) => {
        track = s.getTracks()[0] ?? null;
        if (cancelled) return track?.stop();
        // The device went away (unplugged, taken by another app).
        if (track) track.onended = () => errorRef.current();
        set(track);
      })
      .catch(() => !cancelled && errorRef.current());
    return () => {
      cancelled = true;
      track?.stop();
      set(null);
    };
  }, [on, kind, deviceId, set]);
}

/** The cameras and microphones of this computer (names only once access was allowed). */
export function useDevices(refresh: unknown): { cameras: MediaDeviceInfo[]; microphones: MediaDeviceInfo[] } {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    const load = () =>
      void navigator.mediaDevices
        ?.enumerateDevices()
        .then(setDevices)
        .catch(() => {});
    load();
    navigator.mediaDevices?.addEventListener("devicechange", load);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", load);
  }, [refresh]);
  return {
    cameras: devices.filter((d) => d.kind === "videoinput" && d.deviceId),
    microphones: devices.filter((d) => d.kind === "audioinput" && d.deviceId),
  };
}

/** How loud the microphone is right now, 0–1, for a level meter. */
export function useAudioLevel(stream: MediaStream | null): number {
  const [level, setLevel] = useState(0);
  const track = stream?.getAudioTracks()[0] ?? null;
  useEffect(() => {
    if (!track) return setLevel(0);
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    const timer = setInterval(() => {
      analyser.getByteTimeDomainData(data);
      let peak = 0;
      for (const v of data) peak = Math.max(peak, Math.abs(v - 128));
      setLevel(Math.min(1, peak / 64));
    }, 100);
    return () => {
      clearInterval(timer);
      void ctx.close();
    };
  }, [track]);
  return level;
}
