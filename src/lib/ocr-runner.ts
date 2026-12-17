/**
 * Browser-side OCR (tesseract.js). Loaded lazily — it is only ever imported when a student picks an image proof,
 * so it adds nothing to the initial bundle and never runs on the server.
 */
export async function runOcr(file: File, onProgress?: (fraction: number) => void): Promise<string> {
  const { createWorker } = await import("tesseract.js");
  const worker = await createWorker("eng", 1, {
    logger: (m) => {
      if (m.status === "recognizing text" && typeof m.progress === "number") onProgress?.(m.progress);
    },
  });
  try {
    const { data } = await worker.recognize(file);
    return data.text ?? "";
  } finally {
    await worker.terminate();
  }
}
