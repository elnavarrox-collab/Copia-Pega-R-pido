import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  BookOpen,
  Check,
  Clock,
  ClipboardCheck,
  Download,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Layers,
  Library,
  Maximize2,
  Menu,
  Minus,
  Minimize2,
  Pencil,
  Pin,
  Plus,
  Search,
  Tag as TagIcon,
  Trash2,
  Upload,
  UserRound,
  UserRoundCheck,
  X,
} from 'lucide-react';
import {
  AppDataSnapshot,
  AppModule,
  FixedNote,
  Folder,
  NoteBubble,
  SavedFileMeta,
  SidebarFilter,
  Tag,
  TempClipItem,
} from './types';
import {
  detectClipKind,
  instantCopyText,
  resolveClientName,
  scoreNoteSearch,
  toPlainChatText,
  uid,
} from './lib/textUtils';
import {loadSnapshot, saveSnapshot} from './lib/storage';
import {exportSavedFilesBundle, listSavedFiles, replaceSavedFilesBundle} from './lib/fileStore';
import {SquareNoteCard} from './components/SquareNoteCard';
import {NoteEditorDrawer} from './components/NoteEditorDrawer';
import {TempHistoryDock} from './components/TempHistoryDock';
import {FilesVault} from './components/FilesVault';
import {TemplateLibrary} from './components/TemplateLibrary';
import {GlobalSearchResults} from './components/GlobalSearchResults';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warn';
}

