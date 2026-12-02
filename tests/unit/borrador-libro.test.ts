import { describe, it, expect } from 'vitest';
import { avisoDeCampos, borradorDeLibro, leerFormularioLibro } from '../../src/server/lib/borrador-libro';
import type { LibraryRecord } from '../../src/db/repos/library';

const crudo = (campos: Record<string, string>) => leerFormularioLibro(campos);

describe('borrador de un libro rechazado', () => {
  it('devuelve lo escrito, números fuera de rango incluidos', () => {
    const b = borradorDeLibro(crudo({ title: ' Ejemplo ', authors: 'Nombre Apellido', publishedYear: '3000', rating: '8' }), null);
    expect(b.title).toBe('Ejemplo');
    expect(b.authors).toBe('Nombre Apellido');
    expect(b.publishedYear).toBe(3000);
    expect(b.rating).toBe(8);
    expect(b.status).toBe('OWNED');
    expect(b.id).toBe('');
  });

  it('en la edición conserva el id y lo que el formulario no lleva', () => {
    const guardado = { id: 'b1', source: 'OPENLIBRARY', createdAt: 5, updatedAt: 6, status: 'READ' } as LibraryRecord;
    const b = borradorDeLibro(crudo({ title: 'Otro', status: 'NO-EXISTE' }), guardado);
    expect(b.id).toBe('b1');
    expect(b.source).toBe('OPENLIBRARY');
    expect(b.createdAt).toBe(5);
    // Un estado que no existe no se pinta: queda el guardado.
    expect(b.status).toBe('READ');
  });

  it('una portada que no es una clave nuestra no vuelve al formulario', () => {
    expect(borradorDeLibro(crudo({ title: 'x', coverKey: '../../backups/library/x' }), null).coverKey).toBeNull();
    expect(borradorDeLibro(crudo({ title: 'x', coverKey: 'https://example.org/a.jpg' }), null).coverKey).toBeNull();
  });

  it('una fecha mal escrita se queda en blanco y una buena vuelve', () => {
    expect(borradorDeLibro(crudo({ title: 'x', lentAt: '31/12/2026' }), null).lentAt).toBeNull();
    expect(borradorDeLibro(crudo({ title: 'x', lentAt: '2026-11-01' }), null).lentAt).toBe(Date.UTC(2026, 10, 1));
  });
});

describe('aviso de campos', () => {
  it('dice cada campo en castellano', () => {
    expect(avisoDeCampos({ title: 'Too small', publishedYear: 'Too big' })).toBe(
      'No se ha guardado. Título: es obligatorio. Año: tiene que estar entre 1400 y 2200.',
    );
  });

  it('sin detalle, un aviso genérico', () => {
    expect(avisoDeCampos({})).toBe('No se ha guardado: revisa los campos.');
  });
});
