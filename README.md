# Buzón de quejas inteligente · Thiago Benitez

Un buzón de quejas **sin build, sin npm y sin frameworks**, listo para subir a GitHub y
desplegar en **Cloudflare Pages**.

Cada queja que se envía se clasifica automáticamente con **Workers AI**
(modelo `@cf/meta/llama-3.1-8b-instruct`) en prioridad **alta**, **media** o **baja**,
se guarda en **Cloudflare D1** y aparece en un panel ordenada por prioridad y fecha.

---

## Estructura del proyecto

```

.
├── index.html              → Formulario público (celular primero, en español)terminado

├── panel.html              → Panel de quejas ordenadas por prioridad
├── functions/
│   └── api/
│       └── quejas.js       → Pages Function: GET (listar) + POST (crear)
├── schema.sql              → Tabla `quejas` para D1
└── README.md               → Este archivo

```

Todo es estático + una sola Pages Function. **No hay paso de build.**

---

## Cómo funciona la clasificación

1. **Workers AI** recibe el texto de la queja y responde solo con `alta`, `media` o `baja`.
2. Si el binding `AI` no está configurado, la IA falla o devuelve algo raro,
   entra un **respaldo por palabras clave** (violencia, acoso, urgencia → alta;
   sugerencias, consultas, felicitaciones → baja; el resto → media).
3. La queja se guarda en D1 con la prioridad resultante.

> El campo `clasificacion.origen` en la respuesta del POST indica si se usó
> `"ia"` o `"palabras-clave"`.

---

## Despliegue paso a paso

### 1. Subir el proyecto a GitHub

Creá un repositorio nuevo (público o privado) y subí los 5 archivos
manteniendo la estructura de carpetas:

```bash
git init
git add .
git commit -m "Buzón de quejas inteligente"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/buzon-quejas.git
git push -u origin main
```

> ⚠️ La carpeta `functions/` debe quedar en la **raíz** del repositorio.
> Cloudflare detecta las Pages Functions automáticamente a partir de esa carpeta.

### 2. Crear la base de datos D1

Desde el dashboard: **Workers & Pages → D1 → Create database**,
nombre sugerido `buzon-quejas`.

O por consola con Wrangler:

```
npx wrangler d1 create buzon-quejas
```

### 3. Crear la tabla

**Opción A — consola del dashboard (más fácil):**
D1 → tu base → pestaña **Console** → pegá el contenido de `schema.sql` → **Execute**.

**Opción B — con Wrangler:**

```
npx wrangler d1 execute buzon-quejas --remote --file=./schema.sql
```

### 4. Crear el proyecto en Cloudflare Pages

1. **Workers & Pages → Create → Pages → Connect to Git**.
2. Elegí el repositorio `buzon-quejas`.
3. Configuración de build:

- **Framework preset:** `None`
- **Build command:** *(dejar vacío)*
- **Build output directory:** `/`
4. **Save and Deploy**.

### 5. Conectar los bindings

En el proyecto de Pages: **Settings → Bindings** (o *Functions → Bindings*).

| Tipo | Variable | Valor |
|---|---|---|
| **D1 database** | `DB` | `buzon-quejas` |
| **Workers AI** | `AI` | *(sin valor, solo agregar el binding)* |

> El nombre de la variable **debe ser exactamente `DB`** y `AI`
> (así los lee `functions/api/quejas.js` desde `env`).
> `DB` es obligatorio; `AI` es opcional pero recomendado.

### 6. Redesplegar

Los bindings nuevos se aplican en el próximo deploy:
**Deployments → ⋯ → Retry deployment** (o hacé un `git push` vacío).

Listo: `https://tu-proyecto.pages.dev` sirve el formulario y
`https://tu-proyecto.pages.dev/panel.html` el panel.

---

## Rutas de la API

### `GET /api/quejas`

Devuelve todas las quejas ordenadas por prioridad (alta → media → baja) y
luego por fecha descendente.

