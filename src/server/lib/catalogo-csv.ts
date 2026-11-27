import type { LibraryRecord } from '../../db/repos/library';
import { LIBRARY_STATUS_LABELS } from '../../types/domain';

/**
 * El catálogo en papel como CSV, para abrirlo en una hoja de cálculo o
 * llevárselo a otra aplicación.
 *
 * Separado por punto y coma y con BOM: es lo que Excel en castellano abre bien
 * a la primera —con coma lo mete todo en una columna, y sin BOM rompe las
 * tildes—, y LibreOffice y Numbers lo entienden igual.
 *
 * **Lo que empieza por `=`, `+`, `-` o `@` lleva un apóstrofo delante.** Una
 * hoja de cálculo lo tomaría por una fórmula, y un título o una nota pueden
 * llevar cualquier cosa: es la inyección de fórmulas de siempre.
 */
const COLUMNAS: [string, (libro: LibraryRecord) => string | number | null][] = [
  ['Título', (l) => l.title],
  ['Subtítulo', (l) => l.subtitle],
  ['Autores', (l) => l.authors],
  ['Editorial', (l) => l.publisher],
  ['Año', (l) => l.publishedYear],
  ['Páginas', (l) => l.pageCount],
  ['Idioma', (l) => l.language],
  ['ISBN-13', (l) => l.isbn13],
  ['ISBN-10', (l) => l.isbn10],
  ['Dónde está', (l) => l.location],
  ['Estado', (l) => LIBRARY_STATUS_LABELS[l.status] ?? l.status],
  ['Nota', (l) => l.rating],
  ['Prestado a', (l) => l.lentTo],
  ['Prestado desde', (l) => (l.lentAt ? new Date(l.lentAt).toISOString().slice(0, 10) : null)],
  ['Notas', (l) => l.notes],
];

/** La marca de orden de bytes: lo que le dice a Excel que esto es UTF-8. */
const BOM = String.fromCharCode(0xfeff);

function celda(valor: string | number | null): string {
  if (valor === null || valor === undefined) return '';
  let texto = String(valor);
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[;"\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

export function catalogoEnCsv(libros: LibraryRecord[]): string {
  const lineas = [COLUMNAS.map(([titulo]) => titulo).join(';')];
  for (const libro of libros) lineas.push(COLUMNAS.map(([, valor]) => celda(valor(libro))).join(';'));
  return `${BOM}${lineas.join('\r\n')}\r\n`;
}
