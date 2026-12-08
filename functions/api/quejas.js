/**
 * Cloudflare Pages Function — /api/quejas
 *
 * GET  → devuelve todas las quejas en JSON, ordenadas por prioridad y fecha.
 * POST → clasifica la queja con Workers AI (alta / media / baja),
 *        con respaldo por palabras clave, y la guarda en D1.
 *
 * Bindings requeridos en Cloudflare Pages (Settings → Bindings):
 *   - DB : D1 Database  (obligatorio)
 *   - AI : Workers AI   (opcional, pero recomendado)
 *
 * Modelo: @cf/meta/llama-3.1-8b-instruct
 */

const MODELO = "@cf/meta/llama-3.1-8b-instruct";
const MAX_TEXTO = 500;
const MAX_CATEGORIA = 60;

const ORDEN_PRIORIDAD = { alta: 0, media: 1, baja: 2 };

/* Palabras clave para el respaldo cuando la IA no está disponible o falla. */
const PALABRAS_ALTA = [
  "urgente", "emergencia", "peligro", "peligroso", "riesgo", "inseguridad",
  "robo", "robó", "robaron", "hurto", "acoso", "acosó", "hostigamiento",
  "abuso", "abusó", "maltrato", "agresión", "agredió", "violencia", "violento",
  "amenaza", "amenazó", "discriminación", "discriminaron", "racismo", "sexismo",
  "humillación", "humilló", "humillaron", "estafa", "fraude", "extorsión",
  "bullying", "golpe", "golpeó", "herido", "herida", "accidente", "incendio",
  "filtró", "hackeo", "hackearon", "suplantación", "graves", "grave", "inaceptable"
];

const PALABRAS_BAJA = [
  "sugerencia", "sugiero", "sugerir", "idea", "mejora", "mejorar", "propuesta",
  "propongo", "consulta", "duda", "pregunta", "felicitación", "felicitar",
  "gracias", "agradezco", "opinión", "recomendación", "recomiendo", "detalle",
  "cosmético", "opcional", "leve", "menor", "por si acaso", "no urgente"
];

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

function errorJson(mensaje, status, extra = {}) {
  return json({ ok: false, error: mensaje, ...extra }, status);
}

/** Normaliza lo que devuelve la IA a "alta" | "media" | "baja" (o null). */
function normalizarPrioridad(valor) {
  const texto = String(valor == null ? "" : valor).toLowerCase();
  const match = texto.match(/\b(alta|media|baja)\b/);
  return match ? match[1] : null;
}

/** Quita acentos y pasa a minúsculas, para comparar palabras clave. */
function normalizarTexto(str) {
  return String(str || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Clasificación de respaldo por palabras clave. */
function clasificarPorPalabras(texto) {
  const limpio = normalizarTexto(texto);

  const golpesAlta = PALABRAS_ALTA.reduce(
    (n, p) => n + (limpio.includes(normalizarTexto(p)) ? 1 : 0),
    0
  );
  const golpesBaja = PALABRAS_BAJA.reduce(
    (n, p) => n + (limpio.includes(normalizarTexto(p)) ? 1 : 0),
    0
  );

  if (golpesAlta > 0 && golpesAlta >= golpesBaja) return "alta";
  if (golpesBaja > 0 && golpesBaja > golpesAlta) return "baja";
  return "media";
}

/* ------------------------------------------------------------------ */
/* Clasificación con Workers AI                                        */
/* ------------------------------------------------------------------ */

async function clasificarConIA(env, texto) {
  /* Si no hay binding AI, no hay nada que intentar. */
  if (!env || !env.AI || typeof env.AI.run !== "function") return null;

  try {
    const respuesta = await env.AI.run(MODELO, {
      messages: [
        {
          role: "system",
          content:
            "Sos un clasificador de quejas de un buzón escolar. " +
            "Leés una queja y respondés ÚNICAMENTE con una de estas tres palabras, en minúsculas y sin ningún otro texto: " +
            "alta, media o baja.\n" +
            "Criterios:\n" +
            "- alta: riesgo para la seguridad o la integridad de las personas, violencia, acoso, discriminación, " +
            "abuso, amenazas, robos, emergencias o situaciones graves que requieren acción inmediata.\n" +
            "- media: problemas que afectan el funcionamiento o la convivencia y deberían resolverse pronto, " +
            "pero sin riesgo inmediato para nadie.\n" +
            "- baja: sugerencias, mejoras, consultas, felicitaciones o detalles menores."
        },
        {
          role: "user",
          content: "Queja: " + texto + "\n\nRespondé solo con una palabra (alta, media o baja):"
        }
      ],
      max_tokens: 8,
      temperature: 0
    });

    const crudo =
      (respuesta && (respuesta.response ?? respuesta.text ?? respuesta.result)) || "";
    return normalizarPrioridad(crudo);
  } catch (err) {
    console.error("Workers AI falló, se usa respaldo por palabras clave:", err);
    return null;
  }
}

/* ------------------------------------------------------------------ */
/* Handlers                                                            */
/* ------------------------------------------------------------------ */

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    }
  });
}

