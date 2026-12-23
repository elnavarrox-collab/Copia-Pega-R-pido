import React from 'react';
import {FileText, History, Paperclip, X} from 'lucide-react';
import {FixedNote, SavedFileMeta, TempClipItem} from '../types';
import {normalizeText} from '../lib/textUtils';

interface Props {
  query: string;
  notes: FixedNote[];
  history: TempClipItem[];
  files: SavedFileMeta[];
  onOpenNote: (note: FixedNote) => void;
  onCopyHistory: (item: TempClipItem) => void;
  onOpenFile: () => void;
  onClose: () => void;
}

export const GlobalSearchResults: React.FC<Props> = ({query, notes, history, files, onOpenNote, onCopyHistory, onOpenFile, onClose}) => {
  const q = normalizeText(query);
  if (!q) return null;
  const noteResults = notes.filter((note) => note.deletedAt === null && normalizeText([note.title, note.customerTrigger, ...note.variants.flatMap((v) => [v.label, ...v.bubbles.map((b) => b.text)])].join(' ')).includes(q)).slice(0, 5);
  const historyResults = history.filter((item) => normalizeText(item.content).includes(q)).slice(0, 5);
  const fileResults = files.filter((file) => !file.deletedAt && normalizeText([file.title, file.customerTrigger, file.fileName].join(' ')).includes(q)).slice(0, 5);
  return (
    <section className="mb-2 rounded-xl border border-slate-200 bg-white p-2.5 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[11px] font-semibold text-slate-700">Búsqueda global · {noteResults.length + historyResults.length + fileResults.length} coincidencias</p>
        <button type="button" onClick={onClose} aria-label="Cerrar resultados" className="rounded p-1 text-slate-500 hover:bg-slate-100"><X className="h-3.5 w-3.5" /></button>
      </div>
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500"><FileText className="h-3 w-3" /> Notas</p>
          {noteResults.length ? noteResults.map((note) => <button key={note.id} type="button" onClick={() => onOpenNote(note)} className="block w-full truncate rounded px-1.5 py-1 text-left text-[10.5px] text-slate-700 hover:bg-slate-100">{note.title}</button>) : <p className="px-1.5 text-[10px] text-slate-400">Sin coincidencias</p>}
        </div>
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500"><History className="h-3 w-3" /> Historial</p>
          {historyResults.length ? historyResults.map((item) => <button key={item.id} type="button" onClick={() => onCopyHistory(item)} className="block w-full truncate rounded px-1.5 py-1 text-left text-[10.5px] text-slate-700 hover:bg-slate-100">{item.content}</button>) : <p className="px-1.5 text-[10px] text-slate-400">Sin coincidencias</p>}
        </div>
        <div className="min-w-0">
          <p className="mb-1 flex items-center gap-1 text-[10px] font-semibold text-slate-500"><Paperclip className="h-3 w-3" /> Archivos</p>
          {fileResults.length ? fileResults.map((file) => <button key={file.id} type="button" onClick={onOpenFile} className="block w-full truncate rounded px-1.5 py-1 text-left text-[10.5px] text-slate-700 hover:bg-slate-100">{file.title}</button>) : <p className="px-1.5 text-[10px] text-slate-400">Sin coincidencias</p>}
        </div>
      </div>
    </section>
  );
};
