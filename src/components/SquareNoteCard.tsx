import React, {useState} from 'react';
import {
  Check,
  Copy,
  ListChecks,
  GripVertical,
  Pencil,
  Pin,
  RotateCcw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import {FixedNote, NoteBubble, getPastelSurfaceStyle} from '../types';
import {RichTextSpan} from './RichTextSpan';

interface SquareNoteCardProps {
  note: FixedNote;
  activeClientName: string;
  activeVariantIdx: number;
  copiedBubbleIds: Record<string, boolean>;
  isTrashView: boolean;
  highlightVariantMatch?: number | null;
  onSelectVariant: (noteId: string, idx: number) => void;
  onPickRandomVariant: (noteId: string) => void;
  onCopyBubble: (note: FixedNote, variantId: string, bubble: NoteBubble) => Promise<boolean>;
  onCopyNext: (note: FixedNote) => void;
  onDuplicate: (note: FixedNote) => void;
  onEdit: (note: FixedNote) => void;
  onTogglePin: (noteId: string) => void;
  onResetSequence: (noteId: string) => void;
  onRestore?: (noteId: string) => void;
  onDeletePermanent?: (noteId: string) => void;
  draggable?: boolean;
  onDragStart?: (noteId: string) => void;
  onDragOver?: (e: React.DragEvent, noteId: string) => void;
  onDrop?: (noteId: string) => void;
  isDragTarget?: boolean;
}

export const SquareNoteCard: React.FC<SquareNoteCardProps> = ({
  note,
  activeClientName,
  activeVariantIdx,
  copiedBubbleIds,
  isTrashView,
  highlightVariantMatch = null,
  onSelectVariant,
  onPickRandomVariant,
  onCopyBubble,
  onCopyNext,
  onDuplicate,
  onEdit,
  onTogglePin,
  onResetSequence,
  onRestore,
  onDeletePermanent,
  draggable = false,
  onDragStart,
  onDragOver,
  onDrop,
  isDragTarget = false,
}) => {
  const [justCopiedId, setJustCopiedId] = useState<string | null>(null);

  const safeVariantIdx =
    activeVariantIdx >= 0 && activeVariantIdx < note.variants.length
      ? activeVariantIdx
      : 0;
  const currentVariant = note.variants[safeVariantIdx] ?? {
    id: 'empty',
    label: 'Opción 1',
    usageCount: 0,
    bubbles: [],
  };

  const surfaceStyle = getPastelSurfaceStyle(note.colorKey, note.opacity);
  const copiedCountInVariant = currentVariant.bubbles.filter(
    (b) => copiedBubbleIds[b.id],
  ).length;
  const totalBubbles = currentVariant.bubbles.length;

  const handleBubbleClick = async (bubble: NoteBubble) => {
    if (isTrashView) return;
    const copied = await onCopyBubble(note, currentVariant.id, bubble);
    if (!copied) return;
    setJustCopiedId(bubble.id);
    window.setTimeout(() => {
      setJustCopiedId((prev) => (prev === bubble.id ? null : prev));
    }, 900);
  };

  return (
    <article
      draggable={draggable && !isTrashView}
      onDragStart={() => onDragStart?.(note.id)}
      onDragOver={(e) => {
        if (!isTrashView) onDragOver?.(e, note.id);
      }}
      onDrop={() => {
        if (!isTrashView) onDrop?.(note.id);
      }}
      style={surfaceStyle}
      className={`clipnota-note-card group relative flex aspect-square min-w-0 flex-col overflow-hidden rounded-xl border p-2.5 transition-[transform,box-shadow,border-color] duration-150 ${
        isDragTarget
          ? 'ring-2 ring-blue-500 ring-offset-1'
          : 'hover:shadow-[0_4px_14px_-6px_rgba(15,23,42,0.12)]'
      }`}
    >
      {/* Header Row: Title + Functional Affordances */}
      <div className="flex shrink-0 items-start justify-between gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {draggable && !isTrashView && (
            <span
              title="Arrastrar para reordenar"
              className="shrink-0 cursor-grab text-slate-400 opacity-50 transition-opacity group-hover:opacity-100 active:cursor-grabbing"
            >
              <GripVertical className="h-3.5 w-3.5" />
            </span>
          )}
          <h3 className="truncate text-[12px] font-semibold leading-tight text-slate-900">
            {note.title || 'Sin título'}
          </h3>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {!isTrashView ? (
            <>
              <button
                type="button"
                onClick={() => onTogglePin(note.id)}
                title={note.pinned ? 'Desfijar nota' : 'Fijar arriba'}
                aria-label={note.pinned ? 'Desfijar nota' : 'Fijar arriba'}
                className={`rounded-md p-1 transition-colors ${
                  note.pinned
                    ? 'bg-slate-900/10 text-slate-900'
                    : 'text-slate-500 hover:bg-slate-900/8 hover:text-slate-900'
                }`}
              >
                <Pin className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDuplicate(note)}
                title="Crear una copia independiente"
                aria-label="Duplicar nota"
                className="rounded-md p-1 text-slate-600 transition-colors hover:bg-slate-900/10 hover:text-slate-950"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onEdit(note)}
                title="Editar nota, color y burbujas"
                aria-label="Editar nota"
                className="rounded-md p-1 text-slate-600 transition-colors hover:bg-slate-900/10 hover:text-slate-950"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onRestore?.(note.id)}
                title="Restaurar nota"
                aria-label="Restaurar nota"
                className="rounded-md p-1 text-emerald-700 transition-colors hover:bg-emerald-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeletePermanent?.(note.id)}
                title="Eliminar definitivamente"
                aria-label="Eliminar definitivamente"
                className="rounded-md p-1 text-rose-700 transition-colors hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Customer Trigger (Título 2 interno) — quiet unboxed text */}
      {note.customerTrigger && (
        <p
          title={`Cliente dice: ${note.customerTrigger}`}
          className="mt-0.5 shrink-0 truncate text-[10px] text-slate-600"
        >
          Cliente: {note.customerTrigger}
        </p>
      )}

      {/* Selector visible: una nota puede tener varias alternativas independientes */}
      {note.variants.length > 0 && (
        <div className="mt-1.5 flex shrink-0 items-center gap-1.5">
          <span className="shrink-0 text-[9px] font-semibold uppercase tracking-wide text-slate-500">Variantes</span>
          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
            {note.variants.map((variant, idx) => {
              const isSelected = idx === safeVariantIdx;
              const isSearchHit =
                highlightVariantMatch !== null && highlightVariantMatch === idx;
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => onSelectVariant(note.id, idx)}
                  title={`${variant.label} · ${variant.usageCount} usos`}
                  aria-pressed={isSelected}
                  className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : isSearchHit
                        ? 'bg-blue-600/15 text-blue-800 hover:bg-blue-600/25'
                        : 'bg-slate-900/6 text-slate-700 hover:bg-slate-900/12'
                  }`}
                >
                  O{idx + 1} · {variant.label}
                </button>
              );
            })}
          </div>
          {!isTrashView && note.variants.length > 1 && (
            <button
              type="button"
              onClick={() => onPickRandomVariant(note.id)}
              title="Elegir variante aleatoria (prioriza las menos usadas)"
              aria-label="Elegir variante aleatoria"
              className="shrink-0 rounded p-0.5 text-slate-600 transition-colors hover:bg-slate-900/10 hover:text-slate-950"
            >
              <Shuffle className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      {!isTrashView && currentVariant.bubbles.length > 0 && (
        <button type="button" onClick={() => onCopyNext(note)} title="Pega el próximo mensaje de la secuencia sin cerrar ClipNota." className="mt-1 inline-flex h-6 shrink-0 items-center justify-center gap-1 rounded-md border border-slate-900/10 bg-white/70 text-[10px] font-semibold text-slate-700 hover:bg-white">
          <ListChecks className="h-3 w-3" /> Pegar siguiente mensaje ({Math.min(copiedCountInVariant + 1, totalBubbles)}/{totalBubbles})
        </button>
      )}

      {/* Message Bubbles: Click = Instant Copy */}
      <div className="slim-scroll mt-2 flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5">
        {currentVariant.bubbles.length === 0 ? (
          <button
            type="button"
            onClick={() => !isTrashView && onEdit(note)}
            className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-slate-400/50 p-2 text-center text-[11px] text-slate-600 hover:bg-white/40"
          >
            Sin burbujas — pulsa el lápiz para agregar
          </button>
        ) : (
          currentVariant.bubbles.map((bubble, bIdx) => {
            const isCopied = Boolean(copiedBubbleIds[bubble.id]);
            const isFlashing = justCopiedId === bubble.id;
            return (
              <button
                key={bubble.id}
                type="button"
                disabled={isTrashView}
                onClick={() => handleBubbleClick(bubble)}
                title={
                  isTrashView
                    ? 'Restaura la nota para copiar'
                    : 'Clic para copiar esta burbuja al instante'
                }
                className={`flex w-full shrink-0 items-start gap-1 rounded-lg px-1.5 py-1 text-left text-[10.5px] leading-snug transition-colors duration-150 ${
                  isFlashing
                    ? 'bg-blue-600 text-white shadow-sm'
                    : isCopied
                      ? 'bg-white/85 text-slate-800 ring-1 ring-inset ring-emerald-400/70 hover:bg-white'
                      : 'bg-white/65 text-slate-800 hover:bg-white/95'
                } ${isTrashView ? 'cursor-default opacity-75' : 'cursor-pointer active:scale-[0.99]'}`}
              >
                <span
                  className={`mt-0.5 shrink-0 font-mono text-[10px] font-semibold tabular-nums ${
                    isFlashing
                      ? 'text-blue-100'
                      : isCopied
                        ? 'text-emerald-700'
                        : 'text-slate-500'
                  }`}
                >
                  {isFlashing || isCopied ? (
                    <Check className="h-3 w-3" />
                  ) : (
                    bubble.label || `M${bIdx + 1}`
                  )}
                </span>
                <span className="min-w-0 flex-1 line-clamp-2 break-words">
                  {isFlashing ? (
                    <span className="font-medium">Copiado al portapapeles</span>
                  ) : (
                    <RichTextSpan
                      text={bubble.text}
                      activeClientName={activeClientName}
                    />
                  )}
                </span>
              </button>
            );
          })
        )}
      </div>

      {/* Footer Metadata: Unboxed, Tabular Numerals, Zero-Pill */}
      <div className="mt-1 flex shrink-0 items-center justify-between border-t border-slate-900/10 pt-1 text-[9.5px] text-slate-600">
        <div className="flex min-w-0 items-center gap-1.5 font-mono tabular-nums">
          <span>{note.usageCount} usos</span>
          {note.shortcutSlot && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-700">Ctrl+Alt+{note.shortcutSlot}</span>
            </>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 font-mono tabular-nums">
          {copiedCountInVariant > 0 && !isTrashView ? (
            <button
              type="button"
              onClick={() => onResetSequence(note.id)}
              title="Reiniciar secuencia de esta nota"
              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
            >
              <span>
                {copiedCountInVariant}/{totalBubbles}
              </span>
              <RotateCcw className="h-2.5 w-2.5" />
            </button>
          ) : (
            <span>{totalBubbles} burb.</span>
          )}
        </div>
      </div>
    </article>
  );
};
