import React, {useEffect, useRef, useState} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Copy,
  GripVertical,
  Highlighter,
  Plus,
  Smile,
  Trash2,
  Underline,
  UserPlus,
  X,
} from 'lucide-react';
import {
  FixedNote,
  Folder,
  NoteBubble,
  NoteVariant,
  PASTEL_COLORS,
  QUICK_STICKERS,
  Tag,
  getPastelSurfaceStyle,
} from '../types';
import {uid} from '../lib/textUtils';
import {RichTextSpan} from './RichTextSpan';

interface NoteEditorDrawerProps {
  note: FixedNote;
  folders: Folder[];
  tags: Tag[];
  activeClientName: string;
  usedShortcuts: Record<number, string>;
  onSave: (updated: FixedNote) => void;
  onMoveToTrash: (noteId: string) => void;
  onCreateTag: (name: string) => Tag;
  onClose: () => void;
}

export const NoteEditorDrawer: React.FC<NoteEditorDrawerProps> = ({
  note,
  folders,
  tags,
  activeClientName,
  usedShortcuts,
  onSave,
  onMoveToTrash,
  onCreateTag,
  onClose,
}) => {
  const [draft, setDraft] = useState<FixedNote>(() => structuredClone(note));
  const [activeVariantIdx, setActiveVariantIdx] = useState(0);
  const [focusedBubbleId, setFocusedBubbleId] = useState<string | null>(
    note.variants[0]?.bubbles[0]?.id ?? null,
  );
  const [showStickers, setShowStickers] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [draggedBubbleIdx, setDraggedBubbleIdx] = useState<number | null>(null);
  const [dragOverBubbleIdx, setDragOverBubbleIdx] = useState<number | null>(null);
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  useEffect(() => {
    setDraft(structuredClone(note));
    setActiveVariantIdx(0);
    setFocusedBubbleId(note.variants[0]?.bubbles[0]?.id ?? null);
    setShowStickers(false);
  }, [note]);

  const safeIdx =
    activeVariantIdx >= 0 && activeVariantIdx < draft.variants.length
      ? activeVariantIdx
      : 0;
  const activeVariant = draft.variants[safeIdx];
  const surfaceStyle = getPastelSurfaceStyle(draft.colorKey, draft.opacity);

  const updateVariant = (idx: number, updater: (v: NoteVariant) => NoteVariant) => {
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.map((v, i) => (i === idx ? updater(v) : v)),
    }));
  };

  const addVariant = () => {
    const nextNum = draft.variants.length + 1;
    const firstBubble: NoteBubble = {
      id: uid('bub'),
      label: 'M1',
      text: 'Hola {nombre}, ',
    };
    const newVar: NoteVariant = {
      id: uid('var'),
      label: `Opción ${nextNum}`,
      usageCount: 0,
      bubbles: [firstBubble],
    };
    setDraft((prev) => ({...prev, variants: [...prev.variants, newVar]}));
    setActiveVariantIdx(draft.variants.length);
    setFocusedBubbleId(firstBubble.id);
  };

  const deleteVariant = (idx: number) => {
    if (draft.variants.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      variants: prev.variants.filter((_, i) => i !== idx),
    }));
    setActiveVariantIdx(Math.max(0, idx - 1));
  };

  const duplicateVariant = (idx: number) => {
    const source = draft.variants[idx];
    if (!source) return;
    const nextNum = draft.variants.length + 1;
    const clonedBubbles: NoteBubble[] = source.bubbles.map((b) => ({
      ...b,
      id: uid('bub'),
    }));
    const cloned: NoteVariant = {
      id: uid('var'),
      label: `Opción ${nextNum}`,
      usageCount: 0,
      bubbles: clonedBubbles,
    };
    setDraft((prev) => {
      const next = [...prev.variants];
      next.splice(idx + 1, 0, cloned);
      return {...prev, variants: next};
    });
    setActiveVariantIdx(idx + 1);
    setFocusedBubbleId(clonedBubbles[0]?.id ?? null);
  };

  const reorderBubblesByDrag = (fromIdx: number, toIdx: number) => {
    if (fromIdx === toIdx) return;
    updateVariant(safeIdx, (v) => {
      const copy = [...v.bubbles];
      const [moved] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, moved);
      return {...v, bubbles: copy};
    });
  };

  const addBubble = () => {
    const nextNum = (activeVariant?.bubbles.length ?? 0) + 1;
    const created: NoteBubble = {
      id: uid('bub'),
      label: `M${nextNum}`,
      text: '',
    };
    updateVariant(safeIdx, (v) => ({
      ...v,
      bubbles: [...v.bubbles, created],
    }));
    setFocusedBubbleId(created.id);
    window.setTimeout(() => {
      textareaRefs.current[created.id]?.focus();
    }, 30);
  };

  const updateBubbleText = (bubbleId: string, text: string) => {
    updateVariant(safeIdx, (v) => ({
      ...v,
      bubbles: v.bubbles.map((b) => (b.id === bubbleId ? {...b, text} : b)),
    }));
  };

  const updateBubbleLabel = (bubbleId: string, label: string) => {
    updateVariant(safeIdx, (v) => ({
      ...v,
      bubbles: v.bubbles.map((b) => (b.id === bubbleId ? {...b, label} : b)),
    }));
  };

  const moveBubble = (bIdx: number, direction: -1 | 1) => {
    updateVariant(safeIdx, (v) => {
      const target = bIdx + direction;
      if (target < 0 || target >= v.bubbles.length) return v;
      const copy = [...v.bubbles];
      const [item] = copy.splice(bIdx, 1);
      copy.splice(target, 0, item);
      return {...v, bubbles: copy};
    });
  };

  const removeBubble = (bubbleId: string) => {
    updateVariant(safeIdx, (v) => ({
      ...v,
      bubbles: v.bubbles.filter((b) => b.id !== bubbleId),
    }));
  };

  const insertAtCursor = (
    bubbleId: string,
    snippet: string,
    wrapEnd?: string,
  ) => {
    const el = textareaRefs.current[bubbleId];
    const bubble = activeVariant?.bubbles.find((b) => b.id === bubbleId);
    if (!bubble) return;

    const current = bubble.text;
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;

    let nextText: string;
    let nextCursor: number;

    if (wrapEnd) {
      const selected = current.slice(start, end) || 'texto';
      nextText =
        current.slice(0, start) + snippet + selected + wrapEnd + current.slice(end);
      nextCursor = start + snippet.length + selected.length + wrapEnd.length;
    } else {
      nextText = current.slice(0, start) + snippet + current.slice(end);
      nextCursor = start + snippet.length;
    }

    updateBubbleText(bubbleId, nextText);
    window.setTimeout(() => {
      const targetEl = textareaRefs.current[bubbleId];
      if (targetEl) {
        targetEl.focus();
        targetEl.setSelectionRange(nextCursor, nextCursor);
      }
    }, 0);
  };

  const handleToggleTag = (tagId: string) => {
    setDraft((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(tagId)
        ? prev.tagIds.filter((id) => id !== tagId)
        : [...prev.tagIds, tagId],
    }));
  };

  const handleAddInlineTag = () => {
    const clean = newTagName.trim();
    if (!clean) return;
    const created = onCreateTag(clean);
    setDraft((prev) => ({
      ...prev,
      tagIds: prev.tagIds.includes(created.id)
        ? prev.tagIds
        : [...prev.tagIds, created.id],
    }));
    setNewTagName('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...draft,
      title: draft.title.trim() || 'Nota sin título',
      customerTrigger: draft.customerTrigger.trim(),
      updatedAt: Date.now(),
    });
  };

  const activeBubbleId =
    focusedBubbleId && activeVariant?.bubbles.some((b) => b.id === focusedBubbleId)
      ? focusedBubbleId
      : activeVariant?.bubbles[0]?.id ?? null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div
        className="flex-1"
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        role="dialog"
        aria-label="Editor de nota fija"
        className="clipnota-note-editor animate-drawer-in flex h-full w-full max-w-[400px] min-w-0 flex-col border-l border-slate-200 bg-white shadow-2xl"
      >
        {/* Top Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <span
              style={surfaceStyle}
              className="h-5 w-5 rounded border"
              aria-hidden="true"
            />
            <h2 className="text-sm font-semibold text-slate-900">
              Editar nota fija
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar editor"
            className="rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Form Body */}
        <form
          id="note-editor-form"
          onSubmit={handleSubmit}
          className="slim-scroll flex-1 space-y-4 overflow-y-auto px-4 py-3.5"
        >
          {/* Titles */}
          <div className="space-y-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Título principal
              </label>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({...draft, title: e.target.value})}
                placeholder="Ej: Objeción precio"
                className="h-8.5 w-full rounded-lg border border-slate-200 px-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Título 2 interno — ¿Qué responde el cliente?
              </label>
              <input
                type="text"
                value={draft.customerTrigger}
                onChange={(e) =>
                  setDraft({...draft, customerTrigger: e.target.value})
                }
                placeholder="Ej: está muy caro, descuento, rebaja, presupuesto"
                className="h-8.5 w-full rounded-lg border border-slate-200 px-2.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Color Swatches (Squares only — no color names!) + Transparency Slider */}
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-700">
                Color pastel
              </span>
              <span className="font-mono text-[10.5px] text-slate-500 tabular-nums">
                Intensidad {Math.round(draft.opacity * 100)}%
              </span>
            </div>

            <div className="mt-2 flex items-center gap-2">
              {PASTEL_COLORS.map((preset) => {
                const selected = draft.colorKey === preset.key;
                const previewStyle = getPastelSurfaceStyle(
                  preset.key,
                  draft.opacity,
                );
                return (
                  <button
                    key={preset.key}
                    type="button"
                    aria-label={`Color ${preset.key}`}
                    onClick={() => setDraft({...draft, colorKey: preset.key})}
                    style={previewStyle}
                    className={`h-7 w-7 shrink-0 rounded-md border transition-transform ${
                      selected
                        ? 'scale-110 ring-2 ring-slate-900 ring-offset-1'
                        : 'hover:scale-105'
                    }`}
                  />
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center gap-2.5">
              <span className="text-[10.5px] text-slate-500">Más claro</span>
              <input
                type="range"
                min={0.2}
                max={1}
                step={0.05}
                value={draft.opacity}
                onChange={(e) =>
                  setDraft({...draft, opacity: parseFloat(e.target.value)})
                }
                aria-label="Intensidad del color pastel"
                className="h-1.5 flex-1 cursor-pointer accent-slate-900"
              />
              <span className="text-[10.5px] text-slate-500">Pleno</span>
            </div>
          </div>

          {/* Folder & Direct Shortcut */}
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Carpeta
              </label>
              <select
                value={draft.folderId ?? ''}
                onChange={(e) =>
                  setDraft({...draft, folderId: e.target.value || null})
                }
                className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Sin carpeta</option>
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-700">
                Atajo directo
              </label>
              <select
                value={draft.shortcutSlot ?? ''}
                onChange={(e) => {
                  const val = e.target.value
                    ? (Number(e.target.value) as 1 | 2 | 3 | 4 | 5)
                    : null;
                  setDraft({...draft, shortcutSlot: val});
                }}
                className="h-8.5 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
              >
                <option value="">Sin atajo</option>
                {([1, 2, 3, 4, 5] as const).map((slot) => {
                  const owner = usedShortcuts[slot];
                  const occupied = owner && owner !== draft.id;
                  return (
                    <option key={slot} value={slot}>
                      Ctrl+Alt+{slot} {occupied ? '(en uso)' : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Tags */}
          <div>
            <span className="mb-1.5 block text-[11px] font-semibold text-slate-700">
              Etiquetas
            </span>
            <div className="flex flex-wrap gap-1.5">
              {tags.map((tag) => {
                const active = draft.tagIds.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    onClick={() => handleToggleTag(tag.id)}
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                    }`}
                  >
                    {tag.name}
                  </button>
                );
              })}
            </div>
            <div className="mt-1.5 flex gap-1.5">
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddInlineTag();
                  }
                }}
                placeholder="Nueva etiqueta..."
                className="h-7 flex-1 rounded-md border border-slate-200 px-2 text-[11px] focus:border-blue-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleAddInlineTag}
                className="h-7 rounded-md border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                Agregar
              </button>
            </div>
          </div>

          {(draft.revisionHistory ?? []).length > 0 && (
            <details className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-slate-700">
                Historial de modificaciones ({draft.revisionHistory?.length ?? 0})
              </summary>
              <div className="mt-2 space-y-1.5">
                {[...(draft.revisionHistory ?? [])].reverse().map((revision, index) => (
                  <div key={revision.savedAt + '-' + index} className="flex items-center justify-between gap-2 rounded-md bg-white px-2 py-1.5">
                    <div className="min-w-0">
                      <p className="truncate text-[10.5px] font-medium text-slate-800">{revision.title}</p>
                      <p className="text-[9.5px] text-slate-500">{new Date(revision.savedAt).toLocaleString()}</p>
                    </div>
                    <button type="button" onClick={() => setDraft((prev) => ({...prev, title: revision.title, customerTrigger: revision.customerTrigger, variants: structuredClone(revision.variants)}))} className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-[10px] font-medium text-blue-700 hover:bg-blue-50">Restaurar</button>
                  </div>
                ))}
              </div>
            </details>
          )}

          {/* Variants Tabs */}
          <div className="border-t border-slate-200 pt-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-700">
                Variantes / Opciones
              </span>
              <button
                type="button"
                onClick={addVariant}
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium text-blue-700 hover:bg-blue-50"
              >
                <Plus className="h-3 w-3" />
                <span>Nueva opción</span>
              </button>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {draft.variants.map((variant, idx) => (
                <div
                  key={variant.id}
                  className={`inline-flex items-center rounded-md border text-[11px] font-medium ${
                    idx === safeIdx
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveVariantIdx(idx);
                      setFocusedBubbleId(variant.bubbles[0]?.id ?? null);
                    }}
                    className="px-2.5 py-1 tabular-nums"
                  >
                    {variant.label} · {variant.usageCount}
                  </button>
                  <button
                    type="button"
                    onClick={() => duplicateVariant(idx)}
                    title="Duplicar esta opción con todas sus burbujas"
                    className="px-1 opacity-70 hover:opacity-100"
                  >
                    <Copy className="h-3 w-3" />
                  </button>
                  {draft.variants.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteVariant(idx)}
                      title="Eliminar variante"
                      className="pr-1.5 opacity-70 hover:opacity-100"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            {/* Formatting & {nombre} Insert Bar */}
            {activeBubbleId && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => insertAtCursor(activeBubbleId, '{nombre}')}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-blue-600 px-2 text-[11px] font-medium text-white transition-colors hover:bg-blue-700"
                  >
                    <UserPlus className="h-3 w-3" />
                    <span>Insertar {'{nombre}'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor(activeBubbleId, '**', '**')}
                    title="Negrita"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  >
                    <Bold className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor(activeBubbleId, '__', '__')}
                    title="Subrayado"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  >
                    <Underline className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => insertAtCursor(activeBubbleId, '==', '==')}
                    title="Resaltar"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-white text-slate-700 border border-slate-200 hover:bg-slate-100"
                  >
                    <Highlighter className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowStickers((v) => !v)}
                    title="Insertar sticker o emoji"
                    className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium ${
                      showStickers
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <Smile className="h-3.5 w-3.5" />
                    <span>Stickers</span>
                  </button>
                </div>

                {showStickers && (
                  <div className="mt-1.5 grid grid-cols-8 gap-1 border-t border-slate-200 pt-1.5">
                    {QUICK_STICKERS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => {
                          insertAtCursor(activeBubbleId, emoji);
                          setShowStickers(false);
                        }}
                        className="flex h-7 items-center justify-center rounded text-sm hover:bg-white"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Message Bubbles List */}
            <div className="mt-2.5 space-y-2">
              {activeVariant?.bubbles.map((bubble, bIdx) => (
                <div
                  key={bubble.id}
                  draggable
                  onDragStart={() => setDraggedBubbleIdx(bIdx)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (draggedBubbleIdx !== null && draggedBubbleIdx !== bIdx) {
                      setDragOverBubbleIdx(bIdx);
                    }
                  }}
                  onDragLeave={() => setDragOverBubbleIdx(null)}
                  onDrop={() => {
                    if (draggedBubbleIdx !== null) {
                      reorderBubblesByDrag(draggedBubbleIdx, bIdx);
                    }
                    setDraggedBubbleIdx(null);
                    setDragOverBubbleIdx(null);
                  }}
                  onDragEnd={() => {
                    setDraggedBubbleIdx(null);
                    setDragOverBubbleIdx(null);
                  }}
                  style={surfaceStyle}
                  className={`rounded-lg border p-2 transition-shadow ${
                    dragOverBubbleIdx === bIdx
                      ? 'ring-2 ring-blue-500 ring-offset-1'
                      : activeBubbleId === bubble.id
                        ? 'ring-1 ring-blue-500'
                        : ''
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      <span
                        title="Arrastrar para reordenar burbuja"
                        className="cursor-grab text-slate-400 hover:text-slate-700 active:cursor-grabbing"
                      >
                        <GripVertical className="h-3.5 w-3.5" />
                      </span>
                      <input
                        type="text"
                        value={bubble.label}
                        onChange={(e) => updateBubbleLabel(bubble.id, e.target.value)}
                        placeholder={`M${bIdx + 1}`}
                        className="w-16 rounded bg-white/70 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-800 focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => insertAtCursor(bubble.id, '{nombre}')}
                        className="rounded px-1.5 py-0.5 font-mono text-[10px] font-medium text-blue-700 hover:bg-white/70"
                      >
                        +{'{nombre}'}
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBubble(bIdx, -1)}
                        disabled={bIdx === 0}
                        title="Subir"
                        className="rounded p-0.5 text-slate-600 hover:bg-white/70 disabled:opacity-30"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveBubble(bIdx, 1)}
                        disabled={bIdx === activeVariant.bubbles.length - 1}
                        title="Bajar"
                        className="rounded p-0.5 text-slate-600 hover:bg-white/70 disabled:opacity-30"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeBubble(bubble.id)}
                        title="Quitar burbuja"
                        className="rounded p-0.5 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    ref={(el) => {
                      textareaRefs.current[bubble.id] = el;
                    }}
                    rows={2}
                    value={bubble.text}
                    onFocus={() => setFocusedBubbleId(bubble.id)}
                    onChange={(e) => updateBubbleText(bubble.id, e.target.value)}
                    placeholder={`Escribe el mensaje ${bIdx + 1}...`}
                    className="w-full resize-y rounded-md bg-white/85 p-2 text-xs leading-relaxed text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none"
                  />
                  {bubble.text && (
                    <div className="mt-1 px-0.5 text-[11px] text-slate-700">
                      <span className="mr-1 font-mono text-[9.5px] text-slate-500">
                        Vista:
                      </span>
                      <RichTextSpan
                        text={bubble.text}
                        activeClientName={activeClientName}
                      />
                    </div>
                  )}
                </div>
              ))}

              <button
                type="button"
                onClick={addBubble}
                className="flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-medium text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Añadir burbuja (Mensaje {(activeVariant?.bubbles.length ?? 0) + 1})</span>
              </button>
            </div>
          </div>
        </form>

        {/* Footer Actions */}
        <div className="flex shrink-0 items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button
            type="button"
            onClick={() => onMoveToTrash(draft.id)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Papelera</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              form="note-editor-form"
              className="h-8 rounded-lg bg-slate-900 px-3.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              Guardar nota
            </button>
          </div>
        </div>
      </aside>
    </div>
  );
};
