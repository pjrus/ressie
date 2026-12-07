import { loadResumesList, saveResumesList } from './storageManager';

const THUMBNAIL_MAX_WIDTH = 240;

/**
 * Captures the rendered PDF page canvas as a compact JPEG thumbnail.
 * Scales down directly from react-pdf's existing <canvas> without heavy DOM capture libs.
 * @param {React.RefObject} pdfViewerRef - Reference to the PdfViewer container
 * @param {number} quality - JPEG quality (0-1, default 0.4)
 * @returns {Promise<string|null>} Base64 data URL of the thumbnail, or null if unavailable
 */
export async function capturePdfThumbnail(pdfViewerRef, quality = 0.4) {
  try {
    if (typeof document === 'undefined' || !pdfViewerRef?.current) {
      return null;
    }

    const sourceCanvas = pdfViewerRef.current.querySelector('canvas');
    if (!sourceCanvas || sourceCanvas.width <= 0 || sourceCanvas.height <= 0) {
      return null;
    }

    const scale = Math.min(1, THUMBNAIL_MAX_WIDTH / sourceCanvas.width);
    const width = Math.max(1, Math.round(sourceCanvas.width * scale));
    const height = Math.max(1, Math.round(sourceCanvas.height * scale));

    const outCanvas = document.createElement('canvas');
    outCanvas.width = width;
    outCanvas.height = height;

    const ctx = outCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(sourceCanvas, 0, 0, width, height);

    return outCanvas.toDataURL('image/jpeg', quality);
  } catch (error) {
    console.error('Failed to capture PDF thumbnail:', error);
    return null;
  }
}

/**
 * Saves a thumbnail to a resume in localStorage
 * @param {string} resumeId - The resume ID
 * @param {string} base64Data - The base64 data URL of the thumbnail
 */
export function saveThumbnail(resumeId, base64Data) {
  try {
    if (!base64Data) return;

    const resumes = loadResumesList();
    const resumeIndex = resumes.findIndex((r) => r.id === resumeId);

    if (resumeIndex !== -1) {
      resumes[resumeIndex].thumbnail = base64Data;
      saveResumesList(resumes);
    }
  } catch (error) {
    console.error('Failed to save thumbnail:', error);
  }
}

/**
 * Captures and saves a thumbnail in one operation
 * @param {React.RefObject} pdfViewerRef - Reference to the PdfViewer container
 * @param {string} resumeId - The resume ID
 * @param {number} quality - JPEG quality (0-1)
 * @returns {Promise<boolean>} True if successful, false otherwise
 */
export async function captureAndSaveThumbnail(pdfViewerRef, resumeId, quality = 0.4) {
  try {
    const base64Data = await capturePdfThumbnail(pdfViewerRef, quality);
    if (base64Data) {
      saveThumbnail(resumeId, base64Data);
      return true;
    }
    return false;
  } catch (error) {
    console.error('Failed to capture and save thumbnail:', error);
    return false;
  }
}
