import { describe, it, expect } from 'vitest';
import { borradorDeResena, type ResenaCrudo } from '../../src/server/lib/borrador-resena';
import type { Genre, Platform } from '../../src/db/schema';
import type { ReviewDetail } from '../../src/db/repos/reviews';

/**
 * El borrador con el que vuelve el editor de reseñas cuando el servidor lo
 * rechaza. Lo que importa: que no se pierda nada de lo escrito, que lo que no
 * existe no se invente, y que el cuerpo salga saneado.
 */
const CRUDO: ResenaCrudo = {
  titleEs: 'Título escrito',
  otherTitles: ['Otro'],
  contentType: 'SERIES',
  categoryId: null,
  year: 2020,
  yearEnd: null,
  yearOngoing: true,
  seasons: 3,
  durationMin: null,
  episodes: null,
  volumes: null,
  ratingHalf: 15,
  bodyHtml: '<p>Cuerpo</p><script>alert(1)</script>',
  hasSpoilers: true,
  status: 'PUBLISHED',
  commentsMode: 'OPEN',
  coverKey: null,
  genreIds: ['g1', 'no-existe'],
  platforms: [
    { platformId: 'p1', url: 'https://example.org', availability: 'RENT' },
    { platformId: 'no-existe', url: '', availability: 'OTHER' },
  ],
};

const CATALOGO = {
  genres: [{ id: 'g1', slug: 'drama', name: 'Drama' }] as Genre[],
  platforms: [{ id: 'p1', slug: 'filmin', name: 'Filmin', kind: 'STREAMING', color: null }] as Platform[],
};

describe('borrador de una reseña rechazada', () => {
  it('conserva lo escrito y sanea el cuerpo', () => {
    const borrador = borradorDeResena(CRUDO, null, CATALOGO);
    expect(borrador.titleEs).toBe('Título escrito');
    expect(borrador.contentType).toBe('SERIES');
    expect(borrador.yearOngoing).toBe(1);
    expect(borrador.seasons).toBe(3);
    expect(borrador.status).toBe('PUBLISHED');
    expect(borrador.hasSpoilers).toBe(1);
    expect(borrador.bodyHtml).toContain('Cuerpo');
    expect(borrador.bodyHtml).not.toContain('<script');
  });

  it('géneros y plataformas que ya no existen se quedan fuera', () => {
    const borrador = borradorDeResena(CRUDO, null, CATALOGO);
    expect(borrador.genres.map((g) => g.id)).toEqual(['g1']);
    expect(borrador.platforms).toHaveLength(1);
    expect(borrador.platforms[0]).toMatchObject({ platformId: 'p1', name: 'Filmin', url: 'https://example.org', availability: 'RENT' });
  });

  it('lo que tiene que ser de una lista y no lo es vuelve a su valor por omisión', () => {
    const raro = borradorDeResena(
      { ...CRUDO, contentType: 'INVENTADO', status: 'BORRADO', commentsMode: 'TODOS', ratingHalf: 99 },
      null,
      CATALOGO,
    );
    expect(raro.contentType).toBe('BOOK');
    expect(raro.status).toBe('DRAFT');
    expect(raro.commentsMode).toBe('INHERIT');
    // La nota fuera de rango se acota para pintar el control; el error lo
    // dice el campo, aquí sólo se trata de no romper el editor.
    expect(raro.ratingHalf).toBe(20);
  });

  it('en una edición mantiene lo que el formulario no lleva', () => {
    const guardada = { id: 'r1', slug: 'guardada', publishedAt: 123, createdAt: 100, updatedAt: 110, commentCount: 4, contentType: 'MOVIE', coverKey: 'reviews/covers/a.webp', coverWidth: 600, coverHeight: 900 } as ReviewDetail;
    const borrador = borradorDeResena({ ...CRUDO, slug: undefined, coverKey: 'reviews/covers/a.webp' }, guardada, CATALOGO);
    expect(borrador).toMatchObject({ id: 'r1', slug: 'guardada', publishedAt: 123, commentCount: 4, coverWidth: 600, coverHeight: 900 });

    // Con otra portada, las dimensiones de la vieja no valen.
    const otra = borradorDeResena({ ...CRUDO, coverKey: 'reviews/covers/b.webp' }, guardada, CATALOGO);
    expect(otra.coverWidth).toBeNull();
  });
});