```
{
  "ok": true,
  "total": 2,
  "quejas": [
    {
      "id": 7,
      "texto": "Un grupo se burla de un compañero en el recreo.",
      "categoria": "Convivencia",
      "prioridad": "alta",
      "creada": "2026-08-12T15:04:11.000Z"
    },
    {
      "id": 6,
      "texto": "Estaría bueno tener más libros en la biblioteca.",
      "categoria": "Otro",
      "prioridad": "baja",
      "creada": "2026-08-12T14:58:02.000Z"
    }
  ]
}
```

### `POST /api/quejas`

```
{ "texto": "Se rompió una ventana del aula 3 y hay vidrios en el piso.", "categoria": "Infraestructura" }
```

Respuesta `201`:

```
{
  "ok": true,
  "queja": {
    "id": 8,
    "texto": "Se rompió una ventana del aula 3 y hay vidrios en el piso.",
    "categoria": "Infraestructura",
    "prioridad": "alta",
    "creada": "2026-08-12T15:10:44.000Z"
  },
  "clasificacion": { "prioridad": "alta", "origen": "ia" }
}
```

Errores posibles:

| Código | Cuándo |
|---|---|
| `400` | Texto vacío, menor a 5 caracteres, mayor a **500** caracteres o JSON inválido |
| `500` | Falta el binding `DB`, la tabla no existe o falla la escritura |

Si falta `env.DB`, la API responde con un mensaje claro en JSON:

```
{
  "ok": false,
  "error": "Falta el binding D1 con el nombre \"DB\". En Cloudflare Pages andá a Settings → Bindings → D1 database bindings, agregá tu base de datos con el nombre de variable DB y volvé a desplegar."
}
```

---

## Seguridad y detalles

- **Máximo 500 caracteres** por queja, validado en el navegador y en el servidor.
- Todo el contenido se **escapa** al mostrarse (`&`, `<`, `>`, `"`, `'`),
tanto en `panel.html` como en las respuestas generadas por JS.
El texto se guarda tal cual y se escapa al renderizar.
- **No se pide ningún dato personal**: no hay nombre, mail ni IP almacenada.
- La prioridad está restringida por un `CHECK` en la tabla: solo `alta`, `media` o `baja`.
- El panel se refresca solo cada 60 segundos y tiene botón de actualización manual.
- Consultas siempre parametrizadas (`.bind(...)`), sin concatenación de SQL.

---

## Personalización rápida

| Qué cambiar ↕▾ | Dónde ↕▾ |
|---|---|
| −Nombre del dueño | `<title>` y `<header>` en `index.html` y `panel.html` |
| Categorías del formulario | `<select id="categoria">` en `index.html` |
| Colores de prioridad | Variables CSS `--alta`, `--media`, `--baja` en `panel.html` |
| Límite de caracteres | `MAX_TEXTO` en `functions/api/quejas.js` **y** `MAX` en `index.html` |
| Palabras clave del respaldo | `PALABRAS_ALTA` / `PALABRAS_BAJA` en `functions/api/quejas.js` |
| Modelo de IA | Constante `MODELO` en `functions/api/quejas.js` |
⚙

---

## Solución de problemas

| Síntoma | Causa probable |
|---|---|
| `Falta el binding D1 con el nombre "DB"` | No agregaste el binding o lo nombraste distinto. Debe ser `DB`. |
| `no such table: quejas` | No ejecutaste `schema.sql` en la base. |
| Todo sale `media` | El binding `AI` no está activo; el respaldo no encontró palabras clave. |
| `404` en `/api/quejas` | La carpeta `functions/` no está en la raíz del repo o el deploy es anterior a su creación. |
| El panel queda en "Cargando" | Revisá la pestaña Network: el GET debe devolver JSON `200`. |

---

Hecho para **Thiago Benitez**. Sin build, sin npm, sin vueltas.

