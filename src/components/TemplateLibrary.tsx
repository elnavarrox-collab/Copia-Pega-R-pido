import React from 'react';
import {Copy, Plus, X} from 'lucide-react';
import {FixedNote} from '../types';
import {BUILT_IN_TEMPLATES, NoteTemplate, noteFromTemplate} from '../lib/templates';

interface TemplateLibraryProps {
  onCreate: (note: FixedNote) => void;
  onSaveCurrent: (note: FixedNote) => void;
  currentNote?: FixedNote | null;
  onClose: () => void;
}

export const TemplateLibrary: React.FC<TemplateLibraryProps> = ({
  onCreate,
  onSaveCurrent,
  currentNote,
  onClose,
}) => {
  const [savedTemplates, setSavedTemplates] = React.useState<NoteTemplate[]>(() => {
    try {
      const raw = localStorage.getItem('clipnota_user_templates_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const templates = [...BUILT_IN_TEMPLATES, ...savedTemplates];

  const saveTemplate = () => {
    if (!currentNote) return;
    const template: NoteTemplate = {
      id: `template_${Date.now().toString(36)}`,
      title: currentNote.title,
      customerTrigger: currentNote.customerTrigger,
      description: 'Plantilla creada desde una nota existente.',
      variants: currentNote.variants.map((variant) => ({
        ...variant,
        id: `tplvar_${Math.random().toString(36).slice(2, 8)}`,
        usageCount: 0,
        bubbles: variant.bubbles.map((bubble) => ({
          ...bubble,
          id: `tplbub_${Math.random().toString(36).slice(2, 8)}`,
        })),
      })),
    };
    const next = [...savedTemplates, template];
    setSavedTemplates(next);
    try {
      localStorage.setItem('clipnota_user_templates_v1', JSON.stringify(next));
    } catch {
      setSavedTemplates(savedTemplates);
      window.alert('No se pudo guardar la plantilla en este navegador. Exporta un respaldo o libera espacio.');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/35 p-3 backdrop-blur-[1px]">
      <section role="dialog" aria-modal="true" aria-label="Biblioteca de plantillas" className="clipnota-template-dialog animate-panel-in flex max-h-[82vh] w-full max-w-xl min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Plantillas de mensajes</h2>
            <p className="text-[11px] text-slate-500">Crea una nota a partir de una estructura reutilizable.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar plantillas" className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"><X className="h-4 w-4" /></button>
        </header>
        <div className="slim-scroll min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
          {templates.map((template) => (
            <article key={template.id} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-xs font-semibold text-slate-900">{template.title}</h3>
                <p className="mt-0.5 text-[11px] text-slate-500">{template.description}</p>
                <p className="mt-1 text-[10px] text-slate-400">{template.variants[0]?.bubbles.length ?? 0} mensajes · {template.customerTrigger}</p>
              </div>
              <button type="button" onClick={() => onCreate(noteFromTemplate(template, null, 0))} className="inline-flex h-8 shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-2.5 text-[11px] font-medium text-white hover:bg-blue-700"><Plus className="h-3 w-3" /> Usar</button>
            </article>
          ))}
        </div>
        <footer className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <span className="text-[10px] text-slate-500">{savedTemplates.length} plantillas propias</span>
          <button type="button" disabled={!currentNote} onClick={saveTemplate} className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"><Copy className="h-3 w-3" /> Guardar nota actual como plantilla</button>
        </footer>
      </section>
    </div>
  );
};