export async function onRequestGet({ env }) {
  if (!env || !env.DB) {
    return errorJson(
      "Falta el binding D1 con el nombre \"DB\". " +
        "En Cloudflare Pages andá a Settings → Bindings → D1 database bindings, " +
        "agregá tu base de datos con el nombre de variable DB y volvé a desplegar.",
      500
    );
  }

  try {
    const { results } = await env.DB.prepare(
      `SELECT id, texto, categoria, prioridad, creada
         FROM quejas
        ORDER BY CASE prioridad
                   WHEN 'alta'  THEN 0
                   WHEN 'media' THEN 1
                   WHEN 'baja'  THEN 2
                   ELSE 3
                 END ASC,
                 creada DESC,
                 id DESC`
    ).all();

    const quejas = (results || []).map((q) => ({
      id: q.id,
      texto: q.texto,
      categoria: q.categoria,
      prioridad: normalizarPrioridad(q.prioridad) || "media",
      creada: q.creada
    }));

    return json({ ok: true, total: quejas.length, quejas });
  } catch (err) {
    console.error("Error en GET /api/quejas:", err);
    return errorJson(
      "No se pudieron leer las quejas de la base de datos. " +
        "¿Ya ejecutaste el schema.sql en tu base D1? Detalle: " +
        (err && err.message ? err.message : "error desconocido"),
      500
    );
  }
}

export async function onRequestPost({ request, env }) {
  if (!env || !env.DB) {
    return errorJson(
      "Falta el binding D1 con el nombre \"DB\". " +
        "En Cloudflare Pages andá a Settings → Bindings → D1 database bindings, " +
        "agregá tu base de datos con el nombre de variable DB y volvé a desplegar.",
      500
    );
  }

  /* --- Leer y validar el cuerpo --- */
  let cuerpo;
  try {
    cuerpo = await request.json();
  } catch {
    return errorJson("El cuerpo de la petición debe ser JSON válido.", 400);
  }

  const texto = typeof cuerpo?.texto === "string" ? cuerpo.texto.trim() : "";
  let categoria = typeof cuerpo?.categoria === "string" ? cuerpo.categoria.trim() : "General";

  if (!texto) {
    return errorJson("El campo \"texto\" es obligatorio y no puede estar vacío.", 400);
  }
  if (texto.length < 5) {
    return errorJson("La queja es demasiado corta: escribí al menos 5 caracteres.", 400);
  }
  if (texto.length > MAX_TEXTO) {
    return errorJson(
      `La queja supera el máximo de ${MAX_TEXTO} caracteres (recibidos: ${texto.length}).`,
      400
    );
  }
  if (!categoria) categoria = "General";
  if (categoria.length > MAX_CATEGORIA) categoria = categoria.slice(0, MAX_CATEGORIA);

  /* --- Clasificar: primero IA, después palabras clave --- */
  let prioridad = await clasificarConIA(env, texto);
  let origen = "ia";

  if (!prioridad) {
    prioridad = clasificarPorPalabras(texto);
    origen = "palabras-clave";
  }

  /* --- Guardar en D1 --- */
  try {
    const creada = new Date().toISOString();

    const resultado = await env.DB.prepare(
      "INSERT INTO quejas (texto, categoria, prioridad, creada) VALUES (?, ?, ?, ?)"
    )
      .bind(texto, categoria, prioridad, creada)
      .run();

    const id =
      (resultado && resultado.meta && resultado.meta.last_row_id != null)
        ? resultado.meta.last_row_id
        : null;

    return json(
      {
        ok: true,
        queja: { id, texto, categoria, prioridad, creada },
        clasificacion: { prioridad, origen }
      },
      201
    );
  } catch (err) {
    console.error("Error en POST /api/quejas:", err);
    return errorJson(
      "No se pudo guardar la queja en la base de datos. " +
        "¿Ya ejecutaste el schema.sql en tu base D1? Detalle: " +
        (err && err.message ? err.message : "error desconocido"),
      500
    );
  }
}
