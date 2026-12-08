-- ------------------------------------------------------------------
-- Buzón de quejas inteligente · Thiago Benitez
-- Esquema de la base de datos D1
--
-- Ejecutar con Wrangler:
--   npx wrangler d1 execute buzon-quejas --remote --file=./schema.sql
--
-- O pegarlo en la consola SQL del dashboard de Cloudflare D1.
-- ------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS quejas (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  texto     TEXT    NOT NULL,
  categoria TEXT    NOT NULL DEFAULT 'General',
  prioridad TEXT    NOT NULL DEFAULT 'media'
                    CHECK (prioridad IN ('alta', 'media', 'baja')),
  creada    TEXT    NOT NULL DEFAULT (datetime('now'))
);

-- Acelera el listado del panel (orden por prioridad y fecha).
CREATE INDEX IF NOT EXISTS idx_quejas_prioridad_creada
  ON quejas (prioridad, creada DESC);

-- Opcional: una queja de ejemplo para ver el panel funcionando.
-- Descomentá y ejecutá si querés datos de prueba.
--
-- INSERT INTO quejas (texto, categoria, prioridad, creada) VALUES
--   ('Un grupo de compañeros se burla siempre de un chico en el recreo y ya lo hizo llorar dos veces.',
--    'Convivencia', 'alta', datetime('now')),
--   ('La canilla del baño del primer piso pierde agua desde hace semanas.',
--    'Infraestructura', 'media', datetime('now')),
--   ('Estaría bueno tener más libros de ciencia ficción en la biblioteca.',
--    'Otro', 'baja', datetime('now'));
