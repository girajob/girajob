// Face reading in the browser (models in /public/models/face, loaded only when a camera screen opens).
// Only the 128-number signature goes to the server; no image is ever uploaded by these screens.
import { useEffect, useRef, useState } from "react";
import type { FaceRead } from "./face-rules";

type FaceApi = typeof import("@vladmandic/face-api");
let loading: Promise<FaceApi> | null = null;

export function loadFaceApi() {
  loading ??= (async () => {
    const faceapi = await import("@vladmandic/face-api");
    await (faceapi.tf as unknown as { ready: () => Promise<void> }).ready();
    const url = "/models/face";
    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(url),
      faceapi.nets.faceLandmark68Net.loadFromUri(url),
      faceapi.nets.faceRecognitionNet.loadFromUri(url),
    ]);
    return faceapi;
  })().catch((e) => { loading = null; throw e; });
  return loading;
}

/** Every face in the picture, with its signature. */
export async function readFaces(input: HTMLVideoElement | HTMLImageElement): Promise<FaceRead[]> {
  const faceapi = await loadFaceApi();
  const frameWidth = input instanceof HTMLVideoElement ? input.videoWidth : input.naturalWidth;
  if (!frameWidth) return [];
  const found = await faceapi
    .detectAllFaces(input, new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  return found.map((f) => ({
    score: f.detection.score,
    box: { width: f.detection.box.width, height: f.detection.box.height },
    frameWidth,
    descriptor: Array.from(f.descriptor),
  }));
}

/** Signature of the registration photo (to check the selfie is the same person). Null when no single face is found. */
export async function readPhoto(url: string) {
  const img = new Image();
  img.crossOrigin = "anonymous";
  img.src = url;
  await img.decode();
  const faces = await readFaces(img);
  return faces.length === 1 ? faces[0]!.descriptor : null;
}

/** Opens the camera into a video element. facing 'user' = selfie, 'environment' = back camera (gate). */
export function useCamera(facing: "user" | "environment") {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"abrindo" | "pronta" | "erro">("abrindo");
  useEffect(() => {
    let stream: MediaStream | null = null;
    let gone = false;
    void (async () => {
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (gone) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        if (video.current) {
          video.current.srcObject = s;
          await video.current.play();
        }
        setState("pronta");
      } catch {
        if (!gone) setState("erro");
      }
    })();
    return () => { gone = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [facing]);
  return { video, state };
}
