import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Mic,
  Pause,
  Pencil,
  Pin,
  Play,
  RotateCcw,
  Share2,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import {Folder, SavedFileKind, SavedFileMeta} from '../types';
import {
  deleteFileRecord,
  formatBytes,
  getFileBlob,
  saveFileRecord,
  updateFileMeta,
} from '../lib/fileStore';
import {copyImageBlobToClipboard, normalizeText, uid} from '../lib/textUtils';
import {
  formatDuration,
  getAudioDuration,
  inspectAudioFormat,
  isAudioFileName,
  pickPreferredRecorderMimeType,
  renderPdfFirstPageThumbnail,
} from '../lib/mediaUtils';

interface FilesVaultProps {
  files: SavedFileMeta[];
  folders: Folder[];
  searchQuery: string;
  selectedFolderId: string | null;
  onlyPinned: boolean;
  isTrashView?: boolean;
  onFilesChange: (next: SavedFileMeta[]) => void;
  onToast: (message: string, tone?: 'info' | 'success' | 'warn') => void;
}

const WAVE_BARS = [35, 62, 48, 86, 54, 92, 44, 76, 65, 96, 52, 70, 40, 82, 58, 46, 74, 60];

export const FilesVault: React.FC<FilesVaultProps> = ({
  files,
  folders,
  searchQuery,
  selectedFolderId,
  onlyPinned,
  isTrashView = false,
  onFilesChange,
  onToast,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [kindFilter, setKindFilter] = useState<'all' | SavedFileKind>('all');
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [isDragging, setIsDragging] = useState(false);
  const [editingFile, setEditingFile] = useState<SavedFileMeta | null>(null);
  const [previewTarget, setPreviewTarget] = useState<{
    meta: SavedFileMeta;
    url: string;
  } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Inline audio playback state (only one audio plays at a time)
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [playProgress, setPlayProgress] = useState(0);
  const [playCurrentSec, setPlayCurrentSec] = useState(0);

  // Inline WhatsApp voice note recorder state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [recorderFormatLabel, setRecorderFormatLabel] = useState('OGG Opus');
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);

  // Build object URLs for image/audio thumbnails and lazily generate missing PDF page-1 thumbnails
  useEffect(() => {
    let active = true;
    const createdUrls: string[] = [];

    const loadAssets = async () => {
      const nextUrls: Record<string, string> = {};
      const patchedMetas: SavedFileMeta[] = [];

      for (const meta of files) {
        if (meta.kind === 'image' || meta.kind === 'audio') {
          const blob = await getFileBlob(meta.id);
          if (blob && active) {
            const url = URL.createObjectURL(blob);
            createdUrls.push(url);
            nextUrls[meta.id] = url;
          }
        } else if (meta.kind === 'pdf' && !meta.thumbnailDataUrl) {
          const blob = await getFileBlob(meta.id);
          if (blob && active) {
            const thumb = await renderPdfFirstPageThumbnail(blob, 360);
            if (thumb && active) {
              const updated = {...meta, thumbnailDataUrl: thumb};
              await updateFileMeta(updated);
              patchedMetas.push(updated);
            }
          }
        }
      }

      if (active) {
        setMediaUrls(nextUrls);
        if (patchedMetas.length > 0) {
          const patchMap = new Map(patchedMetas.map((m) => [m.id, m]));
          onFilesChange(files.map((f) => patchMap.get(f.id) ?? f));
        }
      }
    };

    loadAssets();
    return () => {
      active = false;
      createdUrls.forEach((u) => URL.revokeObjectURL(u));
    };
    // Intentionally depend on file IDs/timestamps to avoid re-running on play state
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files.map((f) => `${f.id}:${f.updatedAt}:${f.thumbnailDataUrl ? 1 : 0}`).join('|')]);

  // Clean up audio element and recorder stream on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const scopedFiles = useMemo(() => {
    return files.filter((file) =>
      isTrashView ? Boolean(file.deletedAt) : !file.deletedAt,
    );
  }, [files, isTrashView]);

  const filteredFiles = useMemo(() => {
    const q = normalizeText(searchQuery);
    return scopedFiles.filter((file) => {
      if (kindFilter !== 'all' && file.kind !== kindFilter) return false;
      if (!isTrashView && onlyPinned && !file.pinned) return false;
      if (!isTrashView && selectedFolderId && file.folderId !== selectedFolderId)
        return false;
      if (!q) return true;
      const haystack = normalizeText(
        `${file.title} ${file.customerTrigger} ${file.fileName} ${file.kind} ${file.formatLabel ?? ''}`,
      );
      return q.split(/\s+/).every((tok) => haystack.includes(tok));
    });
  }, [scopedFiles, kindFilter, isTrashView, onlyPinned, selectedFolderId, searchQuery]);

  const counts = useMemo(
    () => ({
      all: scopedFiles.length,
      pdf: scopedFiles.filter((f) => f.kind === 'pdf').length,
      image: scopedFiles.filter((f) => f.kind === 'image').length,
      audio: scopedFiles.filter((f) => f.kind === 'audio').length,
    }),
    [scopedFiles],
  );

  const ingestFileList = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: SavedFileMeta[] = [];

    for (const raw of Array.from(fileList)) {
      const isPdf =
        raw.type === 'application/pdf' ||
        raw.name.toLowerCase().endsWith('.pdf');
      const isImage = raw.type.startsWith('image/');
      const isAudio = isAudioFileName(raw.name, raw.type);

      if (!isPdf && !isImage && !isAudio) {
        onToast(`Formato no compatible: ${raw.name}`, 'warn');
        continue;
      }

      const defaultTitle = raw.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      const now = Date.now();
      let kind: SavedFileKind = isPdf ? 'pdf' : isImage ? 'image' : 'audio';
      let thumbnailDataUrl: string | undefined;
      let durationSec: number | undefined;
      let formatLabel: string | undefined;
      let whatsappNative: boolean | undefined;
      let finalMime = raw.type;
      let finalName = raw.name;
      let blobToStore: Blob = raw;

      if (isPdf) {
        finalMime = 'application/pdf';
        formatLabel = 'PDF';
        thumbnailDataUrl = (await renderPdfFirstPageThumbnail(raw, 360)) ?? undefined;
      } else if (isImage) {
        formatLabel = raw.type.split('/')[1]?.toUpperCase() || 'IMG';
      } else if (isAudio) {
        const info = inspectAudioFormat(raw.name, raw.type);
        formatLabel = info.formatLabel;
        whatsappNative = info.whatsappNative;
        finalMime = info.normalizedMime;
        if (info.whatsappNative && !finalName.toLowerCase().endsWith('.ogg')) {
          finalName = `${finalName.replace(/\.[^/.]+$/, '')}.ogg`;
        }
        blobToStore = new Blob([raw], {type: finalMime});
        durationSec = await getAudioDuration(blobToStore);
      }

      const meta: SavedFileMeta = {
        id: uid('file'),
        title:
          defaultTitle ||
          (isPdf ? 'Documento PDF' : isImage ? 'Imagen guardada' : 'Audio WhatsApp'),
        customerTrigger: '',
        fileName: finalName,
        mimeType: finalMime,
        kind,
        sizeBytes: blobToStore.size,
        folderId: selectedFolderId,
        pinned: false,
        usageCount: 0,
        thumbnailDataUrl,
        durationSec,
        formatLabel,
        whatsappNative,
        createdAt: now,
        updatedAt: now,
      };

      await saveFileRecord(meta, blobToStore);
      added.push(meta);
    }

    if (added.length > 0) {
      const next = [...added, ...files].sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
      onFilesChange(next);
      onToast(
        added.length === 1
          ? `Guardado "${added[0].title}"`
          : `${added.length} archivos guardados`,
        'success',
      );
      if (added.length === 1) {
        setEditingFile(added[0]);
      }
    }
  };

  const startRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      onToast('Tu navegador no permite grabar audio desde aquí', 'warn');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({audio: true});
      const pref = pickPreferredRecorderMimeType();
      setRecorderFormatLabel(pref.formatLabel);

      const recorder = pref.mimeType
        ? new MediaRecorder(stream, {mimeType: pref.mimeType})
        : new MediaRecorder(stream);

      recordStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      recordChunksRef.current = [];
      setRecordSeconds(0);
      setIsRecording(true);

      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        if (recordTimerRef.current) {
          window.clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        setIsRecording(false);

        if (recordChunksRef.current.length === 0) return;

        const mime = pref.mimeType || recorder.mimeType || 'audio/ogg; codecs=opus';
        const blob = new Blob(recordChunksRef.current, {type: mime});
        recordChunksRef.current = [];

        const durationSec = await getAudioDuration(blob);
        const now = Date.now();
        const stamp = new Date().toLocaleTimeString('es-CL', {
          hour: '2-digit',
          minute: '2-digit',
        });

        const meta: SavedFileMeta = {
          id: uid('aud'),
          title: `Audio ${stamp}`,
          customerTrigger: '',
          fileName: `audio-whatsapp-${now}.${pref.extension}`,
          mimeType: mime,
          kind: 'audio',
          sizeBytes: blob.size,
          folderId: selectedFolderId,
          pinned: false,
          usageCount: 0,
          durationSec: durationSec ?? recordSeconds,
          formatLabel: pref.formatLabel,
          whatsappNative: pref.whatsappNative,
          createdAt: now,
          updatedAt: now,
        };

        await saveFileRecord(meta, blob);
        const next = [meta, ...files].sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.createdAt - a.createdAt;
        });
        onFilesChange(next);
        setEditingFile(meta);
        onToast(
          pref.whatsappNative
            ? 'Nota de voz grabada en formato WhatsApp (OGG Opus)'
            : `Audio grabado en ${pref.formatLabel}`,
          'success',
        );
      };

      recorder.start();
    } catch {
      setIsRecording(false);
      onToast('No se concedió permiso al micrófono', 'warn');
    }
  };

  const stopRecording = (discard = false) => {
    const rec = mediaRecorderRef.current;
    if (!rec) return;
    if (discard) {
      recordChunksRef.current = [];
    }
    if (rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const togglePlayAudio = (meta: SavedFileMeta) => {
    const url = mediaUrls[meta.id];
    if (!url) return;

    // Pause if clicking the currently playing audio
    if (playingId === meta.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }

    const audio = new Audio(url);
    audioRef.current = audio;
    setPlayingId(meta.id);
    setPlayProgress(0);
    setPlayCurrentSec(0);

    audio.ontimeupdate = () => {
      const dur = audio.duration || meta.durationSec || 1;
      setPlayCurrentSec(audio.currentTime);
      setPlayProgress(Math.min(100, (audio.currentTime / dur) * 100));
    };

    audio.onended = () => {
      setPlayingId(null);
      setPlayProgress(0);
      setPlayCurrentSec(0);
    };

    audio.onerror = () => {
      setPlayingId(null);
      onToast('No se pudo reproducir este audio en el navegador', 'warn');
    };

    audio.play().catch(() => {
      setPlayingId(null);
      onToast('No se pudo iniciar la reproducción', 'warn');
    });
  };

  const seekAudio = (meta: SavedFileMeta, ratio: number) => {
    if (playingId !== meta.id || !audioRef.current) return;
    const dur = audioRef.current.duration || meta.durationSec || 0;
    if (dur > 0) {
      audioRef.current.currentTime = Math.max(0, Math.min(dur, dur * ratio));
    }
  };

  const bumpUsage = async (meta: SavedFileMeta) => {
    const updated = {
      ...meta,
      usageCount: meta.usageCount + 1,
      updatedAt: Date.now(),
    };
    await updateFileMeta(updated);
    onFilesChange(files.map((f) => (f.id === meta.id ? updated : f)));
  };

  const handleCopyImage = async (meta: SavedFileMeta) => {
    const blob = await getFileBlob(meta.id);
    if (!blob) {
      onToast('No se encontró el archivo local', 'warn');
      return;
    }
    const ok = await copyImageBlobToClipboard(blob);
    if (ok) {
      setCopiedId(meta.id);
      window.setTimeout(() => setCopiedId((p) => (p === meta.id ? null : p)), 1200);
      await bumpUsage(meta);
      onToast(`Imagen "${meta.title}" copiada — lista para pegar`, 'success');
    } else {
      onToast('Tu navegador no permitió copiar imagen; usa Descargar o Enviar', 'warn');
    }
  };

  const handleDownload = async (meta: SavedFileMeta) => {
    const blob = await getFileBlob(meta.id);
    if (!blob) {
      onToast('No se encontró el archivo local', 'warn');
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = meta.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    await bumpUsage(meta);
    onToast(`Descargando "${meta.title}"`, 'info');
  };

  const handleShare = async (meta: SavedFileMeta) => {
    const blob = await getFileBlob(meta.id);
    if (!blob) {
      onToast('No se encontró el archivo local', 'warn');
      return;
    }
    const shareFile = new File([blob], meta.fileName, {type: meta.mimeType});
    if (
      typeof navigator.share === 'function' &&
      typeof navigator.canShare === 'function' &&
      navigator.canShare({files: [shareFile]})
    ) {
      try {
        await navigator.share({title: meta.title, files: [shareFile]});
        await bumpUsage(meta);
      } catch {
        // User cancelled share sheet
      }
      return;
    }
    await handleDownload(meta);
    onToast('Descargado en su formato original para enviarlo en WhatsApp', 'info');
  };

  const handleOpenPreview = async (meta: SavedFileMeta) => {
    if (meta.kind === 'audio') {
      togglePlayAudio(meta);
      return;
    }
    const blob = await getFileBlob(meta.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    setPreviewTarget({meta, url});
  };

  const closePreview = () => {
    if (previewTarget) {
      URL.revokeObjectURL(previewTarget.url);
    }
    setPreviewTarget(null);
  };

  const handleTogglePin = async (meta: SavedFileMeta) => {
    const updated = {...meta, pinned: !meta.pinned, updatedAt: Date.now()};
    await updateFileMeta(updated);
    const next = files
      .map((f) => (f.id === meta.id ? updated : f))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.createdAt - a.createdAt;
      });
    onFilesChange(next);
  };

  const handleMoveToTrash = async (meta: SavedFileMeta) => {
    if (playingId === meta.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
    }
    const updated: SavedFileMeta = {
      ...meta,
      pinned: false,
      deletedAt: Date.now(),
      updatedAt: Date.now(),
    };
    await updateFileMeta(updated);
    onFilesChange(files.map((f) => (f.id === meta.id ? updated : f)));
    if (editingFile?.id === meta.id) setEditingFile(null);
    onToast(`"${meta.title}" movido a la papelera`, 'info');
  };

  const handleRestore = async (meta: SavedFileMeta) => {
    const updated: SavedFileMeta = {
      ...meta,
      deletedAt: null,
      updatedAt: Date.now(),
    };
    await updateFileMeta(updated);
    onFilesChange(files.map((f) => (f.id === meta.id ? updated : f)));
    onToast(`"${meta.title}" restaurado`, 'success');
  };

  const handleDeletePermanent = async (meta: SavedFileMeta) => {
    if (playingId === meta.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingId(null);
    }
    await deleteFileRecord(meta.id);
    onFilesChange(files.filter((f) => f.id !== meta.id));
    if (editingFile?.id === meta.id) setEditingFile(null);
    onToast(`"${meta.title}" eliminado definitivamente`, 'info');
  };

  const handleEmptyTrash = async () => {
    const trashed = files.filter((f) => Boolean(f.deletedAt));
    for (const item of trashed) {
      await deleteFileRecord(item.id);
    }
    onFilesChange(files.filter((f) => !f.deletedAt));
    onToast('Papelera de archivos vaciada', 'info');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingFile) return;
    const cleanTitle = editingFile.title.trim() || editingFile.fileName;
    const updated: SavedFileMeta = {
      ...editingFile,
      title: cleanTitle,
      customerTrigger: editingFile.customerTrigger.trim(),
      updatedAt: Date.now(),
    };
    await updateFileMeta(updated);
    onFilesChange(files.map((f) => (f.id === updated.id ? updated : f)));
    setEditingFile(null);
    onToast('Archivo actualizado', 'success');
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        ingestFileList(e.dataTransfer.files);
      }}
      className="flex min-h-0 flex-1 flex-col"
    >
      {/* Trash Banner when viewing deleted files */}
      {isTrashView && (
        <div className="mb-3 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2">
          <span className="text-xs font-medium text-rose-900">
            Papelera de archivos y audios — Puedes restaurarlos o eliminarlos definitivamente.
          </span>
          {scopedFiles.length > 0 && (
            <button
              type="button"
              onClick={handleEmptyTrash}
              className="rounded-lg bg-rose-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-rose-800"
            >
              Vaciar papelera
            </button>
          )}
        </div>
      )}

      {/* Compact Upload, Recorder & Type Filter Bar */}
      {!isTrashView && (
      <div
        className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed px-3.5 py-2.5 transition-colors ${
          isDragging
            ? 'border-blue-500 bg-blue-50'
            : 'border-slate-300 bg-white/85'
        }`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5">
            {(
              [
                {id: 'all', label: `Todos ${counts.all}`},
                {id: 'pdf', label: `PDF ${counts.pdf}`},
                {id: 'image', label: `Img ${counts.image}`},
                {id: 'audio', label: `Audios ${counts.audio}`},
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setKindFilter(opt.id)}
                className={`h-7 whitespace-nowrap rounded-md px-2.5 text-[11px] font-medium transition-colors tabular-nums ${
                  kindFilter === opt.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <span className="hidden text-[11px] text-slate-500 xl:inline">
            Arrastra PDF, imágenes o audios (.ogg/.opus/.mp3/.m4a)
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,image/*,audio/*,.ogg,.oga,.opus,.mp3,.m4a,.aac,.wav,.webm"
            multiple
            className="hidden"
            onChange={(e) => {
              ingestFileList(e.target.files);
              e.target.value = '';
            }}
          />

          {isRecording ? (
            <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1">
              <span className="h-2 w-2 rounded-full bg-rose-600" />
              <span className="font-mono text-xs font-semibold text-rose-800 tabular-nums">
                {formatDuration(recordSeconds)} · {recorderFormatLabel}
              </span>
              <button
                type="button"
                onClick={() => stopRecording(true)}
                className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => stopRecording(false)}
                className="inline-flex h-6 items-center gap-1 rounded-md bg-rose-700 px-2 text-[11px] font-medium text-white hover:bg-rose-800"
              >
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Guardar</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={startRecording}
              title="Grabar nota de voz en formato compatible con WhatsApp"
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <Mic className="h-3.5 w-3.5 text-emerald-700" />
              <span>Grabar audio</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition-colors hover:bg-slate-800"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Subir archivo</span>
          </button>
        </div>
      </div>
      )}

      {/* Empty State */}
      {filteredFiles.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            {kindFilter === 'audio' ? (
              <Volume2 className="h-5 w-5" />
            ) : (
              <FileText className="h-5 w-5" />
            )}
          </div>
          <h3 className="mt-3 text-sm font-semibold text-slate-900">
            {searchQuery
              ? 'No hay archivos que coincidan con tu búsqueda'
              : 'Tu bóveda está lista para PDF, imágenes y audios'}
          </h3>
          <p className="mt-1 max-w-md text-xs text-slate-500">
            Sube documentos con vista previa instantánea de la página 1, imágenes para copiar en un clic y audios en formato WhatsApp (OGG Opus / MP3 / M4A) o grábalos aquí mismo.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>Subir PDF / Imagen / Audio</span>
            </button>
            <button
              type="button"
              onClick={startRecording}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Mic className="h-3.5 w-3.5 text-emerald-700" />
              <span>Grabar nota de voz</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="clipnota-files-grid grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-2.5">
          {filteredFiles.map((file) => {
            const mediaUrl = mediaUrls[file.id];
            const isCopied = copiedId === file.id;
            const isPlaying = playingId === file.id;

            return (
              <article
                key={file.id}
                className="clipnota-file-card group flex aspect-square min-w-0 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-3 transition-shadow duration-150 hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.12)]"
              >
                {/* Header */}
                <div className="flex shrink-0 items-start justify-between gap-1.5">
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[13px] font-semibold text-slate-900">
                      {file.title}
                    </h3>
                    {file.customerTrigger && (
                      <p className="truncate text-[11px] text-slate-500">
                        Cliente: {file.customerTrigger}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => handleTogglePin(file)}
                      title={file.pinned ? 'Desfijar' : 'Fijar arriba'}
                      className={`rounded-md p-1 transition-colors ${
                        file.pinned
                          ? 'bg-slate-900/10 text-slate-900'
                          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-900'
                      }`}
                    >
                      <Pin className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingFile(file)}
                      title="Editar título e información"
                      className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* Inline Preview Area (No need to open file to see/hear it) */}
                {file.kind === 'audio' ? (
                  <div className="mt-2 flex min-h-0 flex-1 flex-col justify-between rounded-lg border border-emerald-200/70 bg-emerald-50/55 p-2.5">
                    <div className="flex items-center justify-between gap-2 text-[10.5px]">
                      <span className="font-mono font-semibold text-emerald-800">
                        {file.formatLabel || 'OGG Opus'}
                      </span>
                      <span className="text-slate-600">
                        {file.whatsappNative
                          ? 'Nativo WhatsApp'
                          : 'Compatible audio'}
                      </span>
                    </div>

                    {/* Inline Player Controls */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => togglePlayAudio(file)}
                        aria-label={isPlaying ? 'Pausar audio' : 'Escuchar audio'}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-700 text-white transition-transform hover:bg-emerald-800 active:scale-95"
                      >
                        {isPlaying ? (
                          <Pause className="h-4 w-4 fill-current" />
                        ) : (
                          <Play className="ml-0.5 h-4 w-4 fill-current" />
                        )}
                      </button>

                      {/* Clickable Waveform Bar */}
                      <div
                        role="slider"
                        aria-label="Progreso de audio"
                        aria-valuenow={isPlaying ? Math.round(playProgress) : 0}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        tabIndex={0}
                        onClick={(e) => {
                          const rect = e.currentTarget.getBoundingClientRect();
                          const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
                          seekAudio(file, ratio);
                        }}
                        className="flex h-9 flex-1 cursor-pointer items-center gap-[3px]"
                      >
                        {WAVE_BARS.map((heightPct, idx) => {
                          const threshold = ((idx + 1) / WAVE_BARS.length) * 100;
                          const active = isPlaying && playProgress >= threshold;
                          return (
                            <span
                              key={idx}
                              style={{height: `${heightPct}%`}}
                              className={`flex-1 rounded-full transition-colors ${
                                active ? 'bg-emerald-700' : 'bg-emerald-300/85'
                              }`}
                            />
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex items-center justify-between font-mono text-[10px] text-slate-600 tabular-nums">
                      <span>
                        {isPlaying
                          ? formatDuration(playCurrentSec)
                          : formatDuration(file.durationSec)}
                      </span>
                      <span className="truncate pl-2">{file.fileName}</span>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenPreview(file)}
                    className="relative mt-2 flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-lg border border-slate-200/80 bg-slate-50 transition-colors hover:border-slate-300"
                  >
                    {file.kind === 'image' && mediaUrl ? (
                      <img
                        src={mediaUrl}
                        alt={file.title}
                        className="h-full w-full object-cover"
                      />
                    ) : file.kind === 'pdf' && file.thumbnailDataUrl ? (
                      <img
                        src={file.thumbnailDataUrl}
                        alt={`Vista previa de ${file.title}`}
                        className="h-full w-full bg-white object-cover object-top"
                      />
                    ) : file.kind === 'pdf' ? (
                      <div className="flex flex-col items-center gap-1.5 text-slate-600">
                        <FileText className="h-8 w-8 text-rose-600" />
                        <span className="max-w-[140px] truncate text-[11px] font-medium text-slate-700">
                          {file.fileName}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500">
                          Generando vista previa...
                        </span>
                      </div>
                    ) : (
                      <ImageIcon className="h-7 w-7 text-slate-400" />
                    )}

                    <span className="pointer-events-none absolute right-1.5 bottom-1.5 flex h-6 w-6 items-center justify-center rounded-md bg-white/90 text-slate-700 opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
                      <Eye className="h-3.5 w-3.5" />
                    </span>
                  </button>
                )}

                {/* Action Strip */}
                <div className="mt-2 flex shrink-0 items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
                  {isTrashView ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleRestore(file)}
                        className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md bg-emerald-700 px-2 text-[11px] font-medium text-white hover:bg-emerald-800"
                      >
                        <RotateCcw className="h-3 w-3" />
                        <span>Restaurar</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePermanent(file)}
                        title="Eliminar definitivamente"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rose-200 text-rose-700 hover:bg-rose-50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  ) : (
                    <>
                      {file.kind === 'image' ? (
                        <button
                          type="button"
                          onClick={() => handleCopyImage(file)}
                          className={`inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors ${
                            isCopied
                              ? 'bg-emerald-600 text-white'
                              : 'bg-blue-600 text-white hover:bg-blue-700'
                          }`}
                        >
                          {isCopied ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Copiada</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copiar</span>
                            </>
                          )}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleShare(file)}
                          className={`inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md px-2 text-[11px] font-medium text-white transition-colors ${
                            file.kind === 'audio'
                              ? 'bg-emerald-700 hover:bg-emerald-800'
                              : 'bg-blue-600 hover:bg-blue-700'
                          }`}
                        >
                          <Share2 className="h-3 w-3" />
                          <span>{file.kind === 'audio' ? 'Enviar audio' : 'Enviar'}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleDownload(file)}
                        title="Descargar en su formato original"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleMoveToTrash(file)}
                        title="Mover a la papelera"
                        className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                </div>

                {/* Quiet Metadata */}
                <div className="mt-1 flex shrink-0 items-center justify-between font-mono text-[10px] text-slate-500 tabular-nums">
                  <span>
                    {file.formatLabel ?? file.kind.toUpperCase()} ·{' '}
                    {formatBytes(file.sizeBytes)}
                  </span>
                  <span>{file.usageCount} usos</span>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Edit Metadata Modal */}
      {editingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]">
          <form
            onSubmit={handleSaveEdit}
            className="animate-panel-in w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Editar archivo guardado
              </h3>
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Título identificador
                </label>
                <input
                  type="text"
                  value={editingFile.title}
                  onChange={(e) =>
                    setEditingFile({...editingFile, title: e.target.value})
                  }
                  placeholder="Ej: Catálogo 2026 o Audio explicación envío"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                  autoFocus
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Título 2 interno (¿qué pide el cliente?)
                </label>
                <input
                  type="text"
                  value={editingFile.customerTrigger}
                  onChange={(e) =>
                    setEditingFile({
                      ...editingFile,
                      customerTrigger: e.target.value,
                    })
                  }
                  placeholder="Ej: mandame fotos, catalogo pdf, explicame en audio"
                  className="h-9 w-full rounded-lg border border-slate-200 px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Carpeta
                </label>
                <select
                  value={editingFile.folderId ?? ''}
                  onChange={(e) =>
                    setEditingFile({
                      ...editingFile,
                      folderId: e.target.value || null,
                    })
                  }
                  className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                >
                  <option value="">Sin carpeta</option>
                  {folders.map((folder) => (
                    <option key={folder.id} value={folder.id}>
                      {folder.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingFile(null)}
                className="h-8 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="h-8 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800"
              >
                Guardar cambios
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Full Preview Modal (Images & PDFs) */}
      {previewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]">
          <div className="animate-panel-in flex h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-2.5">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-semibold text-slate-900">
                  {previewTarget.meta.title}
                </h3>
                <p className="truncate font-mono text-[11px] text-slate-500 tabular-nums">
                  {previewTarget.meta.fileName} ·{' '}
                  {formatBytes(previewTarget.meta.sizeBytes)}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {previewTarget.meta.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() => handleCopyImage(previewTarget.meta)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white hover:bg-blue-700"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar imagen</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleDownload(previewTarget.meta)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Descargar</span>
                </button>
                <button
                  type="button"
                  onClick={closePreview}
                  aria-label="Cerrar vista previa"
                  className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 items-center justify-center bg-slate-100 p-3">
              {previewTarget.meta.kind === 'image' ? (
                <img
                  src={previewTarget.url}
                  alt={previewTarget.meta.title}
                  className="max-h-full max-w-full rounded-lg object-contain shadow-sm"
                />
              ) : (
                <iframe
                  title={previewTarget.meta.title}
                  src={previewTarget.url}
                  className="h-full w-full rounded-lg border border-slate-200 bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
