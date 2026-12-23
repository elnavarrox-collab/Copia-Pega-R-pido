import React from 'react';

interface RichTextSpanProps {
  text: string;
  activeClientName: string;
  className?: string;
}

/**
 * Safely renders inline formatting (**negrita**, __subrayado__, ==resaltado==)
 * and visually previews {nombre} resolved with the active client name.
 */
export const RichTextSpan: React.FC<RichTextSpanProps> = ({
  text,
  activeClientName,
  className = '',
}) => {
  const tokenRegex =
    /(\*\*[^*]+\*\*|__[^_]+__|==[^=]+==|\{\s*nombre\s*\})/gi;
  const parts = text.split(tokenRegex);
  const cleanName = activeClientName.trim();

  return (
    <span className={className}>
      {parts.map((part, idx) => {
        if (!part) return null;
        if (/^\{\s*nombre\s*\}$/i.test(part)) {
          if (cleanName) {
            return (
              <span
                key={idx}
                className="font-semibold text-blue-700 underline decoration-blue-300 underline-offset-2"
              >
                {cleanName}
              </span>
            );
          }
          return (
            <span
              key={idx}
              className="font-mono text-[11px] font-medium text-blue-700 underline decoration-dashed underline-offset-2"
            >
              {'{nombre}'}
            </span>
          );
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-slate-900">
              {part.slice(2, -2)}
            </strong>
          );
        }
        if (part.startsWith('__') && part.endsWith('__') && part.length > 4) {
          return (
            <span
              key={idx}
              className="underline decoration-slate-600 underline-offset-2"
            >
              {part.slice(2, -2)}
            </span>
          );
        }
        if (part.startsWith('==') && part.endsWith('==') && part.length > 4) {
          return (
            <mark
              key={idx}
              className="rounded-[3px] bg-amber-200/80 px-0.5 text-slate-900"
            >
              {part.slice(2, -2)}
            </mark>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </span>
  );
};
