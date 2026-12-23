import {AppDataSnapshot, ClipKind, FixedNote, Folder, Tag, TempClipItem} from '../types';

export function uid(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function detectClipKind(content: string): ClipKind {
  const trimmed = content.trim();
  if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return 'link';
  // Detects phone numbers, RUT/DNI, amounts, bank accounts, tracking codes
  const stripped = trimmed.replace(/[\s\-+.,()/$#]/g, '');
  if (stripped.length >= 3 && /^[0-9kK]+$/.test(stripped) && /[0-9]/.test(stripped)) {
    return 'number';
  }
  return 'text';
}

export function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

/** Lightweight typo-tolerant subsequence/token score for smart search */
function tokenMatchScore(token: string, haystack: string): number {
  if (!token) return 0;
  if (haystack.includes(token)) return 10;

  const words = haystack.split(/[^a-z0-9]+/).filter(Boolean);
  for (const word of words) {
    if (word.startsWith(token.slice(0, Math.max(2, token.length - 1))) && token.length >= 3) {
      return 6;
    }
    if (token.length >= 4 && Math.abs(word.length - token.length) <= 1) {
      let mismatches = 0;
      const minLen = Math.min(word.length, token.length);
      for (let i = 0; i < minLen; i++) {
        if (word[i] !== token[i]) mismatches++;
        if (mismatches > 1) break;
      }
      if (mismatches <= 1) return 5;
    }
  }
  return 0;
}

export interface SearchMatchResult {
  score: number;
  matchedIn: 'title' | 'trigger' | 'bubble' | 'tag' | 'folder' | null;
  matchedVariantIndex: number;
}

export function scoreNoteSearch(
  note: FixedNote,
  rawQuery: string,
  folders: Folder[],
  tags: Tag[],
): SearchMatchResult {
  const query = normalizeText(rawQuery);
  if (!query) {
    return {score: 1, matchedIn: null, matchedVariantIndex: 0};
  }

  const tokens = query.split(/\s+/).filter(Boolean);
  const titleNorm = normalizeText(note.title);
  const triggerNorm = normalizeText(note.customerTrigger);
  const folderName = normalizeText(
    folders.find((f) => f.id === note.folderId)?.name ?? '',
  );
  const tagNames = note.tagIds
    .map((id) => normalizeText(tags.find((t) => t.id === id)?.name ?? ''))
    .join(' ');

  let total = 0;
  let bestSource: SearchMatchResult['matchedIn'] = null;
  let bestSourceWeight = 0;
  let matchedVariantIndex = 0;

  for (const token of tokens) {
    let tokenBest = 0;

    // Customer trigger (Título 2 interno) gets highest weight so answering what the client said feels instant
    const triggerScore = tokenMatchScore(token, triggerNorm) * 4;
    if (triggerScore > 0 && triggerScore > tokenBest) {
      tokenBest = triggerScore;
      if (triggerScore > bestSourceWeight) {
        bestSourceWeight = triggerScore;
        bestSource = 'trigger';
      }
    }

    const titleScore = tokenMatchScore(token, titleNorm) * 3.2;
    if (titleScore > 0 && titleScore > tokenBest) {
      tokenBest = titleScore;
      if (titleScore > bestSourceWeight) {
        bestSourceWeight = titleScore;
        bestSource = 'title';
      }
    }

    const tagScore = tokenMatchScore(token, tagNames) * 2.2;
    if (tagScore > 0 && tagScore > tokenBest) {
      tokenBest = tagScore;
      if (tagScore > bestSourceWeight) {
        bestSourceWeight = tagScore;
        bestSource = 'tag';
      }
    }

    const folderScore = tokenMatchScore(token, folderName) * 1.8;
    if (folderScore > 0 && folderScore > tokenBest) {
      tokenBest = folderScore;
      if (folderScore > bestSourceWeight) {
        bestSourceWeight = folderScore;
        bestSource = 'folder';
      }
    }

    note.variants.forEach((variant, vIdx) => {
      const variantText = normalizeText(
        `${variant.label} ${variant.bubbles.map((b) => b.text).join(' ')}`,
      );
      const bScore = tokenMatchScore(token, variantText) * 1.5;
      if (bScore > 0 && bScore > tokenBest) {
        tokenBest = bScore;
        matchedVariantIndex = vIdx;
        if (bScore > bestSourceWeight) {
          bestSourceWeight = bScore;
          bestSource = 'bubble';
        }
      }
    });

    if (tokenBest === 0) {
      return {score: 0, matchedIn: null, matchedVariantIndex: 0};
    }
    total += tokenBest;
  }

  return {score: total, matchedIn: bestSource, matchedVariantIndex};
}

/** Replaces {nombre} placeholders cleanly with the active client name */
export function resolveClientName(
  text: string,
  activeClientName: string,
): {resolved: string; missingName: boolean} {
  const hasPlaceholder = /\{\s*nombre\s*\}/i.test(text);
  const cleanName = activeClientName.trim();
  if (!hasPlaceholder) {
    return {resolved: text, missingName: false};
  }
  if (!cleanName) {
    // Cleanly removes placeholder spacing if copied without a client name
    const stripped = text
      .replace(/,?\s*\{\s*nombre\s*\}/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
    return {resolved: stripped, missingName: true};
  }
  return {
    resolved: text.replace(/\{\s*nombre\s*\}/gi, cleanName),
    missingName: false,
  };
}

/** Strips our lightweight formatting tokens for clean plain-text chat pasting */
export function toPlainChatText(raw: string): string {
  return raw
    .replace(/==(.+?)==/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '*$1*');
}

/** Synchronous-first copy helper for near-instant <5ms clipboard writes (works in iFrames too) */
export async function instantCopyText(text: string): Promise<boolean> {
  // 1. Try fast synchronous textarea fallback first inside user gesture for zero latency in restricted iframes
  let synced = false;
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.top = '-9999px';
    el.style.left = '-9999px';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    el.setSelectionRange(0, text.length);
    synced = document.execCommand('copy');
    document.body.removeChild(el);
  } catch {
    synced = false;
  }

  // 2. Also write via modern Async Clipboard API when available
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return synced;
    }
  }
  return synced;
}

/** Converts an image Blob to PNG and copies it directly into the OS clipboard */
export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  if (!navigator.clipboard || typeof ClipboardItem === 'undefined') {
    return false;
  }
  try {
    let pngBlob = blob;
    if (blob.type !== 'image/png') {
      pngBlob = await convertBlobToPng(blob);
    }
    await navigator.clipboard.write([
      new ClipboardItem({'image/png': pngBlob}),
    ]);
    return true;
  } catch {
    return false;
  }
}

