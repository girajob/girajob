// Face reading in the browser (models in /public/models/face, loaded only when a camera screen opens).
// Only the 128-number signature goes to the server; no image is ever uploaded by these screens.
import { useEffect, useRef, useState } from "react";
import type { FaceRead } from "./face-rules";

type FaceApi = typeof import("@vladmandic/face-api");
const MODELS = "/models/face";
let detector: Promise<FaceApi> | null = null;
let full: Promise<FaceApi> | null = null;
let fullReady = false;
/** True once the whole reader is loaded and warmed up. */
export const faceReaderReady = () => fullReady;

/** Small part first (≈190 KB): only finds where the face is, to guide the framing fast. */
export function loadFaceDetector() {
  detector ??= (async () => {
    const faceapi = await import("@vladmandic/face-api");
    await (faceapi.tf as unknown as { ready: () => Promise<void> }).ready();
    await faceapi.nets.tinyFaceDetector.loadFromUri(MODELS);
    return faceapi;
  })().catch((e) => { detector = null; throw e; });
  return detector;
}

/** Everything (≈7 MB): also reads the face signature. Start it early; the sw keeps the files for next time. */
export function loadFaceApi() {
  full ??= (async () => {
    const faceapi = await loadFaceDetector();
    await Promise.all([faceapi.nets.faceLandmark68Net.loadFromUri(MODELS), faceapi.nets.faceRecognitionNet.loadFromUri(MODELS)]);
    // Warm-up: the first run of each net compiles the graphics shaders (seconds on a phone). Do it now, on a blank
    // picture, so the first real read is fast.
    try {
      const blank = document.createElement("canvas");
      blank.width = blank.height = 150;
      // Yield between steps so taps (like "Cancelar") are not held up.
      const breathe = () => new Promise((r) => setTimeout(r, 30));
      await faceapi.detectAllFaces(blank, detectorOptions(faceapi));
      await breathe();
      await faceapi.nets.faceLandmark68Net.detectLandmarks(blank);
      await breathe();
      await faceapi.computeFaceDescriptor(blank);
    } catch { /* warm-up only */ }
    fullReady = true;
    return faceapi;
  })().catch((e) => { full = null; throw e; });
  return full;
}

type Frame = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement;
const widthOf = (input: Frame) => input instanceof HTMLVideoElement ? input.videoWidth : input instanceof HTMLImageElement ? input.naturalWidth : input.width;
const detectorOptions = (faceapi: FaceApi) => new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.4 });

/** Every face in the picture, with its signature. */
export async function readFaces(input: Frame): Promise<FaceRead[]> {
  const faceapi = await loadFaceApi();
  const frameWidth = widthOf(input);
  if (!frameWidth) return [];
  const found = await faceapi.detectAllFaces(input, detectorOptions(faceapi)).withFaceLandmarks().withFaceDescriptors();
  return found.map((f) => ({
    score: f.detection.score,
    box: { width: f.detection.box.width, height: f.detection.box.height },
    frameWidth,
    descriptor: Array.from(f.descriptor),
  }));
}

/** Only where the faces are (no signature): fast enough to run on every frame of a phone camera. */
export async function findFaces(input: Frame): Promise<FaceRead[]> {
  const faceapi = await loadFaceDetector();
  const frameWidth = widthOf(input);
  if (!frameWidth) return [];
  const found = await faceapi.detectAllFaces(input, detectorOptions(faceapi));
  return found.map((d) => ({ score: d.score, box: { width: d.box.width, height: d.box.height }, frameWidth, descriptor: [] }));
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
    const el = video.current;
    return () => {
      gone = true;
      stream?.getTracks().forEach((t) => t.stop());
      if (el) { el.pause(); el.srcObject = null; }
    };
  }, [facing]);
  return { video, state };
}
