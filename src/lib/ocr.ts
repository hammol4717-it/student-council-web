// 사진 → 글자 (OCR). tesseract.js 가 브라우저 안에서 돈다: 사진은 서버로 가지 않고, 처음 한 번 한국어 글자 모델만 내려받는다.
// R 버전(magick + tesseract)과 같게: 회전 정보 반영, 폭 1400~2200px, 흑백, 밝기 고르게, 한 덩어리 글로 읽기(psm 6).
import { createWorker, PSM, type Worker } from "tesseract.js";

let worker: Promise<Worker> | null = null;
let onProg: ((p: number, what: string) => void) | null = null;

function getWorker(): Promise<Worker> {
  if (!worker) {
    worker = (async () => {
      const w = await createWorker(["kor", "eng"], 1, {
        logger: (m) => onProg?.(m.progress ?? 0, m.status === "recognizing text" ? "읽는 중" : "글자 모델 준비 중"),
      });
      await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
      return w;
    })();
  }
  return worker;
}

/** 휴대폰 사진을 읽기 좋게 (캔버스) */
async function prepare(file: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = bmp.width > 2200 ? 2200 / bmp.width : bmp.width < 1400 ? 1400 / bmp.width : 1;
  const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
  const cv = new OffscreenCanvas(w, h);
  const ctx = cv.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0, w, h);
  const img = ctx.getImageData(0, 0, w, h), px = img.data;
  const hist = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const g = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    px[i] = g; hist[g]++;
  }
  // 밝기 고르게: 아래·위 1% 를 잘라 0~255 로 늘린다
  const n = w * h; let lo = 0, hi = 255, acc = 0;
  for (; lo < 255 && (acc += hist[lo]) < n * 0.01; lo++);
  acc = 0;
  for (; hi > 0 && (acc += hist[hi]) < n * 0.01; hi--);
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((px[i] - lo) * 255) / span));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return cv.convertToBlob({ type: "image/png" });
}

/** 사진 한 장 → 글자. 실패하면 "" */
export async function ocrImage(file: Blob, progress?: (p: number, what: string) => void): Promise<string> {
  onProg = progress ?? null;
  try {
    const w = await getWorker();
    let input: Blob = file;
    try { input = await prepare(file); } catch { /* 캔버스가 안 되면 원본으로 */ }
    const r = await w.recognize(input);
    return r.data.text ?? "";
  } catch {
    return "";
  } finally {
    onProg = null;
  }
}
