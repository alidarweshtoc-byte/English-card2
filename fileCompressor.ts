export interface CompressedImageResult {
  file: File;
  originalBytes: number;
  finalBytes: number;
  wasCompressed: boolean;
  summaryText: string;
}

export interface PreparedDocumentResult {
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
  isGzipped: boolean;
  originalBytes: number;
  finalBytes: number;
  wasCompressed: boolean;
  summaryText: string;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('تعذر قراءة الصورة لضغطها. تأكد من سلامة الملف.'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('فشل ضغط الصورة في المتصفح.'));
          return;
        }
        resolve(blob);
      },
      mime,
      quality
    );
  });
}

/**
 * Automatically compresses and resizes images in the browser so even large
 * photos (up to 60 MB) shrink to a crisp, text-readable ~1–3 MB JPEG.
 */
export async function compressImageFile(file: File): Promise<CompressedImageResult> {
  const originalBytes = file.size;
  const TARGET_MAX_BYTES = 3.2 * 1024 * 1024;
  const SKIP_THRESHOLD_BYTES = 900 * 1024;

  const img = await loadImageElement(file);
  const origW = img.naturalWidth || img.width;
  const origH = img.naturalHeight || img.height;

  // Already compact and reasonably sized — keep original quality
  if (originalBytes <= SKIP_THRESHOLD_BYTES && origW <= 2048 && origH <= 2048) {
    return {
      file,
      originalBytes,
      finalBytes: originalBytes,
      wasCompressed: false,
      summaryText: `حجم الصورة مناسب (${formatFileSize(originalBytes)})`,
    };
  }

  const dimensionSteps = [2200, 1800, 1400];
  const qualitySteps = [0.85, 0.74, 0.62, 0.5];

  let bestBlob: Blob | null = null;

  for (const maxDim of dimensionSteps) {
    const scale = Math.min(1, maxDim / Math.max(origW, origH));
    const width = Math.max(1, Math.round(origW * scale));
    const height = Math.max(1, Math.round(origH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('تعذر تهيئة أداة ضغط الصور في المتصفح.');
    }

    // White background prevents transparent PNGs from turning black in JPEG
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    for (const q of qualitySteps) {
      const blob = await canvasToBlob(canvas, 'image/jpeg', q);
      if (!bestBlob || blob.size < bestBlob.size) {
        bestBlob = blob;
      }
      if (blob.size <= TARGET_MAX_BYTES) {
        bestBlob = blob;
        break;
      }
    }

    if (bestBlob && bestBlob.size <= TARGET_MAX_BYTES) {
      break;
    }
  }

  if (!bestBlob || (bestBlob.size >= originalBytes && originalBytes <= 10 * 1024 * 1024)) {
    return {
      file,
      originalBytes,
      finalBytes: originalBytes,
      wasCompressed: false,
      summaryText: `حجم الصورة مناسب (${formatFileSize(originalBytes)})`,
    };
  }

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
  const compressedFile = new File([bestBlob], `${baseName}.jpg`, {
    type: 'image/jpeg',
    lastModified: Date.now(),
  });

  return {
    file: compressedFile,
    originalBytes,
    finalBytes: compressedFile.size,
    wasCompressed: true,
    summaryText: `تم ضغط الصورة تلقائياً من ${formatFileSize(originalBytes)} إلى ${formatFileSize(compressedFile.size)}`,
  };
}

async function gzipBytes(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') {
    return null;
  }
  try {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    const copy = new Uint8Array(input.byteLength);
    copy.set(input);
    void writer.write(copy);
    void writer.close();
    const compressedBuffer = await new Response(cs.readable).arrayBuffer();
    return new Uint8Array(compressedBuffer);
  } catch {
    return null;
  }
}

/**
 * Prepares any document (PDF, DOCX, TXT, MD, CSV, JSON) for upload:
 * - Compresses text-based files by normalizing whitespace + gzip
 * - Attempts gzip compression on PDF/DOCX and keeps whichever is smaller
 * - Works smoothly with chunked binary upload so files up to 60 MB succeed
 */
export async function prepareDocumentForUpload(file: File): Promise<PreparedDocumentResult> {
  const originalBytes = file.size;
  const lower = file.name.toLowerCase();
  const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
  const isDocx =
    lower.endsWith('.docx') ||
    file.type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  const mimeType = isPdf
    ? 'application/pdf'
    : isDocx
      ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      : file.type || 'text/plain';

  let rawBytes: Uint8Array;

  // For plain text files, trim excess blank lines/spaces and cap to 80k chars before gzip
  if (!isPdf && !isDocx) {
    const text = await file.text();
    const normalizedText = text
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 80_000);
    rawBytes = new TextEncoder().encode(normalizedText);
  } else {
    const buffer = await file.arrayBuffer();
    rawBytes = new Uint8Array(buffer);
  }

  const gzipped = await gzipBytes(rawBytes);
  if (gzipped && gzipped.byteLength < rawBytes.byteLength * 0.96) {
    return {
      fileName: file.name,
      mimeType,
      bytes: gzipped,
      isGzipped: true,
      originalBytes,
      finalBytes: gzipped.byteLength,
      wasCompressed: true,
      summaryText: `تم ضغط الملف تلقائياً من ${formatFileSize(originalBytes)} إلى ${formatFileSize(gzipped.byteLength)}`,
    };
  }

  const shrunkText = !isPdf && !isDocx && rawBytes.byteLength < originalBytes;
  return {
    fileName: file.name,
    mimeType,
    bytes: rawBytes,
    isGzipped: false,
    originalBytes,
    finalBytes: rawBytes.byteLength,
    wasCompressed: shrunkText,
    summaryText: shrunkText
      ? `تم ضغط وتنسيق الملف من ${formatFileSize(originalBytes)} إلى ${formatFileSize(rawBytes.byteLength)}`
      : `تم تجهيز الملف (${formatFileSize(rawBytes.byteLength)}) للرفع المباشر`,
  };
}
