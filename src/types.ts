export type PastelColorKey =
  | 'white'
  | 'cream'
  | 'mint'
  | 'sky'
  | 'lavender'
  | 'peach'
  | 'rose'
  | 'sage';

export interface PastelColorPreset {
  key: PastelColorKey;
  rgb: [number, number, number];
  borderRgb: [number, number, number];
  swatchHex: string;
}

export const PASTEL_COLORS: PastelColorPreset[] = [
  {key: 'white', rgb: [255, 255, 255], borderRgb: [226, 232, 240], swatchHex: '#FFFFFF'},
  {key: 'cream', rgb: [254, 243, 199], borderRgb: [245, 214, 128], swatchHex: '#FEF3C7'},
  {key: 'mint', rgb: [209, 250, 229], borderRgb: [134, 225, 184], swatchHex: '#D1FAE5'},
  {key: 'sky', rgb: [219, 234, 254], borderRgb: [147, 197, 253], swatchHex: '#DBEAFE'},
  {key: 'lavender', rgb: [237, 233, 254], borderRgb: [196, 181, 253], swatchHex: '#EDE9FE'},
  {key: 'peach', rgb: [255, 237, 213], borderRgb: [253, 196, 138], swatchHex: '#FFEDD5'},
  {key: 'rose', rgb: [252, 231, 243], borderRgb: [249, 168, 212], swatchHex: '#FCE7F3'},
  {key: 'sage', rgb: [226, 236, 233], borderRgb: [181, 206, 199], swatchHex: '#E2ECE9'},
];

export const QUICK_STICKERS = [
  '👋',
  '😊',
  '🙌',
  '✅',
  '⚡',
  '💬',
  '📌',
  '✨',
  '🚀',
  '❤️',
  '🔥',
  '🎯',
  '🕒',
  '💳',
  '📦',
  '🤝',
];

export interface NoteBubble {
  id: string;
  label: string;
  text: string;
}

export interface NoteVariant {
  id: string;
  label: string;
  usageCount: number;
  bubbles: NoteBubble[];
}

export interface NoteRevision {
  savedAt: number;
  title: string;
  customerTrigger: string;
  variants: NoteVariant[];
}

export interface FixedNote {
  id: string;
  title: string;
  /** Título 2 interno: qué responde o pregunta el cliente para encontrar esta nota rápido */
  customerTrigger: string;
  folderId: string | null;
  tagIds: string[];
  colorKey: PastelColorKey;
  /** Opacidad del tono pastel entre 0.2 (muy claro/translúcido) y 1.0 (pastel pleno) */
  opacity: number;
  pinned: boolean;
  order: number;
  /** Atajo directo opcional Ctrl+Alt+1..5 */
  shortcutSlot: 1 | 2 | 3 | 4 | 5 | null;
  usageCount: number;
  lastUsedAt?: number;
  revisionHistory?: NoteRevision[];
  variants: NoteVariant[];
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

export type ClipKind = 'number' | 'link' | 'text';

export interface TempClipItem {
  id: string;
  content: string;
  kind: ClipKind;
  pinned: boolean;
  createdAt: number;
}

export interface Folder {
  id: string;
  name: string;
}

export interface Tag {
  id: string;
  name: string;
}

export type SidebarFilter =
  | {type: 'all'}
  | {type: 'pinned'}
  | {type: 'recent'}
  | {type: 'trash'}
  | {type: 'folder'; folderId: string}
  | {type: 'tag'; tagId: string};

export type AppModule = 'notes' | 'files';

export type SavedFileKind = 'pdf' | 'image' | 'audio';

export interface SavedFileMeta {
  id: string;
  /** Título identificador para encontrar y enviar rápido el archivo */
  title: string;
  /** Título 2 interno: qué pide o responde el cliente */
  customerTrigger: string;
  fileName: string;
  mimeType: string;
  kind: SavedFileKind;
  sizeBytes: number;
  folderId: string | null;
  pinned: boolean;
  usageCount: number;
  /** Miniatura JPEG de la página 1 (para PDFs) */
  thumbnailDataUrl?: string;
  /** Duración en segundos (para audios) */
  durationSec?: number;
  /** Etiqueta de formato corto (OGG Opus, MP3, M4A, PDF, etc.) */
  formatLabel?: string;
  /** True si está en el formato nativo de notas de voz de WhatsApp (OGG/Opus) */
  whatsappNative?: boolean;
  deletedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

export interface AppSettings {
  historyLimit: number;
  warnWhenClientMissing: boolean;
}

export interface AppDataSnapshot {
  version: number;
  notes: FixedNote[];
  folders: Folder[];
  tags: Tag[];
  tempHistory: TempClipItem[];
  settings: AppSettings;
}

export function getPastelSurfaceStyle(colorKey: PastelColorKey, opacity: number) {
  const preset = PASTEL_COLORS.find((c) => c.key === colorKey) ?? PASTEL_COLORS[0];
  const clamped = Math.max(0.2, Math.min(1, opacity));
  if (colorKey === 'white') {
    return {
      backgroundColor: `rgba(255, 255, 255, ${Math.max(0.85, clamped)})`,
      borderColor: 'rgba(226, 232, 240, 1)',
    };
  }
  const [r, g, b] = preset.rgb;
  const [br, bg, bb] = preset.borderRgb;
  // Blends smoothly over crisp white so text contrast always remains WCAG AA crisp
  const blend = (ch: number) => Math.round(255 * (1 - clamped) + ch * clamped);
  const bBlend = (ch: number) => Math.round(226 * (1 - clamped) + ch * clamped);
  return {
    backgroundColor: `rgb(${blend(r)}, ${blend(g)}, ${blend(b)})`,
    borderColor: `rgb(${bBlend(br)}, ${bBlend(bg)}, ${bBlend(bb)})`,
  };
}
