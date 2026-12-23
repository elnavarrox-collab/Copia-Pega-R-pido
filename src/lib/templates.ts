import {FixedNote, NoteBubble, NoteVariant} from '../types';
import {uid} from './textUtils';

export interface NoteTemplate {
  id: string;
  title: string;
  customerTrigger: string;
  description: string;
  variants: NoteVariant[];
}

const makeVariant = (label: string, messages: string[]): NoteVariant => ({
  id: uid('tplvar'),
  label,
  usageCount: 0,
  bubbles: messages.map((text, index): NoteBubble => ({
    id: uid('tplbub'),
    label: `M${index + 1}`,
    text,
  })),
});

export const BUILT_IN_TEMPLATES: NoteTemplate[] = [
  {
    id: 'builtin-greeting',
    title: 'Saludo y primera respuesta',
    customerTrigger: 'hola, consulta, información',
    description: 'Saludo breve y pregunta para entender lo que necesita.',
    variants: [makeVariant('Opción 1', ['¡Hola {nombre}! Gracias por escribirnos.', 'Cuéntame, ¿qué información necesitas?'])],
  },
  {
    id: 'builtin-followup',
    title: 'Seguimiento',
    customerTrigger: 'seguimiento, retomar conversación',
    description: 'Retoma una conversación sin sonar insistente.',
    variants: [makeVariant('Opción 1', ['Hola {nombre}, ¿cómo estás?', 'Quería retomar lo que conversamos para saber si pudiste revisarlo.', '¿Te quedó alguna duda que pueda aclararte?'])],
  },
  {
    id: 'builtin-quote',
    title: 'Envío de cotización',
    customerTrigger: 'cotización, valores, propuesta',
    description: 'Presenta una cotización y deja una pregunta clara.',
    variants: [makeVariant('Opción 1', ['Hola {nombre}, te comparto la cotización que preparamos.', 'Aquí encontrarás el detalle de los valores y condiciones.', '¿Qué te parece esta alternativa?'])],
  },
  {
    id: 'builtin-objection',
    title: 'Objeción por precio',
    customerTrigger: 'caro, precio, presupuesto',
    description: 'Valida la preocupación y abre una alternativa.',
    variants: [makeVariant('Opción 1', ['Te entiendo, {nombre}. Es importante que la alternativa se ajuste a tu presupuesto.', 'Podemos revisar qué opción se adapta mejor a lo que necesitas.', '¿Qué rango tenías considerado?'])],
  },
];

export function noteFromTemplate(template: NoteTemplate, folderId: string | null, order: number): FixedNote {
  const now = Date.now();
  return {
    id: uid('note'),
    title: template.title,
    customerTrigger: template.customerTrigger,
    folderId,
    tagIds: [],
    colorKey: 'sky',
    opacity: 0.72,
    pinned: false,
    order,
    shortcutSlot: null,
    usageCount: 0,
    variants: template.variants.map((variant) => ({
      ...variant,
      id: uid('var'),
      usageCount: 0,
      bubbles: variant.bubbles.map((bubble) => ({...bubble, id: uid('bub')})),
    })),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };
}
