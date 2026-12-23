import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/** Renders page 1 of a PDF Blob into a crisp JPEG data URL for instant card preview */
export async function renderPdfFirstPageThumbnail(
  blob: Blob,
  targetWidth = 360,
): Promise<string | null> {
  try {
    const buffer = await blob.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({data: buffer});
    const pdf = await loadingTask.promise;
    const page = await pdf.getPage(1);

    const baseViewport = page.getViewport({scale: 1});
    const scale = targetWidth / Math.max(1, baseViewport.width);
    const viewport = page.getViewport({scale});

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvasContext: ctx,
      viewport,
      canvas,
    }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', 0.84);
    await loadingTask.destroy();
    return dataUrl;
  } catch {
    return null;
  }
}

export interface AudioFormatInfo {
  formatLabel: string;
  whatsappNative: boolean;
  extension: string;
  normalizedMime: string;
}

/** Identifies audio format and whether it matches WhatsApp native voice notes (.ogg/.opus) */
export function inspectAudioFormat(
  fileName: string,
  mimeType: string,
): AudioFormatInfo {
  const lowerName = fileName.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  if (
    lowerName.endsWith('.ogg') ||
    lowerName.endsWith('.oga') ||
    lowerMime.includes('audio/ogg')
  ) {
    return {
      formatLabel: 'OGG Opus',
      whatsappNative: true,
      extension: 'ogg',
      normalizedMime: 'audio/ogg; codecs=opus',
    };
  }

  if (lowerName.endsWith('.opus') || lowerMime.includes('audio/opus')) {
    return {
      formatLabel: 'OPUS',
      whatsappNative: true,
      extension: 'ogg',
      normalizedMime: 'audio/ogg; codecs=opus',
    };
  }

  if (lowerName.endsWith('.mp3') || lowerMime.includes('mpeg')) {
    return {
      formatLabel: 'MP3',
      whatsappNative: false,
      extension: 'mp3',
      normalizedMime: 'audio/mpeg',
    };
  }

  if (
    lowerName.endsWith('.m4a') ||
    lowerName.endsWith('.mp4') ||
    lowerMime.includes('mp4')
  ) {
    return {
      formatLabel: 'M4A',
      whatsappNative: false,
      extension: 'm4a',
      normalizedMime: 'audio/mp4',
    };
  }

  if (lowerName.endsWith('.aac') || lowerMime.includes('aac')) {
    return {
      formatLabel: 'AAC',
      whatsappNative: false,
      extension: 'aac',
      normalizedMime: 'audio/aac',
    };
  }

  if (lowerName.endsWith('.webm') || lowerMime.includes('webm')) {
    return {
      formatLabel: 'WEBM',
      whatsappNative: false,
      extension: 'webm',
      normalizedMime: 'audio/webm; codecs=opus',
    };
  }

  if (lowerName.endsWith('.wav') || lowerMime.includes('wav')) {
    return {
      formatLabel: 'WAV',
      whatsappNative: false,
      extension: 'wav',
      normalizedMime: 'audio/wav',
    };
  }

  return {
    formatLabel: 'Audio',
    whatsappNative: false,
    extension: 'ogg',
    normalizedMime: mimeType || 'audio/ogg',
  };
}

/** Measures audio duration cleanly using an HTMLAudioElement */
export function getAudioDuration(blob: Blob): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    audio.preload = 'metadata';

    const finish = (val?: number) => {
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(val && Number.isFinite(val) && val > 0 ? val : undefined);
    };

    const timer = window.setTimeout(() => finish(undefined), 2500);

    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      if (audio.duration === Infinity) {
        // Workaround for some WebM blobs without explicit duration header
        audio.currentTime = 1e6;
        audio.ontimeupdate = () => {
          audio.ontimeupdate = null;
          const d = audio.duration;
          audio.currentTime = 0;
          finish(d);
        };
      } else {
        finish(audio.duration);
      }
    };

    audio.onerror = () => {
      window.clearTimeout(timer);
      finish(undefined);
    };

    audio.src = url;
  });
}

/** Picks the best MediaRecorder MIME type, prioritizing WhatsApp's native OGG/Opus */
export function pickPreferredRecorderMimeType(): {
  mimeType: string;
  extension: string;
  formatLabel: string;
  whatsappNative: boolean;
} {
  if (typeof MediaRecorder === 'undefined') {
    return {
      mimeType: '',
      extension: 'ogg',
      formatLabel: 'OGG Opus',
      whatsappNative: true,
    };
  }

  const candidates = [
    {
      mimeType: 'audio/ogg; codecs=opus',
      extension: 'ogg',
      formatLabel: 'OGG Opus',
      whatsappNative: true,
    },
    {
      mimeType: 'audio/ogg',
      extension: 'ogg',
      formatLabel: 'OGG',
      whatsappNative: true,
    },
    {
      mimeType: 'audio/mp4',
      extension: 'm4a',
      formatLabel: 'M4A',
      whatsappNative: false,
    },
    {
      mimeType: 'audio/webm; codecs=opus',
      extension: 'webm',
      formatLabel: 'WEBM Opus',
      whatsappNative: false,
    },
    {
      mimeType: 'audio/webm',
      extension: 'webm',
      formatLabel: 'WEBM',
      whatsappNative: false,
    },
  ];

  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) {
      return c;
    }
  }

  return {
    mimeType: '',
    extension: 'ogg',
    formatLabel: 'Audio',
    whatsappNative: false,
  };
}

export function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${rem.toString().padStart(2, '0')}`;
}

export function isAudioFileName(fileName: string, mimeType: string): boolean {
  const lower = fileName.toLowerCase();
  return (
    mimeType.startsWith('audio/') ||
    /\.(ogg|oga|opus|mp3|m4a|aac|wav|webm|flac)$/i.test(lower)
  );
}
