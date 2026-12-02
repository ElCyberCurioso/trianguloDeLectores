import type { LibraryRecord } from '../../db/repos/library';
import { LIBRARY_STATUSES } from '../../validation/schemas';
import { isSafeBookCoverKey } from './books';
import * as F from './form';

/**
 * El formulario de un libro, de ida y de vuelta.
 *
 * Ida: los campos tal cual llegan, listos para Zod (`leerFormularioLibro`).
 * Vuelta: cuando Zod los rechaza, el formulario vuelve **con lo escrito**
 * (`borradorDeLibro`) y diciendo qué campo falla (`avisoDeCampos`). Antes el
 * alta volvía vacía y la edición acababa en una página de error: un año mal
 * puesto costaba la ficha entera. Es el mismo arreglo que `borradorDeResena`
 * para las reseñas.
 */
export function leerFormularioLibro(body: F.ParsedBody) {
  return {
    isbn13: F.strOrEmpty(body, 'isbn13', 20),
    isbn10: F.strOrEmpty(body, 'isbn10', 20),
    title: F.strOrEmpty(body, 'title', 300),
    subtitle: F.strOrEmpty(body, 'subtitle', 300),
    authors: F.strOrEmpty(body, 'authors', 300),
    publisher: F.strOrEmpty(body, 'publisher', 200),
    publishedYear: F.str(body, 'publishedYear', 10) || undefined,
    pageCount: F.str(body, 'pageCount', 10) || undefined,
    language: F.strOrEmpty(body, 'language', 20),
    location: F.strOrEmpty(body, 'location', 120),
    status: F.strOrEmpty(body, 'status', 20) || 'OWNED',
    rating: F.str(body, 'rating', 4) || undefined,
    notes: F.strOrEmpty(body, 'notes', 4000),
    coverKey: F.strOrEmpty(body, 'coverKey', 120),
    coverUrl: F.strOrEmpty(body, 'coverUrl', 500),
    lentTo: F.strOrEmpty(body, 'lentTo', 120),
    lentAt: F.strOrEmpty(body, 'lentAt', 10),
  };
}

export type LibroCrudo = ReturnType<typeof leerFormularioLibro>;

const texto = (valor: string | undefined): string | null => {
  const limpio = valor?.trim();
  return limpio ? limpio : null;
};

/** Un número aunque esté fuera de rango: se devuelve para corregirlo, no para guardarlo. */
const numero = (valor: string | undefined): number | null => {
  if (!valor?.trim()) return null;
  const n = Number(valor);
  return Number.isFinite(n) ? Math.trunc(n) : null;
};

/**
 * Lo enviado, con la forma de una ficha, para volver a pintar el formulario.
 *
 * [base] es el libro guardado cuando se está editando: de ahí salen el id y lo
 * que el formulario no lleva. Lo que no se puede volver a pintar se queda en
 * blanco: una fecha mal escrita, un estado que no existe. **La portada sólo se
 * conserva si es una clave nuestra**: va de vuelta a un campo oculto y de ahí a
 * una URL, y no puede ser una que haya escrito quien envía.
 */
export function borradorDeLibro(crudo: LibroCrudo, base: LibraryRecord | null): LibraryRecord {
  const estado = (LIBRARY_STATUSES as readonly string[]).includes(crudo.status)
    ? (crudo.status as LibraryRecord['status'])
    : (base?.status ?? 'OWNED');
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(crudo.lentAt) ? Date.parse(`${crudo.lentAt}T00:00:00Z`) : NaN;
  const portada = texto(crudo.coverKey);

  return {
    id: base?.id ?? '',
    isbn13: texto(crudo.isbn13),
    isbn10: texto(crudo.isbn10),
    title: crudo.title.trim(),
    subtitle: texto(crudo.subtitle),
    authors: texto(crudo.authors),
    publisher: texto(crudo.publisher),
    publishedYear: numero(crudo.publishedYear),
    pageCount: numero(crudo.pageCount),
    language: texto(crudo.language),
    coverKey: portada && isSafeBookCoverKey(portada) ? portada : null,
    location: texto(crudo.location),
    status: estado,
    rating: numero(crudo.rating),
    notes: texto(crudo.notes),
    lentTo: texto(crudo.lentTo),
    lentAt: Number.isFinite(dia) ? dia : null,
    source: base?.source ?? 'MANUAL',
    createdAt: base?.createdAt ?? 0,
    updatedAt: base?.updatedAt ?? 0,
  };
}

/**
 * Qué decir de cada campo. Fijo y en castellano, no el mensaje de Zod: ése
 * sale en inglés para casi todo y además cambia de una versión a otra.
 */
const QUE_SE_ESPERA: Record<string, [etiqueta: string, explicacion: string]> = {
  title: ['Título', 'es obligatorio'],
  publishedYear: ['Año', 'tiene que estar entre 1400 y 2200'],
  pageCount: ['Páginas', 'tiene que estar entre 1 y 50.000'],
  rating: ['Nota', 'es un número entero de 0 a 10'],
  lentAt: ['Prestado desde', 'tiene que ser una fecha'],
  status: ['Estado', 'tiene que ser uno de la lista'],
  isbn13: ['ISBN', 'es demasiado largo'],
};

/** Los campos que fallan, en una frase, en el orden del formulario. */
export function avisoDeCampos(errores: Record<string, string>): string {
  const partes = Object.keys(errores).map((campo) => {
    const [etiqueta, explicacion] = QUE_SE_ESPERA[campo] ?? [campo, 'no es válido'];
    return `${etiqueta}: ${explicacion}`;
  });
  return partes.length
    ? `No se ha guardado. ${partes.join('. ')}.`
    : 'No se ha guardado: revisa los campos.';
}
