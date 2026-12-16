// MediaPipe 延遲載入。WASM 從 jsDelivr、模型從 Google 的儲存空間載入（合計約 20 MB），
// 第一次使用需要網路，之後由瀏覽器快取。版本必須與 package.json 的 @mediapipe/tasks-vision 完全相同。
import type { FaceLandmarker, PoseLandmarker } from '@mediapipe/tasks-vision';

export const MEDIAPIPE_VERSION = '0.10.35';
export const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${MEDIAPIPE_VERSION}/wasm`;
export const FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
export const POSE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task';

let visionPromise: Promise<typeof import('@mediapipe/tasks-vision')> | null = null;
let filesetPromise: Promise<unknown> | null = null;
let facePromise: Promise<FaceLandmarker> | null = null;
let posePromise: Promise<PoseLandmarker> | null = null;

async function loadVision() {
  visionPromise ??= import('@mediapipe/tasks-vision').catch((error) => {
    visionPromise = null;
    throw error;
  });
  const vision = await visionPromise;
  filesetPromise ??= vision.FilesetResolver.forVisionTasks(WASM_BASE).catch((error) => {
    filesetPromise = null;
    throw error;
  });
  const fileset = (await filesetPromise) as Parameters<typeof vision.FaceLandmarker.createFromOptions>[0];
  return { vision, fileset };
}

/** 先試 GPU，失敗（部分內顯不支援）就改用 CPU */
async function withDelegateFallback<T>(create: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<T> {
  try {
    return await create('GPU');
  } catch (e) {
    console.warn('MediaPipe GPU 初始化失敗，改用 CPU', e);
    return create('CPU');
  }
}

export function getFaceLandmarker(): Promise<FaceLandmarker> {
  facePromise ??= (async () => {
    const { vision, fileset } = await loadVision();
    return withDelegateFallback((delegate) =>
      vision.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: FACE_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFacialTransformationMatrixes: true,
        outputFaceBlendshapes: false,
      }),
    );
  })().catch((e) => {
    facePromise = null;
    throw e;
  });
  return facePromise;
}

export function getPoseLandmarker(): Promise<PoseLandmarker> {
  posePromise ??= (async () => {
    const { vision, fileset } = await loadVision();
    return withDelegateFallback((delegate) =>
      vision.PoseLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: POSE_MODEL_URL, delegate },
        runningMode: 'VIDEO',
        numPoses: 1,
      }),
    );
  })().catch((e) => {
    posePromise = null;
    throw e;
  });
  return posePromise;
}

/** MediaPipe 要求每次呼叫的時間戳嚴格遞增 */
export class MonotonicClock {
  private last = 0;
  now(): number {
    const t = Math.max(performance.now(), this.last + 1);
    this.last = t;
    return t;
  }
}
