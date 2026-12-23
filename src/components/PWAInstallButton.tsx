import React, {useState} from 'react';
import {Download, Monitor, WifiOff, X} from 'lucide-react';
import {useOnlineStatus, usePWAInstall} from '../hooks/usePWA';

export const PWAInstallButton: React.FC = () => {
  const {isInstallable, isInstalled, isIOS, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
      >
        <Download className="h-3 w-3" />
        <span>Instalar</span>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setShowGuide(true)}
        className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
      >
        <Monitor className="h-3 w-3" />
        <span>Instalar</span>
      </button>

      {showGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/35 p-4 backdrop-blur-[1px]">
          <div className="animate-panel-in w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-semibold text-slate-900">
                {isIOS
                  ? 'Instalar ClipNota en iPhone o iPad'
                  : 'Instalar ClipNota en Windows / escritorio'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Cerrar guía"
                className="rounded-md p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-3 space-y-2 text-xs leading-relaxed text-slate-600">
                <li>1. Toca el botón <strong>Compartir</strong> en la barra de Safari.</li>
                <li>2. Selecciona <strong>Agregar a pantalla de inicio</strong>.</li>
                <li>3. Confirma para abrir ClipNota como aplicación offline.</li>
              </ol>
            ) : (
              <div className="mt-3 space-y-2.5 text-xs leading-relaxed text-slate-600">
                <p>
                  Sin líneas de comandos ni instaladores externos, puedes dejar ClipNota fijada como ventana independiente en Windows (con ícono en escritorio y barra de tareas):
                </p>
                <ol className="space-y-1.5 pl-1">
                  <li>
                    <strong>En Google Chrome:</strong> abre el icono de instalar en la barra de direcciones o menú ⋮ → <em>Enviar, guardar y compartir</em> → <em>Instalar página como app</em>.
                  </li>
                  <li>
                    <strong>En Microsoft Edge:</strong> menú ⋯ → <em>Aplicaciones</em> → <em>Instalar este sitio como una aplicación</em>.
                  </li>
                </ol>
                <p className="rounded-lg bg-slate-50 p-2.5 text-[11px] text-slate-500">
                  Tus notas, carpetas, historial, PDF, imágenes y audios quedan guardados en este equipo y funcionan offline al instante.
                </p>
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-4 w-full rounded-lg bg-slate-900 py-2 text-xs font-medium text-white transition-colors hover:bg-slate-800"
            >
              Entendido
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 shadow-sm"
    >
      <WifiOff className="h-3.5 w-3.5 text-amber-700" />
      <span>Modo offline — Tus datos locales están disponibles</span>
    </div>
  );
};
