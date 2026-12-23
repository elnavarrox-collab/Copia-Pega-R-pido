import React, {useMemo, useState} from 'react';
import {
  ArrowUpRight,
  Check,
  ClipboardPaste,
  Hash,
  Link2,
  Pin,
  Plus,
  Trash2,
  Type,
  X,
} from 'lucide-react';
import {TempClipItem} from '../types';
import {detectDataTypes} from '../lib/dataDetection';

interface TempHistoryDockProps {
  items: TempClipItem[];
  historyLimit: number;
  onChangeLimit: (limit: number) => void;
  onAddItem: (content: string) => void;
  onCopyItem: (item: TempClipItem) => void;
  onTogglePin: (id: string) => void;
  onDeleteItem: (id: string) => void;
  onClearUnpinned: () => void;
  onPromoteToNote: (item: TempClipItem) => void;
  onCloseMobile?: () => void;
}

export const TempHistoryDock: React.FC<TempHistoryDockProps> = ({
  items,
  historyLimit,
  onChangeLimit,
  onAddItem,
  onCopyItem,
  onTogglePin,
  onDeleteItem,
  onClearUnpinned,
  onPromoteToNote,
  onCloseMobile,
}) => {
  const [quickInput, setQuickInput] = useState('');
  const [tab, setTab] = useState<'all' | 'number' | 'pinned'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pasteTestValue, setPasteTestValue] = useState('');

  const filtered = useMemo(() => {
    const sorted = [...items].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.createdAt - a.createdAt;
    });
    if (tab === 'number') return sorted.filter((i) => i.kind === 'number');
    if (tab === 'pinned') return sorted.filter((i) => i.pinned);
    return sorted;
  }, [items, tab]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickInput.trim();
    if (!trimmed) return;
    onAddItem(trimmed);
    setQuickInput('');
  };

  const handleReadClipboard = async () => {
    if (!navigator.clipboard?.readText) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) onAddItem(text.trim());
    } catch {
      // Clipboard read requires permission in some browsers
    }
  };

  const handleItemCopy = (item: TempClipItem) => {
    onCopyItem(item);
    setCopiedId(item.id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === item.id ? null : prev));
    }, 900);
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white">
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-2.5 py-2">
        <div className="min-w-0">
          <h2 className="text-[11.5px] font-semibold text-slate-900">
            Historial
          </h2>
          <p className="font-mono text-[9.5px] text-slate-500 tabular-nums">
            {items.length}/{historyLimit} · temporal
          </p>
        </div>
        <div className="flex items-center gap-1">
          <select
            value={historyLimit}
            onChange={(e) => onChangeLimit(Number(e.target.value))}
            title="Límite de copias temporales"
            className="h-6 rounded border border-slate-200 bg-slate-50 px-1 font-mono text-[10px] text-slate-700 focus:outline-none"
          >
            <option value={15}>15</option>
            <option value={30}>30</option>
            <option value={50}>50</option>
            <option value={100}>100</option>
          </select>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Cerrar historial"
              className="rounded p-1 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Quick Capture Input */}
      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-b border-slate-100 p-2"
      >
        <div className="flex items-center gap-1">
          <input
            type="text"
            value={quickInput}
            onChange={(e) => setQuickInput(e.target.value)}
            placeholder="Número o texto..."
            className="h-7 min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[11px] text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
          />
          <button
            type="submit"
            title="Guardar en historial"
            aria-label="Guardar en historial"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white hover:bg-slate-800"
          >
            <Plus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={handleReadClipboard}
            title="Capturar del portapapeles"
            aria-label="Capturar del portapapeles"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900"
          >
            <ClipboardPaste className="h-3 w-3" />
          </button>
        </div>

        {/* Segmented Filter Tabs */}
        <div className="mt-2 flex items-center gap-1 rounded-lg bg-slate-100 p-0.5">
          {(
            [
              {id: 'all', label: 'Todos'},
              {id: 'number', label: 'Números'},
              {id: 'pinned', label: 'Fijados'},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-6 flex-1 rounded-md text-[10.5px] font-medium transition-colors ${
                tab === t.id
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </form>

      {/* Items List */}
      <div className="slim-scroll min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
        {filtered.length === 0 ? (
          <p className="px-2 py-8 text-center text-[11px] text-slate-400">
            No hay elementos en esta vista.
          </p>
        ) : (
          filtered.map((item) => {
            const isCopied = copiedId === item.id;
            const detectedTypes = detectDataTypes(item.content).map((entry) => entry.kind);
            const KindIcon =
              item.kind === 'number'
                ? Hash
                : item.kind === 'link'
                  ? Link2
                  : Type;
            return (
              <div
                key={item.id}
                className={`group flex items-center gap-1.5 rounded-lg border px-2 py-1.5 transition-colors ${
                  isCopied
                    ? 'border-blue-500 bg-blue-600 text-white'
                    : item.pinned
                      ? 'border-amber-200/80 bg-amber-50/60 hover:bg-amber-50'
                      : 'border-slate-200/70 bg-white hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                <button
                  type="button"
                  onClick={() => handleItemCopy(item)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  title="Clic para pegar este elemento en el campo de destino"
                >
                  <span
                    className={`shrink-0 ${
                      isCopied ? 'text-blue-100' : 'text-slate-400'
                    }`}
                  >
                    {isCopied ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <KindIcon className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-[11.5px] ${
                      item.kind === 'number'
                        ? 'font-mono font-medium tabular-nums'
                        : 'font-normal'
                    }`}
                  >
                    {isCopied ? 'Copiado' : item.content}
                  </span>
                  {!isCopied && detectedTypes.length > 0 && (
                    <span className="ml-1 flex shrink-0 flex-wrap gap-0.5">
                      {Array.from(new Set(detectedTypes)).slice(0, 2).map((kind) => (
                        <span key={kind} className="rounded bg-blue-50 px-1 py-0.5 text-[8px] font-medium text-blue-700">{kind}</span>
                      ))}
                    </span>
                  )}
                </button>

                {!isCopied && (
                  <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition-opacity group-hover:opacity-100">
                    <button
                      type="button"
                      onClick={() => onTogglePin(item.id)}
                      title={item.pinned ? 'Desfijar' : 'Fijar para que no se borre'}
                      className={`rounded p-1 hover:bg-slate-200/70 ${
                        item.pinned ? 'text-amber-700' : 'text-slate-500'
                      }`}
                    >
                      <Pin className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPromoteToNote(item)}
                      title="Convertir en nota fija"
                      className="rounded p-1 text-slate-500 hover:bg-slate-200/70 hover:text-blue-700"
                    >
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteItem(item.id)}
                      title="Eliminar"
                      className="rounded p-1 text-slate-500 hover:bg-rose-100 hover:text-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Compact Paste Check Sandbox + Clear Unpinned */}
      <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-slate-50/80 p-2">
        <div>
          <label className="mb-1 block text-[9.5px] font-medium text-slate-500">
            Área de prueba del portapapeles
          </label>
          <textarea
            rows={1}
            value={pasteTestValue}
            onChange={(e) => setPasteTestValue(e.target.value)}
            placeholder="Pega aquí..."
            className="w-full resize-none rounded-md border border-slate-200 bg-white px-2 py-1 text-[10.5px] text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
          />
        </div>
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onClearUnpinned}
            className="text-[10.5px] font-medium text-slate-500 hover:text-rose-700"
          >
            Limpiar no fijados
          </button>
          {pasteTestValue && (
            <button
              type="button"
              onClick={() => setPasteTestValue('')}
              className="text-[10.5px] font-medium text-slate-500 hover:text-slate-900"
            >
              Vaciar prueba
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
