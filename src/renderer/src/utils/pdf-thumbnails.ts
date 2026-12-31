import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function renderAndSavePdfSlideThumbnails(
  meetingId: string,
  storedPdfPath: string,
  maxPages = 60
): Promise<boolean> {
  const bytes = await window.adboardApi.readDocumentBytes(storedPdfPath);
  if (!bytes || bytes.byteLength === 0) return false;

  const loadingTask = pdfjsLib.getDocument({
    data: bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes),
    verbosity: 0
  });
  const pdfDoc = await loadingTask.promise;
  const pageCount = Math.min(pdfDoc.numPages, maxPages);
  const rendered: Array<{ slideNumber: number; dataUrl: string }> = [];

  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const targetWidth = 960;
    const scale = Math.min(2, Math.max(0.5, targetWidth / Math.max(1, baseViewport.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    rendered.push({ slideNumber: pageNum, dataUrl });
  }

  await (pdfDoc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> }).destroy?.();

  if (rendered.length > 0) {
    await window.adboardApi.saveSlideImages({
      meetingId,
      images: rendered
    });
    return true;
  }
  return false;
}
