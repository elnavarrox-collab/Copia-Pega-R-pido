# ClipNota

Aplicación para organizar mensajes reutilizables, secuencias de respuesta e historial temporal del portapapeles.

## Desarrollo web

Requisitos: Node.js compatible con Vite 8 y Bun (el repositorio incluye `bun.lock`).

```bash
bun install
bun run dev
```

## Comprobaciones

```bash
bun run lint
bun run build
```

## Estado de plataforma

La versión React/PWA funciona en el navegador y puede instalarse como aplicación web. La captura global del portapapeles, los atajos globales de Windows y una ventana flotante real requieren el host nativo de Windows; no deben confundirse con los eventos de teclado/pegado limitados al navegador.

Los respaldos JSON exportan los datos de notas y configuración. Los archivos binarios guardados en IndexedDB requieren un paquete de respaldo separado para una migración completa.
