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

## Aplicación nativa de Windows

El repositorio incluye un host WPF/.NET 10 con WebView2 en `windows/ClipNota.Desktop`.
Compila primero la interfaz web y después el host:

```bash
bun install
bun run build
dotnet build windows/ClipNota.Desktop/ClipNota.Desktop.csproj --configuration Release
```

La ventana permanece sobre otras aplicaciones y se puede mostrar u ocultar con `Ctrl+Shift+Espacio`. El botón de minimizar la envía a la barra de tareas; el mismo atajo global permite volver a mostrarla.
La captura global del portapapeles está desactivada inicialmente y exige confirmación al activarla desde el botón «Captura» de ClipNota. Mientras esté activa, el host registra texto copiado desde otras aplicaciones y lo envía al historial local; por eso no conviene copiar contraseñas, códigos privados ni datos sensibles durante su uso. Al hacer clic en una burbuja de nota, el host copia su texto al portapapeles y envía Ctrl+V a la última ventana externa que tenía el foco. ClipNota se oculta durante el pegado para devolver el foco al programa de destino. Esta acción depende de que Windows permita activar esa ventana y de que exista un destino externo válido; si no se puede pegar, el texto queda copiado para pegarlo manualmente con Ctrl+V.

## Estado de plataforma

La versión React/PWA funciona en el navegador y puede instalarse como aplicación web. La captura global del portapapeles, los atajos globales de Windows y una ventana flotante real requieren el host nativo de Windows; no deben confundirse con los eventos de teclado/pegado limitados al navegador.

El botón «Respaldo completo» exporta las notas, carpetas, etiquetas, historial y archivos binarios de IndexedDB en un único JSON. La importación de un respaldo completo reemplaza los datos actuales, incluidos los archivos guardados; guarda una copia antes de importar. Los respaldos JSON antiguos que solo contienen notas siguen siendo compatibles, pero no restauran adjuntos.


## Diseño adaptable de la interfaz
La interfaz usa contenedores y puntos de quiebre basados en el ancho real de la ventana. Al reducir el espacio, oculta los paneles laterales permanentes y los ofrece como accesos/drawers, reorganiza la barra superior y el buscador, y ajusta las cuadrículas de notas y archivos. Las tarjetas y los diálogos limitan desbordamientos y mantienen sus propias áreas de desplazamiento. El host Windows permite reducir la ventana hasta 420 × 360 píxeles; por debajo de ese tamaño Windows conserva el límite mínimo para evitar una interfaz demasiado comprimida. La adaptación visual está cubierta por CSS responsive, pero debe validarse manualmente en diferentes tamaños y escalas de Windows antes de considerarla completamente probada.