export default function App() {
  const [snapshot, setSnapshot] = useState<AppDataSnapshot>(() => loadSnapshot());
  const [savedFiles, setSavedFiles] = useState<SavedFileMeta[]>([]);
  const [activeModule, setActiveModule] = useState<AppModule>('notes');
  const [sidebarFilter, setSidebarFilter] = useState<SidebarFilter>({type: 'all'});
  const [searchQuery, setSearchQuery] = useState('');

  // Active client name persists across all bubbles until "Siguiente cliente" is clicked
  const [activeClientName, setActiveClientName] = useState('');
  const [copiedBubbleIds, setCopiedBubbleIds] = useState<Record<string, boolean>>({});
  const [activeVariantMap, setActiveVariantMap] = useState<Record<string, number>>({});

  // Panels & UI drawers (never mutate grid geometry)
  const [editingNote, setEditingNote] = useState<FixedNote | null>(null);
  const [showTemplates, setShowTemplates] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [nativeClipboardCapture, setNativeClipboardCapture] = useState(() => {
    try { return localStorage.getItem('clipnota_native_clipboard_capture') === 'true'; } catch { return false; }
  });
  const [showHistoryDock, setShowHistoryDock] = useState(true);
  const [isCompactWindow, setIsCompactWindow] = useState(() => {
    if (typeof window === 'undefined') return true;
    let savedCompact: string | null = null;
    try { savedCompact = localStorage.getItem('clipnota_compact_mode'); } catch { /* use default */ }
    if (savedCompact !== null) return savedCompact === 'true';
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as {standalone?: boolean}).standalone === true;
    return !isStandalone;
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [showNewFolder, setShowNewFolder] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [showNewTag, setShowNewTag] = useState(false);
  const [renamingFolderId, setRenamingFolderId] = useState<string | null>(null);
  const [renameFolderDraft, setRenameFolderDraft] = useState('');
  const [renamingTagId, setRenamingTagId] = useState<string | null>(null);
  const [renameTagDraft, setRenameTagDraft] = useState('');

  // Drag & Drop state
  const [draggedNoteId, setDraggedNoteId] = useState<string | null>(null);
  const [dragTargetId, setDragTargetId] = useState<string | null>(null);

  // Toast feedback
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const pendingNativePasteRef = useRef(new Map<number, (result: {copied: boolean; pasted: boolean}) => void>());
  const nativePasteRequestIdRef = useRef(0);

  // Key element refs for shortcuts
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const clientInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warn' = 'info') => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({id: Date.now(), message, tone});
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 2200);
    },
    [],
  );

  // Persist snapshot locally on every change; report quota/security failures.
  useEffect(() => {
    const saved = saveSnapshot(snapshot);
    if (!saved) showToast('No se pudieron guardar los cambios. Exporta un respaldo y libera espacio.', 'warn');
  }, [snapshot, showToast]);

  useEffect(() => {
    try { localStorage.setItem('clipnota_compact_mode', String(isCompactWindow)); } catch { /* optional preference */ }
  }, [isCompactWindow]);

  // Load IndexedDB PDFs and images metadata on mount
  useEffect(() => {
    listSavedFiles().then(setSavedFiles);
  }, []);

  // Capture paste events while this app is focused. Browser security does not permit global Windows clipboard monitoring.
  useEffect(() => {
    const onGlobalPaste = (e: PasteEventLike) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if (isInput) return;
      const text = e.clipboardData?.getData('text/plain')?.trim();
      if (text) {
        addTempClip(text);
        showToast('Guardado en Historial temporal', 'info');
      }
    };
    window.addEventListener('paste', onGlobalPaste as EventListener);
    return () => window.removeEventListener('paste', onGlobalPaste as EventListener);
  }, []);

  const addTempClip = useCallback(
    (rawContent: string) => {
      const content = rawContent.trim();
      if (!content) return;
      setSnapshot((prev) => {
        const deduped = prev.tempHistory.filter((i) => i.content !== content);
        const created: TempClipItem = {
          id: uid('hist'),
          content,
          kind: detectClipKind(content),
          pinned: false,
          createdAt: Date.now(),
        };
        const nextList = [created, ...deduped];
        // Enforce auto-rotation limit keeping pinned items safe
        const limit = prev.settings.historyLimit;
        if (nextList.length > limit) {
          const pinned = nextList.filter((i) => i.pinned);
          const unpinned = nextList.filter((i) => !i.pinned);
          const allowedUnpinned = Math.max(0, limit - pinned.length);
          return {
            ...prev,
            tempHistory: [...pinned, ...unpinned.slice(0, allowedUnpinned)],
          };
        }
        return {...prev, tempHistory: nextList};
      });
    },
    [],
  );

  // Native Windows clipboard listener (available only inside the desktop host).
  useEffect(() => {
    type NativeWebView = {
      addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
      removeEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
    };
    const webview = (window as Window & {chrome?: {webview?: NativeWebView}}).chrome?.webview;
    if (!webview) return;
    const onNativeMessage = (event: MessageEvent) => {
      const data = event.data as {type?: string; text?: string; pasted?: boolean; copied?: boolean; requestId?: number};
      if (data.type === 'clipboardText' && typeof data.text === 'string') {
        addTempClip(data.text);
        showToast('Copia de Windows agregada al historial', 'info');
      } else if (data.type === 'pasteResult' && typeof data.requestId === 'number') {
        const resolve = pendingNativePasteRef.current.get(data.requestId);
        if (resolve) {
          pendingNativePasteRef.current.delete(data.requestId);
          resolve({copied: data.copied === true, pasted: data.pasted === true});
        }
      }
    };
    webview.addEventListener('message', onNativeMessage);
    return () => webview.removeEventListener('message', onNativeMessage);
  }, [addTempClip, showToast]);

  useEffect(() => {
    try { localStorage.setItem('clipnota_native_clipboard_capture', String(nativeClipboardCapture)); } catch { /* optional preference */ }
    const webview = (window as Window & {chrome?: {webview?: {postMessage: (message: unknown) => void}}}).chrome?.webview;
    webview?.postMessage({type: 'clipboardCapture', enabled: nativeClipboardCapture});
  }, [nativeClipboardCapture]);

  // En el escritorio, el host nativo devuelve el resultado real del pegado.
  // En navegador, solo podemos copiar al portapapeles; el navegador no permite
  // escribir automáticamente en otra aplicación de Windows.
  const pasteTextToTarget = useCallback(async (text: string): Promise<{copied: boolean; pasted: boolean}> => {
    const webview = (window as Window & {chrome?: {webview?: {postMessage: (message: unknown) => void}}}).chrome?.webview;
    if (!webview) {
      return {copied: await instantCopyText(text), pasted: false};
    }

    return new Promise((resolve) => {
      const requestId = ++nativePasteRequestIdRef.current;
      const timeout = window.setTimeout(() => {
        if (pendingNativePasteRef.current.delete(requestId)) resolve({copied: false, pasted: false});
      }, 6000);
      pendingNativePasteRef.current.set(requestId, (result) => {
        window.clearTimeout(timeout);
        resolve(result);
      });
      try {
        webview.postMessage({type: 'pasteText', text, requestId});
      } catch {
        pendingNativePasteRef.current.delete(requestId);
        window.clearTimeout(timeout);
        resolve({copied: false, pasted: false});
      }
    });
  }, []);

  // Instant copy for a fixed note bubble
  const handleCopyBubble = useCallback(
    async (note: FixedNote, variantId: string, bubble: NoteBubble) => {
      const plain = toPlainChatText(bubble.text);
      const {resolved, missingName} = resolveClientName(plain, activeClientName);
      const nativeWebView = (window as Window & {chrome?: {webview?: {postMessage: (message: unknown) => void}}}).chrome?.webview;
      const pasteResult = await pasteTextToTarget(resolved);
      if (!pasteResult.copied) {
        showToast('No se pudo copiar el mensaje. Inténtalo nuevamente.', 'warn');
        return false;
      }

      setCopiedBubbleIds((prev) => ({...prev, [bubble.id]: true}));
      setSnapshot((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.id !== note.id) return n;
          return {
            ...n,
            usageCount: n.usageCount + 1,
            lastUsedAt: Date.now(),
            variants: n.variants.map((v) =>
              v.id === variantId ? {...v, usageCount: v.usageCount + 1} : v,
            ),
          };
        }),
      }));

      if (missingName) {
        showToast(
          'Copiado sin nombre — escríbelo en "Cliente activo"',
          'warn',
        );
      } else if (nativeWebView && !pasteResult.pasted) {
        showToast('Texto copiado, pero Windows no pudo pegarlo en la aplicación anterior. Vuelve al destino y pulsa Ctrl+V.', 'warn');
      } else {
        showToast(
          nativeWebView
            ? `${note.title} (${bubble.label || 'msg'}) pegado en la aplicación anterior`
            : `${note.title} (${bubble.label || 'msg'}) copiado`,
          'success',
        );
      }
      return true;
    },
    [activeClientName, pasteTextToTarget, showToast],
  );

  const minimizeNativeWindow = useCallback(() => {
    const webview = (window as Window & {chrome?: {webview?: {postMessage: (message: unknown) => void}}}).chrome?.webview;
    if (webview) {
      webview.postMessage({type: 'minimizeWindow'});
    } else {
      showToast('Minimizar la ventana está disponible en la aplicación de Windows.', 'info');
    }
  }, [showToast]);

  // Global keyboard shortcuts: Ctrl+Alt+1..5, Ctrl+K, Alt+N, Alt+V, Escape
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditingNote(null);
        setMobileSidebarOpen(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
        return;
      }

      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        clientInputRef.current?.focus();
        clientInputRef.current?.select();
        return;
      }

      if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        setShowHistoryDock((v) => !v);
        return;
      }

      if (e.ctrlKey && e.altKey && ['1', '2', '3', '4', '5'].includes(e.key)) {
        const slot = Number(e.key) as 1 | 2 | 3 | 4 | 5;
        const target = snapshot.notes.find(
          (n) => n.deletedAt === null && n.shortcutSlot === slot,
        );
        if (!target) return;
        e.preventDefault();
        const vIdx = activeVariantMap[target.id] ?? 0;
        const variant = target.variants[vIdx] ?? target.variants[0];
        if (!variant || variant.bubbles.length === 0) return;
        // Pick first uncopied bubble in sequence, or wrap back to M1
        const nextBubble =
          variant.bubbles.find((b) => !copiedBubbleIds[b.id]) ??
          variant.bubbles[0];
        handleCopyBubble(target, variant.id, nextBubble);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeVariantMap, copiedBubbleIds, handleCopyBubble, snapshot.notes]);

  const handleCopyNext = useCallback((note: FixedNote) => {
    const index = activeVariantMap[note.id] ?? 0;
    const variant = note.variants[index] ?? note.variants[0];
    if (!variant?.bubbles.length) return;
    const pending = variant.bubbles.find((bubble) => !copiedBubbleIds[bubble.id]);
    if (!pending) {
      const ids = new Set(note.variants.flatMap((item) => item.bubbles.map((bubble) => bubble.id)));
      setCopiedBubbleIds((previous) => Object.fromEntries(Object.entries(previous).filter(([id]) => !ids.has(id))));
      void handleCopyBubble(note, variant.id, variant.bubbles[0]);
      return;
    }
    void handleCopyBubble(note, variant.id, pending);
  }, [activeVariantMap, copiedBubbleIds, handleCopyBubble]);

  const handleDuplicateNote = (note: FixedNote) => {
    const now = Date.now();
    const duplicate: FixedNote = {
      ...note,
      id: uid('note'),
      title: `${note.title} (copia)`,
      pinned: false,
      shortcutSlot: null,
      order: snapshot.notes.length,
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      variants: note.variants.map((variant) => ({
        ...variant,
        id: uid('var'),
        usageCount: 0,
        bubbles: variant.bubbles.map((bubble) => ({...bubble, id: uid('bub')})),
      })),
    };
    setSnapshot((prev) => ({...prev, notes: [duplicate, ...prev.notes]}));
    setEditingNote(duplicate);
    showToast('Copia creada. Puedes editarla sin modificar la original.', 'success');
  };

  const handleCreateFromTemplate = (note: FixedNote) => {
    const folderId = sidebarFilter.type === 'folder' ? sidebarFilter.folderId : null;
    const created = {...note, folderId, order: snapshot.notes.length};
    setSnapshot((prev) => ({...prev, notes: [created, ...prev.notes]}));
    setShowTemplates(false);
    setEditingNote(created);
    showToast('Plantilla agregada como nueva nota', 'success');
  };

  const handleNextClient = () => {
    setActiveClientName('');
    setCopiedBubbleIds({});
    clientInputRef.current?.focus();
    showToast('Listo para el siguiente cliente — secuencia reiniciada', 'info');
  };

  const handlePickRandomVariant = (noteId: string) => {
    const note = snapshot.notes.find((n) => n.id === noteId);
    if (!note || note.variants.length <= 1) return;
    const currentIdx = activeVariantMap[noteId] ?? 0;
    // Prefer less-used variants to avoid sounding repetitive
    const minUsage = Math.min(...note.variants.map((v) => v.usageCount));
    const candidates = note.variants
      .map((v, idx) => ({idx, usage: v.usageCount}))
      .filter((c) => c.idx !== currentIdx);
    const lowUsage = candidates.filter((c) => c.usage <= minUsage + 1);
    const pool = lowUsage.length > 0 ? lowUsage : candidates;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    setActiveVariantMap((prev) => ({...prev, [noteId]: chosen.idx}));
    showToast(`Variante ${chosen.idx + 1} seleccionada`, 'info');
  };

  const handleResetSequence = (noteId: string) => {
    const note = snapshot.notes.find((n) => n.id === noteId);
    if (!note) return;
    setCopiedBubbleIds((prev) => {
      const next = {...prev};
      note.variants.forEach((v) =>
        v.bubbles.forEach((b) => {
          delete next[b.id];
        }),
      );
      return next;
    });
    showToast(`Secuencia reiniciada en "${note.title}"`, 'info');
  };

  const handleCreateNote = (prefillText?: string) => {
    const now = Date.now();
    const activeFolderId =
      sidebarFilter.type === 'folder' ? sidebarFilter.folderId : null;
    const created: FixedNote = {
      id: uid('note'),
      title: prefillText ? prefillText.slice(0, 26) : 'Nueva nota',
      customerTrigger: '',
      folderId: activeFolderId,
      tagIds: [],
      colorKey: 'sky',
      opacity: 0.72,
      pinned: sidebarFilter.type === 'pinned',
      order: snapshot.notes.length,
      shortcutSlot: null,
      usageCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      variants: [
        {
          id: uid('var'),
          label: 'Opción 1',
          usageCount: 0,
          bubbles: [
            {
              id: uid('bub'),
              label: 'M1',
              text: prefillText ?? '¡Hola {nombre}! ',
            },
          ],
        },
      ],
    };
    setSnapshot((prev) => ({...prev, notes: [created, ...prev.notes]}));
    setActiveModule('notes');
    setEditingNote(created);
  };

  const handleSaveNote = (updated: FixedNote) => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.map((n) => {
        if (n.id === updated.id) {
          const changed = n.title !== updated.title || n.customerTrigger !== updated.customerTrigger || JSON.stringify(n.variants) !== JSON.stringify(updated.variants);
          const revisionHistory = changed ? [...(n.revisionHistory ?? []), {savedAt: Date.now(), title: n.title, customerTrigger: n.customerTrigger, variants: structuredClone(n.variants)}].slice(-20) : (n.revisionHistory ?? []);
          return {...updated, lastUsedAt: n.lastUsedAt, revisionHistory};
        }
        // Prevent duplicate Ctrl+Alt+1..5 slots
        if (updated.shortcutSlot && n.shortcutSlot === updated.shortcutSlot) {
          return {...n, shortcutSlot: null};
        }
        return n;
      }),
    }));
    setEditingNote(null);
    showToast('Nota guardada', 'success');
  };

  const handleMoveToTrash = (noteId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.map((n) =>
        n.id === noteId
          ? {...n, deletedAt: Date.now(), pinned: false, shortcutSlot: null}
          : n,
      ),
    }));
    setEditingNote(null);
    showToast('Movida a la papelera', 'info');
  };

  const handleRestoreNote = (noteId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.map((n) =>
        n.id === noteId ? {...n, deletedAt: null} : n,
      ),
    }));
    showToast('Nota restaurada', 'success');
  };

  const handleDeletePermanent = (noteId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.id !== noteId),
    }));
    showToast('Nota eliminada definitivamente', 'info');
  };

  const handleEmptyTrash = () => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.filter((n) => n.deletedAt === null),
    }));
    showToast('Papelera vaciada', 'info');
  };

  const handleTogglePin = (noteId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      notes: prev.notes.map((n) =>
        n.id === noteId ? {...n, pinned: !n.pinned} : n,
      ),
    }));
  };

  const handleDropNote = (targetId: string) => {
    if (!draggedNoteId || draggedNoteId === targetId) {
      setDraggedNoteId(null);
      setDragTargetId(null);
      return;
    }
    setSnapshot((prev) => {
      const sorted = [...prev.notes].sort((a, b) => a.order - b.order);
      const fromIdx = sorted.findIndex((n) => n.id === draggedNoteId);
      const toIdx = sorted.findIndex((n) => n.id === targetId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const targetPinned = sorted[toIdx].pinned;
      const [moved] = sorted.splice(fromIdx, 1);
      const updatedMoved = {...moved, pinned: targetPinned};
      sorted.splice(toIdx, 0, updatedMoved);
      return {
        ...prev,
        notes: sorted.map((n, idx) => ({...n, order: idx})),
      };
    });
    setDraggedNoteId(null);
    setDragTargetId(null);
  };

  // Folder & Tag management
  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newFolderName.trim();
    if (!clean) return;
    const created: Folder = {id: uid('fld'), name: clean};
    setSnapshot((prev) => ({...prev, folders: [...prev.folders, created]}));
    setNewFolderName('');
    setShowNewFolder(false);
    setSidebarFilter({type: 'folder', folderId: created.id});
  };

  const handleRenameFolder = (folderId: string) => {
    const clean = renameFolderDraft.trim();
    if (clean) {
      setSnapshot((prev) => ({
        ...prev,
        folders: prev.folders.map((f) =>
          f.id === folderId ? {...f, name: clean} : f,
        ),
      }));
    }
    setRenamingFolderId(null);
    setRenameFolderDraft('');
  };

  const handleDeleteFolder = (folderId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      folders: prev.folders.filter((f) => f.id !== folderId),
      notes: prev.notes.map((n) =>
        n.folderId === folderId ? {...n, folderId: null} : n,
      ),
    }));
    if (sidebarFilter.type === 'folder' && sidebarFilter.folderId === folderId) {
      setSidebarFilter({type: 'all'});
    }
  };

  const createTagDirect = (name: string): Tag => {
    const existing = snapshot.tags.find(
      (t) => t.name.toLowerCase() === name.toLowerCase(),
    );
    if (existing) return existing;
    const created: Tag = {id: uid('tag'), name};
    setSnapshot((prev) => ({...prev, tags: [...prev.tags, created]}));
    return created;
  };

  const handleCreateTagForm = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newTagName.trim();
    if (!clean) return;
    createTagDirect(clean);
    setNewTagName('');
    setShowNewTag(false);
  };

  const handleRenameTag = (tagId: string) => {
    const clean = renameTagDraft.trim();
    if (clean) {
      setSnapshot((prev) => ({
        ...prev,
        tags: prev.tags.map((t) =>
          t.id === tagId ? {...t, name: clean} : t,
        ),
      }));
    }
    setRenamingTagId(null);
    setRenameTagDraft('');
  };

  const handleDeleteTag = (tagId: string) => {
    setSnapshot((prev) => ({
      ...prev,
      tags: prev.tags.filter((t) => t.id !== tagId),
      notes: prev.notes.map((n) => ({
        ...n,
        tagIds: n.tagIds.filter((id) => id !== tagId),
      })),
    }));
    if (sidebarFilter.type === 'tag' && sidebarFilter.tagId === tagId) {
      setSidebarFilter({type: 'all'});
    }
  };

  const handleImportJson = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 300 * 1024 * 1024) {
        showToast('El respaldo supera el límite de 300 MB para importación segura.', 'warn');
        return;
      }
      const parsed = JSON.parse(await file.text()) as {
        format?: string;
        formatVersion?: number;
        snapshot?: AppDataSnapshot;
        files?: unknown;
        notes?: AppDataSnapshot['notes'];
        folders?: AppDataSnapshot['folders'];
        tags?: AppDataSnapshot['tags'];
        tempHistory?: AppDataSnapshot['tempHistory'];
        settings?: AppDataSnapshot['settings'];
      };
      const incoming = parsed.format === 'clipnota-full-backup' ? parsed.snapshot : parsed;
      if (!incoming || !Array.isArray(incoming.notes) || !Array.isArray(incoming.folders) ||
          !Array.isArray(incoming.tags) || !Array.isArray(incoming.tempHistory) || !incoming.settings) {
        showToast('El archivo no es un respaldo válido de ClipNota', 'warn');
        return;
      }
      if (parsed.format === 'clipnota-full-backup') {
        if (parsed.formatVersion !== 1 || !Array.isArray(parsed.files)) {
          showToast('La versión o los archivos del respaldo no son compatibles.', 'warn');
          return;
        }
        const restoredFiles = await replaceSavedFilesBundle(parsed.files);
        setSavedFiles(restoredFiles);
      }
      setSnapshot(incoming as AppDataSnapshot);
      showToast(parsed.format === 'clipnota-full-backup'
        ? 'Respaldo completo importado: notas y archivos restaurados.'
        : 'Respaldo de notas importado. Los archivos adjuntos no estaban incluidos.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'No se pudo leer el respaldo JSON', 'warn');
    }
  };

  // Filtered and smart-sorted notes
  const visibleNotes = useMemo(() => {
    const isTrash = sidebarFilter.type === 'trash';
    const base = snapshot.notes.filter((note) => {
      if (isTrash) return note.deletedAt !== null;
      if (note.deletedAt !== null) return false;
      if (sidebarFilter.type === 'pinned') return note.pinned;
      if (sidebarFilter.type === 'recent') return Boolean(note.lastUsedAt);
      if (sidebarFilter.type === 'folder')
        return note.folderId === sidebarFilter.folderId;
      if (sidebarFilter.type === 'tag')
        return note.tagIds.includes(sidebarFilter.tagId);
      return true;
    });

    const scored = base
      .map((note) => ({
        note,
        match: scoreNoteSearch(
          note,
          searchQuery,
          snapshot.folders,
          snapshot.tags,
        ),
      }))
      .filter((entry) => entry.match.score > 0);

    scored.sort((a, b) => {
      if (sidebarFilter.type === 'recent') return (b.note.lastUsedAt ?? 0) - (a.note.lastUsedAt ?? 0);
      if (searchQuery.trim()) {
        if (b.match.score !== a.match.score) return b.match.score - a.match.score;
      }
      if (!isTrash && a.note.pinned !== b.note.pinned) {
        return a.note.pinned ? -1 : 1;
      }
      return a.note.order - b.note.order;
    });

    return scored;
  }, [searchQuery, sidebarFilter, snapshot.folders, snapshot.notes, snapshot.tags]);

  const counts = useMemo(() => {
    const active = snapshot.notes.filter((n) => n.deletedAt === null);
    return {
      all: active.length,
      pinned: active.filter((n) => n.pinned).length,
      recent: active.filter((n) => Boolean(n.lastUsedAt)).length,
      trash: snapshot.notes.filter((n) => n.deletedAt !== null).length,
    };
  }, [snapshot.notes]);

  const usedShortcuts = useMemo(() => {
    const map: Record<number, string> = {};
    snapshot.notes.forEach((n) => {
      if (n.deletedAt === null && n.shortcutSlot) {
        map[n.shortcutSlot] = n.id;
      }
    });
    return map;
  }, [snapshot.notes]);

  const isTrashView = sidebarFilter.type === 'trash' && activeModule === 'notes';

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-2.5">
      <div className="slim-scroll space-y-4 overflow-y-auto pr-0.5">
        {/* Main Views */}
        <div className="space-y-0.5">
          <button
            type="button"
            onClick={() => {
              setSidebarFilter({type: 'all'});
              setMobileSidebarOpen(false);
            }}
            className={`flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition-colors ${
              sidebarFilter.type === 'all'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Layers className="h-3.5 w-3.5" />
              <span>Todas</span>
            </span>
            <span className="font-mono text-[10.5px] opacity-75 tabular-nums">
              {activeModule === 'notes'
                ? counts.all
                : savedFiles.filter((f) => !f.deletedAt).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSidebarFilter({type: 'pinned'});
              setMobileSidebarOpen(false);
            }}
            className={`flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition-colors ${
              sidebarFilter.type === 'pinned'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Pin className="h-3.5 w-3.5" />
              <span>Fijadas</span>
            </span>
            <span className="font-mono text-[10.5px] opacity-75 tabular-nums">
              {activeModule === 'notes'
                ? counts.pinned
                : savedFiles.filter((f) => f.pinned && !f.deletedAt).length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSidebarFilter({type: 'recent'});
              setActiveModule('notes');
              setMobileSidebarOpen(false);
            }}
            className={`flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition-colors ${
              sidebarFilter.type === 'recent'
                ? 'bg-slate-900 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Clock className="h-3.5 w-3.5" />
              <span>Recientes</span>
            </span>
            <span className="font-mono text-[10.5px] opacity-75 tabular-nums">{counts.recent}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSidebarFilter({type: 'trash'});
              setMobileSidebarOpen(false);
            }}
            className={`flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-xs font-medium transition-colors ${
              sidebarFilter.type === 'trash'
                ? 'bg-rose-700 text-white'
                : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <Trash2 className="h-3.5 w-3.5" />
              <span>Papelera</span>
            </span>
            <span className="font-mono text-[10.5px] opacity-75 tabular-nums">
              {activeModule === 'notes'
                ? counts.trash
                : savedFiles.filter((f) => Boolean(f.deletedAt)).length}
            </span>
          </button>
        </div>

        {/* Folders */}
        <div>
          <div className="mb-1 flex items-center justify-between px-2">
            <span className="text-[11px] font-semibold text-slate-500">
              Carpetas
            </span>
            <button
              type="button"
              onClick={() => setShowNewFolder((v) => !v)}
              title="Crear carpeta"
              className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            >
              <FolderPlus className="h-3.5 w-3.5" />
            </button>
          </div>

          {showNewFolder && (
            <form onSubmit={handleCreateFolder} className="mb-1.5 flex gap-1 px-1">
              <input
                type="text"
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="Nombre..."
                autoFocus
                className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] focus:border-blue-500 focus:outline-none"
              />
              <button
                type="submit"
                className="h-7 rounded-md bg-slate-900 px-2 text-[11px] text-white"
              >
                OK
              </button>
            </form>
          )}

          <div className="space-y-0.5">
            {snapshot.folders.map((folder) => {
              const selected =
                sidebarFilter.type === 'folder' &&
                sidebarFilter.folderId === folder.id;
              const isRenaming = renamingFolderId === folder.id;
              return (
                <div
                  key={folder.id}
                  className={`group flex h-7.5 items-center justify-between gap-1 rounded-lg px-2 text-xs transition-colors ${
                    selected
                      ? 'bg-blue-50 font-medium text-blue-800'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {isRenaming ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleRenameFolder(folder.id);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1"
                    >
                      <input
                        type="text"
                        value={renameFolderDraft}
                        onChange={(e) => setRenameFolderDraft(e.target.value)}
                        onBlur={() => handleRenameFolder(folder.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') setRenamingFolderId(null);
                        }}
                        autoFocus
                        className="h-6 min-w-0 flex-1 rounded border border-blue-400 bg-white px-1.5 text-[11px] text-slate-900 focus:outline-none"
                      />
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setSidebarFilter({type: 'folder', folderId: folder.id});
                          setMobileSidebarOpen(false);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      >
                        <FolderIcon className="h-3.5 w-3.5 shrink-0 opacity-70" />
                        <span className="truncate">{folder.name}</span>
                      </button>
                      <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingFolderId(folder.id);
                            setRenameFolderDraft(folder.name);
                          }}
                          title="Renombrar carpeta"
                          className="rounded p-0.5 text-slate-400 hover:text-slate-900"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteFolder(folder.id)}
                          title="Eliminar carpeta"
                          className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Tags */}
        {activeModule === 'notes' && (
          <div>
            <div className="mb-1 flex items-center justify-between px-2">
              <span className="text-[11px] font-semibold text-slate-500">
                Etiquetas
              </span>
              <button
                type="button"
                onClick={() => setShowNewTag((v) => !v)}
                title="Crear etiqueta"
                className="rounded p-0.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {showNewTag && (
              <form onSubmit={handleCreateTagForm} className="mb-1.5 flex gap-1 px-1">
                <input
                  type="text"
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  placeholder="Etiqueta..."
                  autoFocus
                  className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 text-[11px] focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="submit"
                  className="h-7 rounded-md bg-slate-900 px-2 text-[11px] text-white"
                >
                  OK
                </button>
              </form>
            )}

            <div className="space-y-0.5">
              {snapshot.tags.map((tag) => {
                const selected =
                  sidebarFilter.type === 'tag' && sidebarFilter.tagId === tag.id;
                const isRenaming = renamingTagId === tag.id;
                return (
                  <div
                    key={tag.id}
                    className={`group flex h-7 items-center justify-between gap-1 rounded-lg px-2 text-xs transition-colors ${
                      selected
                        ? 'bg-blue-50 font-medium text-blue-800'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {isRenaming ? (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleRenameTag(tag.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1"
                      >
                        <input
                          type="text"
                          value={renameTagDraft}
                          onChange={(e) => setRenameTagDraft(e.target.value)}
                          onBlur={() => handleRenameTag(tag.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setRenamingTagId(null);
                          }}
                          autoFocus
                          className="h-5.5 min-w-0 flex-1 rounded border border-blue-400 bg-white px-1.5 text-[11px] text-slate-900 focus:outline-none"
                        />
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setSidebarFilter({type: 'tag', tagId: tag.id});
                            setMobileSidebarOpen(false);
                          }}
                          className="flex min-w-0 flex-1 items-center gap-2 text-left"
                        >
                          <TagIcon className="h-3 w-3 shrink-0 opacity-65" />
                          <span className="truncate">{tag.name}</span>
                        </button>
                        <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingTagId(tag.id);
                              setRenameTagDraft(tag.name);
                            }}
                            title="Renombrar etiqueta"
                            className="rounded p-0.5 text-slate-400 hover:text-slate-900"
                          >
                            <Pencil className="h-2.5 w-2.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTag(tag.id)}
                            title="Eliminar etiqueta"
                            className="rounded p-0.5 text-slate-400 hover:text-rose-600"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Backup & Shortcuts Hint */}
      <div className="shrink-0 space-y-2 border-t border-slate-200 pt-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={async () => {
              try {
                const files = await exportSavedFilesBundle();
                const backup = {
                  format: 'clipnota-full-backup',
                  formatVersion: 1,
                  exportedAt: new Date().toISOString(),
                  snapshot,
                  files,
                };
                const blob = new Blob([JSON.stringify(backup)], {type: 'application/json'});
                const url = URL.createObjectURL(blob);
                const anchor = document.createElement('a');
                anchor.href = url;
                anchor.download = 'clipnota-respaldo-completo-' + new Date().toISOString().slice(0, 10) + '.json';
                document.body.appendChild(anchor);
                anchor.click();
                anchor.remove();
                window.setTimeout(() => URL.revokeObjectURL(url), 1000);
                showToast('Respaldo completo descargado: ' + files.length + ' archivo(s) incluido(s).', 'success');
              } catch (error) {
                showToast(error instanceof Error ? error.message : 'No se pudo crear el respaldo completo.', 'warn');
              }
            }}
            className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <Download className="h-3 w-3" />
            <span>Respaldo completo</span>
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => {
              handleImportJson(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex h-7 flex-1 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white text-[11px] font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <Upload className="h-3 w-3" />
            <span>Importar</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => setShowInstructions(true)}
          className="inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 text-[11px] font-semibold text-blue-800 hover:bg-blue-100"
        >
          <BookOpen className="h-3.5 w-3.5" />
          Instrucciones de uso
        </button>
      </div>
    </div>
  );

  return (
    <div
      className={
        isCompactWindow
          ? 'clipnota-viewport flex h-screen w-full items-center justify-center overflow-hidden bg-[#E8EDF4] p-2 sm:p-4 text-[#0F172A]'
           : 'clipnota-viewport flex h-screen w-full overflow-hidden bg-[#F5F7FA] text-[#0F172A]'
      }
    >
      <div
        className={
          isCompactWindow
            ? 'clipnota-shell relative flex h-[min(720px,calc(100vh-24px))] w-full max-w-[1000px] min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-300/80 bg-[#F5F7FA] shadow-[0_16px_44px_-16px_rgba(15,23,42,0.22)]'
             : 'clipnota-shell relative flex h-full w-full min-w-0 flex-col overflow-hidden bg-[#F5F7FA]'
        }
      >
      {/* Top Bar Contract: Compact 3-zone header */}
      <header className="clipnota-topbar flex h-10 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-3">
        <div className="clipnota-brand-menu flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="Abrir menú lateral"
            className="clipnota-menu-button rounded-lg p-1 text-slate-600 hover:bg-slate-100 md:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="whitespace-nowrap shrink-0 text-[14.5px] font-bold tracking-tight text-slate-900">
            ClipNota
          </span>
        </div>

        <nav className="clipnota-primary-nav flex items-center gap-3.5 text-[11.5px] font-medium">
          <button
            type="button"
            onClick={() => setActiveModule('notes')}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
              activeModule === 'notes'
                ? 'text-slate-950 underline decoration-blue-600 decoration-2 underline-offset-8'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Notas
          </button>
          <button
            type="button"
            onClick={() => setActiveModule('files')}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
              activeModule === 'files'
                ? 'text-slate-950 underline decoration-blue-600 decoration-2 underline-offset-8'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Archivos
          </button>
          <button
            type="button"
            onClick={() => setShowHistoryDock((v) => !v)}
            className={`whitespace-nowrap shrink-0 py-1 transition-colors ${
              showHistoryDock
                ? 'text-slate-950 underline decoration-blue-600 decoration-2 underline-offset-8'
                : 'text-slate-500 hover:text-slate-900'
            }`}
          >
            Historial
          </button>
        </nav>

        <div className="clipnota-topbar-actions flex items-center gap-1.5 shrink-0">
          <PWAInstallButton />
          <button
            type="button"
            onClick={() => {
              if (!nativeClipboardCapture) {
                const confirmed = window.confirm('ClipNota podrá registrar texto que copies desde otras aplicaciones de Windows y guardarlo en tu historial local. Evita copiar contraseñas, códigos privados o datos sensibles mientras esta función esté activa. ¿Quieres activarla?');
                if (!confirmed) return;
              }
              setNativeClipboardCapture((enabled) => !enabled);
            }}
            title={nativeClipboardCapture ? 'Desactivar captura automática del portapapeles de Windows' : 'Activar captura automática del portapapeles de Windows'}
            aria-label={nativeClipboardCapture ? 'Desactivar captura automática' : 'Activar captura automática'}
            aria-pressed={nativeClipboardCapture}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[10.5px] font-medium transition-colors ${nativeClipboardCapture ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            <ClipboardCheck className="h-3.5 w-3.5" />
            <span className="hidden xl:inline">Captura {nativeClipboardCapture ? 'ON' : 'OFF'}</span>
          </button>
          <button
            type="button"
            onClick={minimizeNativeWindow}
            title="Minimizar ClipNota"
            aria-label="Minimizar ClipNota"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsCompactWindow((v) => !v)}
            title={
              isCompactWindow
                ? 'Expandir a pantalla completa'
                : 'Volver a vista compacta'
            }
            aria-label={
              isCompactWindow
                ? 'Expandir a pantalla completa'
                : 'Volver a vista compacta'
            }
            className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 sm:inline-flex"
          >
            {isCompactWindow ? (
              <Maximize2 className="h-3.5 w-3.5" />
            ) : (
              <Minimize2 className="h-3.5 w-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => handleCreateNote()}
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-blue-600 px-2.5 text-[11.5px] font-medium text-white transition-colors hover:bg-blue-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Nueva</span>
          </button>
          <button type="button" onClick={() => setShowTemplates(true)} title="Abrir plantillas" aria-label="Abrir plantillas" className="inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50">
            <Library className="h-3.5 w-3.5" /><span className="hidden lg:inline">Plantillas</span>
          </button>
        </div>
      </header>

      {/* Compact Action Bar: Active Client Name (once per sequence) + Smart Search */}
      <div className="clipnota-actionbar flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 bg-white/90 px-3 py-1.5 sm:flex-nowrap">
        {/* Active Client Name Field */}
        <div className="clipnota-client-control flex items-center gap-1">
          <div className="relative flex items-center">
            <UserRound className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
            <input
              ref={clientInputRef}
              type="text"
              value={activeClientName}
              onChange={(e) => setActiveClientName(e.target.value)}
              placeholder="Cliente ({nombre})"
              aria-label="Nombre del cliente activo"
              className="h-7 w-36 rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-2 text-[11.5px] font-medium text-slate-900 placeholder:font-normal placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none sm:w-40"
            />
          </div>
          <button
            type="button"
            onClick={handleNextClient}
            title="Borrar nombre y reiniciar burbujas copiadas para no cruzar clientes"
            className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <UserRoundCheck className="h-3 w-3 text-slate-600" />
            <span>Siguiente</span>
          </button>
        </div>

        {/* Smart Search */}
        <div className="clipnota-search-control relative flex min-w-[160px] flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              activeModule === 'notes'
                ? 'Buscar por título o respuesta del cliente...'
                : 'Buscar PDF, imagen o audio...'
            }
            aria-label="Buscador inteligente"
            className="h-7 w-full rounded-lg border border-slate-200 bg-slate-50 pl-7 pr-7 text-[11.5px] text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="absolute right-1.5 rounded p-0.5 text-slate-400 hover:text-slate-700"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {/* Mobile History Toggle */}
        <button
          type="button"
          onClick={() => setShowHistoryDock((v) => !v)}
          className="clipnota-history-toggle inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-medium text-slate-700 hover:bg-slate-50 md:hidden"
        >
          <Clock className="h-3 w-3" />
          <span className="font-mono tabular-nums">{snapshot.tempHistory.length}</span>
        </button>
      </div>

      {/* Main Workspace Area */}
      <div className="clipnota-workspace flex min-h-0 min-w-0 flex-1 overflow-hidden">
        {/* Desktop Sidebar */}
        <nav
          aria-label="Carpetas y etiquetas"
          className="clipnota-desktop-sidebar hidden w-[132px] shrink-0 border-r border-slate-200 bg-white md:block"
        >
          {sidebarContent}
        </nav>

        {/* Mobile Sidebar Drawer */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 z-40 flex md:hidden">
            <div className="w-[240px] border-r border-slate-200 bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5">
                <span className="text-xs font-semibold text-slate-900">
                  Organización
                </span>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="rounded p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              {sidebarContent}
            </div>
            <div
              className="flex-1 bg-slate-900/30"
              onClick={() => setMobileSidebarOpen(false)}
            />
          </div>
        )}

        {/* Center Canvas */}
        <main className="clipnota-main slim-scroll flex min-w-0 flex-1 flex-col overflow-y-auto p-2.5">
          <GlobalSearchResults
            query={searchQuery}
            notes={snapshot.notes}
            history={snapshot.tempHistory}
            files={savedFiles}
            onOpenNote={(note) => { setActiveModule('notes'); setSidebarFilter({type: 'all'}); setEditingNote(note); }}
            onCopyHistory={async (item) => { const copied = await instantCopyText(item.content); showToast(copied ? 'Copiado del historial' : 'No se pudo copiar el elemento', copied ? 'success' : 'warn'); }}
            onOpenFile={() => setActiveModule('files')}
            onClose={() => setSearchQuery('')}
          />
          {activeModule === 'files' ? (
            <FilesVault
              files={savedFiles}
              folders={snapshot.folders}
              searchQuery={searchQuery}
              selectedFolderId={
                sidebarFilter.type === 'folder' ? sidebarFilter.folderId : null
              }
              onlyPinned={sidebarFilter.type === 'pinned'}
              isTrashView={sidebarFilter.type === 'trash'}
              onFilesChange={setSavedFiles}
              onToast={showToast}
            />
          ) : (
            <>
              {/* Trash Header Banner */}
              {isTrashView && (
                <div className="mb-3 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2">
                  <span className="text-xs font-medium text-rose-900">
                    Papelera de notas — Puedes restaurarlas o eliminarlas definitivamente.
                  </span>
                  {counts.trash > 0 && (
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

              {/* Search Result Context Hint */}
              {searchQuery.trim() && (
                <div className="mb-2.5 flex items-center justify-between text-[11.5px] text-slate-600">
                  <span>
                    {visibleNotes.length} resultado
                    {visibleNotes.length === 1 ? '' : 's'} para “{searchQuery}”
                    — ordenado por coincidencia con lo que responde el cliente
                  </span>
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="font-medium text-blue-700 hover:underline"
                  >
                    Ver todas
                  </button>
                </div>
              )}

              {/* Square Notes Grid */}
              {visibleNotes.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-8 text-center">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
                    {isTrashView ? (
                      <Trash2 className="h-5 w-5" />
                    ) : (
                      <FileText className="h-5 w-5" />
                    )}
                  </div>
                  <h3 className="mt-3 text-sm font-semibold text-slate-900">
                    {isTrashView
                      ? 'La papelera está vacía'
                      : searchQuery
                        ? 'No encontramos notas para esa respuesta'
                        : 'Aún no hay notas aquí'}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-slate-500">
                    {isTrashView
                      ? 'Las notas que envíes a la papelera aparecerán aquí por seguridad.'
                      : 'Crea una nota fija cuadrada con variantes y burbujas para responder en un clic.'}
                  </p>
                  {!isTrashView && (
                    <button
                      type="button"
                      onClick={() => handleCreateNote()}
                      className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 text-xs font-medium text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Crear nota fija</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="clipnota-notes-grid grid grid-cols-[repeat(auto-fill,minmax(188px,1fr))] gap-2.5">
                  {visibleNotes.map(({note, match}) => (
                    <SquareNoteCard
                      key={note.id}
                      note={note}
                      activeClientName={activeClientName}
                      activeVariantIdx={
                        activeVariantMap[note.id] ??
                        (searchQuery.trim() ? match.matchedVariantIndex : 0)
                      }
                      copiedBubbleIds={copiedBubbleIds}
                      isTrashView={isTrashView}
                      highlightVariantMatch={
                        searchQuery.trim() ? match.matchedVariantIndex : null
                      }
                      onSelectVariant={(noteId, idx) =>
                        setActiveVariantMap((prev) => ({...prev, [noteId]: idx}))
                      }
                      onPickRandomVariant={handlePickRandomVariant}
                      onCopyBubble={handleCopyBubble}
                      onCopyNext={handleCopyNext}
                      onDuplicate={handleDuplicateNote}
                      onEdit={(n) => setEditingNote(n)}
                      onTogglePin={handleTogglePin}
                      onResetSequence={handleResetSequence}
                      onRestore={handleRestoreNote}
                      onDeletePermanent={handleDeletePermanent}
                      draggable={!searchQuery.trim() && !isTrashView}
                      onDragStart={(id) => setDraggedNoteId(id)}
                      onDragOver={(e, id) => {
                        e.preventDefault();
                        if (draggedNoteId && draggedNoteId !== id) {
                          setDragTargetId(id);
                        }
                      }}
                      onDrop={handleDropNote}
                      isDragTarget={dragTargetId === note.id}
                    />
                  ))}
                </div>
              )}
            </>
          )}
        </main>

        {/* Right Dock: Temporal History (Windows+V style) */}
        {showHistoryDock && (
          <div className="clipnota-desktop-history hidden w-[190px] shrink-0 md:block">
            <TempHistoryDock
              items={snapshot.tempHistory}
              historyLimit={snapshot.settings.historyLimit}
              onChangeLimit={(limit) =>
                setSnapshot((prev) => ({
                  ...prev,
                  settings: {...prev.settings, historyLimit: limit},
                }))
              }
              onAddItem={(text) => {
                addTempClip(text);
                showToast('Guardado en Historial temporal', 'success');
              }}
              onCopyItem={async (item) => {
                const result = await pasteTextToTarget(item.content);
                showToast(result.pasted ? 'Elemento pegado en la aplicación anterior' : result.copied ? 'Copiado. Si no se pegó automáticamente, vuelve al destino y pulsa Ctrl+V.' : 'No se pudo copiar el elemento.', result.pasted ? 'success' : 'warn');
              }}
              onTogglePin={(id) =>
                setSnapshot((prev) => ({
                  ...prev,
                  tempHistory: prev.tempHistory.map((i) =>
                    i.id === id ? {...i, pinned: !i.pinned} : i,
                  ),
                }))
              }
              onDeleteItem={(id) =>
                setSnapshot((prev) => ({
                  ...prev,
                  tempHistory: prev.tempHistory.filter((i) => i.id !== id),
                }))
              }
              onClearUnpinned={() => {
                setSnapshot((prev) => ({
                  ...prev,
                  tempHistory: prev.tempHistory.filter((i) => i.pinned),
                }));
                showToast('Historial temporal limpiado', 'info');
              }}
              onPromoteToNote={(item) => handleCreateNote(item.content)}
            />
          </div>
        )}

        {/* Mobile History Drawer */}
        {showHistoryDock && (
          <div className="fixed inset-0 z-40 flex justify-end md:hidden">
            <div
              className="flex-1 bg-slate-900/30"
              onClick={() => setShowHistoryDock(false)}
            />
            <div className="h-full w-[300px] max-w-[90vw] shadow-xl">
              <TempHistoryDock
                items={snapshot.tempHistory}
                historyLimit={snapshot.settings.historyLimit}
                onChangeLimit={(limit) =>
                  setSnapshot((prev) => ({
                    ...prev,
                    settings: {...prev.settings, historyLimit: limit},
                  }))
                }
                onAddItem={(text) => {
                  addTempClip(text);
                  showToast('Guardado en Historial temporal', 'success');
                }}
                onCopyItem={async (item) => {
                  const result = await pasteTextToTarget(item.content);
                  showToast(result.pasted ? 'Elemento pegado en la aplicación anterior' : result.copied ? 'Copiado. Si no se pegó automáticamente, vuelve al destino y pulsa Ctrl+V.' : 'No se pudo copiar el elemento.', result.pasted ? 'success' : 'warn');
                }}
                onTogglePin={(id) =>
                  setSnapshot((prev) => ({
                    ...prev,
                    tempHistory: prev.tempHistory.map((i) =>
                      i.id === id ? {...i, pinned: !i.pinned} : i,
                    ),
                  }))
                }
                onDeleteItem={(id) =>
                  setSnapshot((prev) => ({
                    ...prev,
                    tempHistory: prev.tempHistory.filter((i) => i.id !== id),
                  }))
                }
                onClearUnpinned={() => {
                  setSnapshot((prev) => ({
                    ...prev,
                    tempHistory: prev.tempHistory.filter((i) => i.pinned),
                  }));
                  showToast('Historial temporal limpiado', 'info');
                }}
                onPromoteToNote={(item) => {
                  setShowHistoryDock(false);
                  handleCreateNote(item.content);
                }}
                onCloseMobile={() => setShowHistoryDock(false)}
              />
            </div>
          </div>
        )}
      </div>

      {showInstructions && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/45 p-3" role="dialog" aria-modal="true" aria-labelledby="clipnota-help-title">
          <section className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
            <header className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
              <div>
                <h2 id="clipnota-help-title" className="text-base font-bold text-slate-900">Cómo usar ClipNota</h2>
                <p className="mt-0.5 text-xs text-slate-500">Guía paso a paso, sin conocimientos técnicos.</p>
              </div>
              <button type="button" onClick={() => setShowInstructions(false)} aria-label="Cerrar instrucciones" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
            </header>
            <div className="slim-scroll space-y-4 overflow-y-auto p-4 text-[13px] leading-relaxed text-slate-700">
              <section className="rounded-xl border border-blue-100 bg-blue-50/70 p-3">
                <h3 className="font-semibold text-slate-900">1. Abrir y ocultar ClipNota</h3>
                <p className="mt-1">Pulsa <strong>Ctrl + Shift + Espacio</strong> para mostrar ClipNota desde cualquier aplicación. Pulsa el mismo atajo otra vez para ocultarla. También puedes usar el botón con el símbolo <strong>—</strong> de la parte superior. La ventana se oculta, pero ClipNota sigue funcionando en segundo plano.</p>
                <p className="mt-1">Si cierras la ventana con la X, también quedará oculta. Para salir completamente, usa el icono de ClipNota junto al reloj de Windows y elige «Salir».</p>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">2. Pegar una nota fija donde está el cursor</h3>
                <ol className="mt-1 list-decimal space-y-1 pl-5">
                  <li>Abre el programa donde vas a escribir: WhatsApp, correo, navegador, CRM u otro.</li>
                  <li>Haz clic en el cuadro de texto donde debe aparecer el mensaje.</li>
                  <li>Abre ClipNota con <strong>Ctrl + Shift + Espacio</strong>.</li>
                  <li>Busca la nota y haz clic en el mensaje que quieres enviar.</li>
                  <li>ClipNota copiará el texto, se ocultará y enviará <strong>Ctrl + V</strong> al programa que estabas usando.</li>
                </ol>
                <p className="mt-1">Si Windows no permite pegar automáticamente en alguna aplicación, el texto queda copiado: vuelve al cuadro de texto y pulsa <strong>Ctrl + V</strong>.</p>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">3. Enviar una secuencia: Mensaje 1, Mensaje 2, Mensaje 3…</h3>
                <ol className="mt-1 list-decimal space-y-1 pl-5">
                  <li>Escribe el nombre del cliente en «Cliente» si tus mensajes usan la variable <strong>{'{nombre}'}</strong>.</li>
                  <li>En la tarjeta de la nota, pulsa <strong>«Pegar siguiente mensaje»</strong>.</li>
                  <li>ClipNota pega el primer mensaje de la secuencia. Vuelve a abrirla y pulsa el mismo botón para pegar el siguiente.</li>
                  <li>Repite hasta terminar. Al volver a pulsar después del último, la secuencia comienza nuevamente desde el primero.</li>
                </ol>
                <p className="mt-1">También puedes hacer clic directamente en una burbuja para pegar ese mensaje específico. El botón «Siguiente» junto al nombre del cliente borra el nombre y reinicia el avance para atender a otra persona.</p>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">4. Historial temporal</h3>
                <p className="mt-1">El historial guarda textos que copies desde Windows cuando la captura esté activada. En la parte superior puedes activar «Captura»; Windows te pedirá confirmación. Haz clic en un elemento del historial para copiarlo y pegarlo en la aplicación anterior. Puedes fijar elementos para que no se eliminen al limpiar los demás.</p>
                <p className="mt-1">No actives la captura mientras copies contraseñas, claves o información privada. Puedes dejarla apagada y usar normalmente tus notas fijas.</p>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">5. Buscar, crear y ordenar notas</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  <li>Usa el buscador para encontrar notas por título o por palabras del mensaje.</li>
                  <li>Pulsa «Nueva» para crear una nota. El lápiz permite modificarla.</li>
                  <li>Usa carpetas, etiquetas y el pin para mantener a mano las notas importantes.</li>
                  <li>Las variantes permiten guardar distintas formas de responder dentro de una misma nota.</li>
                </ul>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">6. Atajos de teclado</h3>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  <li><strong>Ctrl + Shift + Espacio:</strong> mostrar u ocultar ClipNota desde Windows.</li>
                  <li><strong>Ctrl + K:</strong> ir al buscador.</li>
                  <li><strong>Alt + N:</strong> ir al campo del cliente.</li>
                  <li><strong>Alt + V:</strong> mostrar u ocultar el historial.</li>
                  <li><strong>Ctrl + Alt + 1…5:</strong> ejecutar el siguiente mensaje de una nota que tenga asignado ese atajo.</li>
                  <li><strong>Esc:</strong> cerrar el editor o el panel lateral abierto.</li>
                </ul>
              </section>
              <section>
                <h3 className="font-semibold text-slate-900">7. Respaldo y recuperación</h3>
                <p className="mt-1">Pulsa «Respaldo completo» para guardar una copia de tus notas y archivos. Guarda ese archivo en un lugar seguro. Si cambias de equipo o necesitas recuperar tus datos, usa «Importar» y selecciona el respaldo.</p>
              </section>
              <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Consejo: para pegar en el lugar correcto, primero haz clic en el cuadro donde escribirías normalmente y después abre ClipNota con el atajo.</p>
            </div>
            <footer className="flex shrink-0 justify-end border-t border-slate-200 p-3">
              <button type="button" onClick={() => setShowInstructions(false)} className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700">Entendido</button>
            </footer>
          </section>
        </div>
      )}

      {showTemplates && (
        <TemplateLibrary
          currentNote={editingNote}
          onCreate={handleCreateFromTemplate}
          onSaveCurrent={(note) => handleCreateFromTemplate(note)}
          onClose={() => setShowTemplates(false)}
        />
      )}

      {/* Floating Note Editor Drawer (keeps square grid aligned) */}
      {editingNote && (
        <NoteEditorDrawer
          note={editingNote}
          folders={snapshot.folders}
          tags={snapshot.tags}
          activeClientName={activeClientName}
          usedShortcuts={usedShortcuts}
          onSave={handleSaveNote}
          onMoveToTrash={handleMoveToTrash}
          onCreateTag={createTagDirect}
          onClose={() => setEditingNote(null)}
        />
      )}

      {/* Non-blocking Toast */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`animate-panel-in fixed right-4 bottom-4 z-50 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium shadow-lg ${
            toast.tone === 'success'
              ? 'border-emerald-200 bg-emerald-900 text-white'
              : toast.tone === 'warn'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-slate-700 bg-slate-900 text-white'
          }`}
        >
          {toast.tone === 'success' && <Check className="h-3.5 w-3.5 text-emerald-300" />}
          <span>{toast.message}</span>
        </div>
      )}

      <OfflineIndicator />
      </div>
    </div>
  );
}

interface PasteEventLike extends Event {
  clipboardData?: DataTransfer | null;
}
