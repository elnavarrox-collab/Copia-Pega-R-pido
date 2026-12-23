export type DetectedDataKind = 'RUT' | 'Teléfono' | 'Correo' | 'Enlace' | 'Monto' | 'Código numérico';

export interface DetectedData {
  kind: DetectedDataKind;
  value: string;
}

/**
 * Detects common contact and reference data in a clipboard string.
 * Detection is local and does not transmit or store extracted values separately.
 */
export function detectDataTypes(raw: string): DetectedData[] {
  const text = raw.trim();
  if (!text) return [];
  const found: DetectedData[] = [];
  const addMatches = (kind: DetectedDataKind, regex: RegExp) => {
    for (const match of text.matchAll(regex)) {
      const value = (match[0] ?? '').trim();
      if (value && !found.some((item) => item.kind === kind && item.value === value)) {
        found.push({kind, value});
      }
    }
  };

  addMatches('Correo', /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi);
  addMatches('Enlace', /(?:https?:\/\/|www\.)[^\s<>()]+/gi);
  addMatches('RUT', /\b\d{1,2}(?:\.\d{3}){2}-[\dkK]\b|\b\d{7,8}-[\dkK]\b/gi);
  addMatches('Teléfono', /(?:\+?56\s?)?9\s?\d{4}\s?\d{4}\b|(?:\+?56\s?)?[2-9]\s?\d{3}\s?\d{4}\b/g);
  addMatches('Monto', /(?:\$\s?\d{1,3}(?:\.\d{3})+|\$\s?\d{3,})(?:,\d{1,2})?/g);
  if (found.length === 0 && /^\d[\d\s.-]{2,}$/.test(text) && text.replace(/\D/g, '').length >= 4) {
    found.push({kind: 'Código numérico', value: text});
  }
  return found.slice(0, 8);
}
