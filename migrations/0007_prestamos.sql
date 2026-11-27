-- ============================================================================
-- A quién está prestado un libro y desde cuándo.
--
-- El estado «prestado» existía, pero no decía a quién ni desde cuándo, que es
-- justo lo que hace falta para pedirlo de vuelta. Dos columnas opcionales, que
-- sólo se rellenan mientras el libro está prestado y se vacían al devolverlo.
-- La fecha va en milisegundos, como el resto de fechas de la base.
--
-- Aditivo: ninguna tabla reconstruida, ninguna columna retirada.
-- ============================================================================

ALTER TABLE library_books ADD COLUMN lent_to TEXT;
ALTER TABLE library_books ADD COLUMN lent_at INTEGER;
