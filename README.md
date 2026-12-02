# WASTOS

App para el celu que carga gastos, cuotas, ingresos y pagos de fijos directo en la planilla "Hoja de vida" de Google.
Funciona sin Apps Script: es una página web que se instala como app y habla con la planilla usando tu cuenta de Google.

## Configuración (una sola vez, desde la compu, unos 15 minutos)

### 1. Subir la app a GitHub
1. Entrá a https://github.com y creá una cuenta si no tenés.
2. Arriba a la derecha: **+ → New repository**. Nombre: `mis-finanzas`. Dejalo en **Public** y tocá **Create repository**.
3. En la pantalla del repo vacío tocá **uploading an existing file**.
4. Descomprimí el zip y arrastrá **todo el contenido** (los archivos y la carpeta `icons`). Tocá **Commit changes**.
5. En el repo: **Settings → Pages**. En *Branch* elegí `main` y `/ (root)`, y tocá **Save**.
6. Al minuto aparece arriba la dirección, del estilo `https://TU-USUARIO.github.io/mis-finanzas/`. Anotala.

### 2. Darle permiso a la app para usar tu planilla (Google Cloud)
1. Entrá a https://console.cloud.google.com con la misma cuenta de Google de la planilla.
2. Arriba, en el selector de proyectos: **Proyecto nuevo** → nombre `WASTOS` → **Crear**. Asegurate de tenerlo seleccionado.
3. Buscá **Google Sheets API** en la barra de arriba → **Habilitar**.
4. Menú → **APIs y servicios → Pantalla de consentimiento de OAuth** (o "Google Auth Platform"):
   - Nombre de la app: `WASTOS`. Email de asistencia: el tuyo.
   - Tipo de usuario / público: **Externo**.
   - En **Usuarios de prueba** (Público → Test users) agregá **tu propio email**.
   - Dejala en modo **Prueba (Testing)**. No hace falta publicarla.
5. Menú → **APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo: **Aplicación web**.
   - **Orígenes autorizados de JavaScript**: `https://TU-USUARIO.github.io` (sin `/mis-finanzas` y sin barra al final).
   - Crear. Copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`).

### 3. Pegar el ID en la app
1. En GitHub abrí el archivo `config.js` → el lápiz ✏️ para editar.
2. Reemplazá `PEGAR_ACA_EL_CLIENT_ID.apps.googleusercontent.com` por el ID que copiaste (entre las comillas).
3. **Commit changes**. En 1 o 2 minutos ya está.

### 4. Instalarla en el celu
1. Abrí la dirección de GitHub Pages en **Chrome** del celu.
2. Tocá **Entrar con Google** y elegí tu cuenta.
   Va a aparecer "Google no verificó esta app": es normal porque la app es tuya. Tocá **Continuar** (o *Configuración avanzada → Ir a WASTOS*) y aceptá el permiso de planillas.
3. Menú ⋮ de Chrome → **Agregar a la pantalla principal → Instalar**. Queda el chanchito como ícono y se abre en pantalla completa, sin la barra del navegador.

## Cosas para saber
- **La sesión de Google dura una hora.** Cuando vence, la app te muestra el botón "Entrar con Google" y con un toque seguís.
- **Seguridad:** el repo es público pero solo contiene el código, el ID de la planilla y el ID de cliente, que no son secretos. Nadie puede ver ni tocar la planilla sin entrar con una cuenta que tenga permiso sobre ella, y la app solo deja entrar a los usuarios de prueba que cargaste (vos).
- **Mejoras:** se reemplazan los archivos en GitHub y la app se actualiza sola la próxima vez que la abrís (a veces hace falta cerrarla y abrirla dos veces).
- La planilla sigue funcionando igual: podés seguir viéndola y editándola en Google Sheets.

## Archivos
- `index.html`: la app (pantallas y diseño).
- `sheets.js`: la conexión con la planilla (cargar gastos, cuotas, ingresos, pagos, fijos, año nuevo).
- `config.js`: el ID de cliente de Google y el ID de la planilla.
- `manifest.webmanifest`, `sw.js`, `icons/`: lo que hace que se instale como app con el ícono de los billetes.
