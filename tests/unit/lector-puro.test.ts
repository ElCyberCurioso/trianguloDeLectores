import { describe, it, expect } from 'vitest';
import { normalizar, urlSegura, notasEnMarkdown } from '../../src/client/lector-puro';

/**
 * Lo puro del lector web: lo mismo que ya está probado en el teléfono, porque
 * las dos aplicaciones tienen que buscar, abrir enlaces y exportar igual.
 */
describe('lector web: lo que no depende del navegador', () => {
  it('busca sin tildes, sin mayúsculas y con las ligaduras deshechas', () => {
    expect(normalizar('Árbol')).toBe('arbol');
    expect(normalizar('NIÑO')).toBe('nino');
    expect(normalizar('ﬁn')).toBe('fin');
    expect(normalizar('  la \n casa ')).toBe('la casa');
  });

  it('sólo abre web y correo', () => {
    expect(urlSegura('https://example.org/a')).toBe('https://example.org/a');
    expect(urlSegura('mailto:alguien@example.org')).toBe('mailto:alguien@example.org');
    expect(urlSegura('javascript:alert(1)')).toBeNull();
    expect(urlSegura('intent://x#Intent;end')).toBeNull();
    expect(urlSegura('file:///etc/passwd')).toBeNull();
    expect(urlSegura('https://example.org/ otra')).toBeNull();
    expect(urlSegura('https:')).toBeNull();
    expect(urlSegura(null)).toBeNull();
  });

  it('exporta como el teléfono: por página, con las citas en cada renglón', () => {
    const texto = notasEnMarkdown('Rayuela', [
      { page: 12, kind: 'NOTE', quote: null, body: 'Volver aquí' },
      { page: 3, kind: 'HIGHLIGHT', quote: 'uno\ndos', body: null },
      { page: 5, kind: 'HIGHLIGHT', quote: null, body: null },
    ]);
    expect(texto.startsWith('# Rayuela\n')).toBe(true);
    expect(texto.indexOf('## Página 3')).toBeLessThan(texto.indexOf('## Página 12'));
    expect(texto).toContain('> uno\n> dos');
    expect(texto).toContain('> (zona subrayada, sin texto)');
    expect(texto).toContain('## Página 12\n\nVolver aquí');
  });
});