function convertBlobToPng(blob: Blob): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0);
        canvas.toBlob((out) => {
          URL.revokeObjectURL(url);
          if (out) resolve(out);
          else reject(new Error('PNG conversion failed'));
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Image load failed'));
    };
    img.src = url;
  });
}

export function createSeedSnapshot(): AppDataSnapshot {
  const now = Date.now();
  const folders: Folder[] = [
    {id: 'f_saludos', name: 'Saludos'},
    {id: 'f_precios', name: 'Precios y objeciones'},
    {id: 'f_pagos', name: 'Pagos y cierre'},
  ];

  const tags: Tag[] = [
    {id: 't_whatsapp', name: 'WhatsApp'},
    {id: 't_frecuente', name: 'Frecuente'},
    {id: 't_objecion', name: 'Objeción'},
    {id: 't_envio', name: 'Envío'},
  ];

  const notes: FixedNote[] = [
    {
      id: 'n_saludo_inicial',
      title: 'Saludo inicial',
      customerTrigger: 'hola quiero info informacion consulta disponible',
      folderId: 'f_saludos',
      tagIds: ['t_whatsapp', 't_frecuente'],
      colorKey: 'sky',
      opacity: 0.72,
      pinned: true,
      order: 0,
      shortcutSlot: 1,
      usageCount: 14,
      createdAt: now - 86400000 * 5,
      updatedAt: now - 3600000 * 2,
      deletedAt: null,
      variants: [
        {
          id: 'v_s1',
          label: 'Opción 1',
          usageCount: 9,
          bubbles: [
            {id: 'b_s1_1', label: 'M1', text: '¡Hola {nombre}! 👋 Qué gusto saludarte.'},
            {
              id: 'b_s1_2',
              label: 'M2',
              text: 'Sí, tenemos stock disponible para despacho rápido y retiro hoy mismo.',
            },
            {
              id: 'b_s1_3',
              label: 'M3',
              text: '¿Para qué uso o modelo lo estás buscando así te recomiendo la mejor opción?',
            },
          ],
        },
        {
          id: 'v_s2',
          label: 'Opción 2',
          usageCount: 5,
          bubbles: [
            {id: 'b_s2_1', label: 'M1', text: 'Hola {nombre} 😊 Gracias por escribirnos.'},
            {
              id: 'b_s2_2',
              label: 'M2',
              text: 'Con gusto te ayudo con todos los detalles, valores y tiempos de entrega.',
            },
            {id: 'b_s2_3', label: 'M3', text: 'Cuéntame {nombre}, ¿para qué comuna o ciudad sería?'},
          ],
        },
      ],
    },
    {
      id: 'n_objecion_caro',
      title: 'Objeción precio',
      customerTrigger: 'esta muy caro alto precio descuento rebaja presupuesto',
      folderId: 'f_precios',
      tagIds: ['t_objecion', 't_whatsapp'],
      colorKey: 'peach',
      opacity: 0.75,
      pinned: true,
      order: 1,
      shortcutSlot: 2,
      usageCount: 8,
      createdAt: now - 86400000 * 4,
      updatedAt: now - 3600000 * 5,
      deletedAt: null,
      variants: [
        {
          id: 'v_c1',
          label: 'Opción 1',
          usageCount: 5,
          bubbles: [
            {
              id: 'b_c1_1',
              label: 'M1',
              text: 'Te entiendo totalmente, {nombre}. Siempre conviene comparar bien antes de decidir.',
            },
            {
              id: 'b_c1_2',
              label: 'M2',
              text: 'En este caso el valor incluye **garantía directa**, soporte personalizado y despacho prioritario.',
            },
            {
              id: 'b_c1_3',
              label: 'M3',
              text: '¿Te acomodaría revisar una alternativa en **pack o pago en cuotas**?',
            },
          ],
        },
        {
          id: 'v_c2',
          label: 'Opción 2',
          usageCount: 3,
          bubbles: [
            {id: 'b_c2_1', label: 'M1', text: 'Claro {nombre}, lo que buscas es cuidar el presupuesto 🙌'},
            {
              id: 'b_c2_2',
              label: 'M2',
              text: 'Tenemos también una versión más compacta con la misma calidad base.',
            },
            {id: 'b_c2_3', label: 'M3', text: '¿Quieres que te mande ambos valores comparados?'},
          ],
        },
      ],
    },
    {
      id: 'n_lo_pienso',
      title: 'Seguimiento suave',
      customerTrigger: 'lo voy a pensar te aviso despues mas tarde consulto',
      folderId: 'f_precios',
      tagIds: ['t_objecion'],
      colorKey: 'lavender',
      opacity: 0.7,
      pinned: false,
      order: 2,
      shortcutSlot: 3,
      usageCount: 6,
      createdAt: now - 86400000 * 3,
      updatedAt: now - 3600000 * 8,
      deletedAt: null,
      variants: [
        {
          id: 'v_p1',
          label: 'Opción 1',
          usageCount: 6,
          bubbles: [
            {id: 'b_p1_1', label: 'M1', text: '¡Sin problema, {nombre}! Tómate tu tiempo.'},
            {
              id: 'b_p1_2',
              label: 'M2',
              text: 'Te dejo guardada la cotización para que la revises con calma.',
            },
            {
              id: 'b_p1_3',
              label: 'M3',
              text: '¿Hay alguna duda específica que te ayude a aclarar mientras tanto?',
            },
          ],
        },
      ],
    },
    {
      id: 'n_datos_pago',
      title: 'Datos de pago',
      customerTrigger: 'donde deposito transferencia datos cuenta rut pagar',
      folderId: 'f_pagos',
      tagIds: ['t_frecuente', 't_whatsapp'],
      colorKey: 'mint',
      opacity: 0.72,
      pinned: false,
      order: 3,
      shortcutSlot: 4,
      usageCount: 11,
      createdAt: now - 86400000 * 2,
      updatedAt: now - 3600000 * 1,
      deletedAt: null,
      variants: [
        {
          id: 'v_d1',
          label: 'Opción 1',
          usageCount: 11,
          bubbles: [
            {id: 'b_d1_1', label: 'M1', text: 'Perfecto {nombre} ✅ Te paso los datos para transferir:'},
            {
              id: 'b_d1_2',
              label: 'M2',
              text: 'Banco Estado · Cuenta Vista 0000-1234-5678 · RUT 12.345.678-9 · pagos@tutienda.cl',
            },
            {
              id: 'b_d1_3',
              label: 'M3',
              text: 'Apenas tengas el comprobante, compártemelo por aquí y coordinamos el envío 📦',
            },
          ],
        },
      ],
    },
    {
      id: 'n_envio_tiempo',
      title: 'Despacho y tiempos',
      customerTrigger: 'cuando llega envio despacho entrega domicilio demora',
      folderId: 'f_pagos',
      tagIds: ['t_envio', 't_whatsapp'],
      colorKey: 'cream',
      opacity: 0.78,
      pinned: false,
      order: 4,
      shortcutSlot: 5,
      usageCount: 4,
      createdAt: now - 86400000,
      updatedAt: now - 3600000 * 10,
      deletedAt: null,
      variants: [
        {
          id: 'v_e1',
          label: 'Opción 1',
          usageCount: 4,
          bubbles: [
            {id: 'b_e1_1', label: 'M1', text: 'Hola {nombre}, los despachos salen de lunes a viernes antes de las 15:00 hrs.'},
            {
              id: 'b_e1_2',
              label: 'M2',
              text: 'En ciudad entregamos en 24 hrs hábiles; regiones entre 2 y 4 días hábiles.',
            },
            {
              id: 'b_e1_3',
              label: 'M3',
              text: 'Si me indicas tu dirección exacta te confirmo el costo del envío al tiro.',
            },
          ],
        },
      ],
    },
  ];

  const tempHistory: TempClipItem[] = [
    {
      id: 'h_1',
      content: '12.345.678-9',
      kind: 'number',
      pinned: true,
      createdAt: now - 60000 * 25,
    },
    {
      id: 'h_2',
      content: '+56 9 8765 4321',
      kind: 'number',
      pinned: false,
      createdAt: now - 60000 * 14,
    },
    {
      id: 'h_3',
      content: '48990',
      kind: 'number',
      pinned: false,
      createdAt: now - 60000 * 6,
    },
    {
      id: 'h_4',
      content: 'OT-88412-CL',
      kind: 'text',
      pinned: false,
      createdAt: now - 60000 * 2,
    },
  ];

  return {
    version: 1,
    notes,
    folders,
    tags,
    tempHistory,
    settings: {
      historyLimit: 30,
      warnWhenClientMissing: true,
    },
  };
}
