import { describe, it, expect } from 'vitest';
import { catalogoEnCsv } from '../../src/server/lib/catalogo-csv';
import type { LibraryRecord } from '../../src/db/repos/library';

const LIBRO: LibraryRecord = {
  id: 'b1', isbn13: '9780000000002', isbn10: null, title: 'Ejemplo', subtitle: null, authors: 'Nombre Apellido',
  publisher: 'Editorial', publishedYear: 1999, pageCount: 320, language: 'es', coverKey: null, location: 'Balda 2',
  status: 'LENT', rating: 8, notes: null, lentTo: 'Persona Ejemplo', lentAt: Date.UTC(2026, 10, 1),
  source: 'MANUAL', addedBy: null, createdAt: 0, updatedAt: 0,
} as LibraryRecord;

describe('catálogo en CSV', () => {
  it('lleva BOM, cabecera y el estado con su nombre', () => {
    const csv = catalogoEnCsv([LIBRO]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [cabecera, fila] = csv.slice(1).split('\r\n');
    expect(cabecera!.split(';')[0]).toBe('Título');
    expect(fila).toContain('Prestado;8;Persona Ejemplo;2026-11-01');
  });

  it('entrecomilla lo que lleva separador, comillas o saltos de línea', () => {
    const csv = catalogoEnCsv([{ ...LIBRO, title: 'Uno; dos', notes: 'Dijo "hola"\ny se fue' }]);
    expect(csv).toContain('"Uno; dos"');
    expect(csv).toContain('"Dijo ""hola""\ny se fue"');
  });

  it('lo que una hoja de cálculo tomaría por fórmula lleva un apóstrofo delante', () => {
    const csv = catalogoEnCsv([{ ...LIBRO, title: '=HYPERLINK("http://example.org")', notes: '+1', authors: '@arroba' }]);
    expect(csv).toContain(`"'=HYPERLINK(""http://example.org"")"`);
    expect(csv).toContain("'+1");
    expect(csv).toContain("'@arroba");
  });
});
