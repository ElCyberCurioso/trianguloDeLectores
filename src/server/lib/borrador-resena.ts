import type { Genre, Platform } from '../../db/schema';
import type { ReviewDetail, ReviewPlatformView } from '../../db/repos/reviews';
import { AVAILABILITY, CONTENT_TYPES, MAX_SCORE_HALF, type Availability, type ContentType } from '../../types/domain';
import { sanitizeHtml } from './sanitize';

/**
 * Lo que llegó en el formulario de una reseña, **antes** de validarlo.
 *
 * Es el mismo objeto que se le pasa a Zod. Cuando la validación falla es lo
 * único que queda de lo que se escribió, y por eso se guarda en vez de tirarse.
 */
export interface ResenaCrudo {
  titleEs: string;
  titleOriginal?: string;
  otherTitles: string[];
  contentType?: string;
  categoryId: string | null;
  year: number | null;
  yearEnd: number | null;
  yearOngoing: boolean;
  seasons: number | null;
  creator?: string;
  country?: string;
  durationMin: number | null;
  episodes: number | null;
  volumes: number | null;
  ratingHalf: number;
  summary?: string;
  bodyHtml: string;
  hasSpoilers: boolean;
  status: string;
  commentsMode: string;
  coverKey: string | null;
  coverAlt?: string;
  seoTitle?: string;
  seoDescription?: string;
  slug?: string;
  genreIds: string[];
  platforms: { platformId: string; url: string; availability: string; note?: string }[];
}

const MODOS_COMENTARIOS = ['INHERIT', 'OPEN', 'AUTH', 'CLOSED'] as const;

const de = <T extends string>(lista: readonly T[], valor: string | undefined, porOmision: T): T =>
  lista.includes(valor as T) ? (valor as T) : porOmision;

/**
 * La reseña tal como se escribió, para devolver el editor con todo dentro
 * cuando el servidor rechaza el formulario.
 *
 * Antes el alta volvía con el editor **vacío** y la edición con **la versión
 * guardada**: un campo mal y se perdía la reseña entera, cuerpo incluido. Lo
 * mismo que ya hacía el formulario de pendientes con `borradorDe()`.
 *
 * Parte de la reseña guardada —en el alta, de una vacía— para lo que el
 * formulario no lleva: el id, la fecha de publicación, las dimensiones de la
 * portada. Encima va lo enviado. Lo que tiene que ser de una lista cerrada y no
 * lo es se queda en su valor por omisión: el error ya lo señala el campo, y
 * aquí sólo se trata de no perder lo escrito.
 *
 * **El cuerpo se sanea antes de volver al editor**, que lo pinta con `raw()`.
 * Viene de quien administra, pero la regla es la de siempre: ningún HTML de
 * usuario se pinta sin pasar por `sanitize.ts`.
 */
export function borradorDeResena(
  crudo: ResenaCrudo,
  guardada: ReviewDetail | null,
  catalogo: { genres: Genre[]; platforms: Platform[] },
): ReviewDetail {
  const generos = new Map(catalogo.genres.map((g) => [g.id, g]));
  const plataformas = new Map(catalogo.platforms.map((p) => [p.id, p]));

  const platforms: ReviewPlatformView[] = crudo.platforms.flatMap((fila, i) => {
    const plataforma = plataformas.get(fila.platformId);
    if (!plataforma) return [];
    return [{
      id: `borrador-${i}`,
      platformId: plataforma.id,
      name: plataforma.name,
      slug: plataforma.slug,
      kind: plataforma.kind,
      color: plataforma.color,
      url: fila.url || null,
      availability: de<Availability>(AVAILABILITY, fila.availability, 'OTHER'),
      note: fila.note ?? null,
    }];
  });

  return {
    // Lo que no viaja en el formulario.
    id: guardada?.id ?? '',
    publishedAt: guardada?.publishedAt ?? null,
    updatedAt: guardada?.updatedAt ?? 0,
    createdAt: guardada?.createdAt ?? 0,
    commentCount: guardada?.commentCount ?? 0,
    coverWidth: crudo.coverKey && crudo.coverKey === guardada?.coverKey ? guardada.coverWidth : null,
    coverHeight: crudo.coverKey && crudo.coverKey === guardada?.coverKey ? guardada.coverHeight : null,
    categoryName: null,
    categorySlug: null,

    // Lo que se escribió.
    slug: crudo.slug ?? guardada?.slug ?? '',
    titleEs: crudo.titleEs,
    titleOriginal: crudo.titleOriginal ?? null,
    otherTitles: crudo.otherTitles,
    contentType: de<ContentType>(CONTENT_TYPES, crudo.contentType, guardada?.contentType ?? CONTENT_TYPES[0]),
    categoryId: crudo.categoryId,
    year: crudo.year,
    yearEnd: crudo.yearEnd,
    yearOngoing: crudo.yearOngoing ? 1 : 0,
    seasons: crudo.seasons,
    creator: crudo.creator ?? null,
    country: crudo.country ?? null,
    durationMin: crudo.durationMin,
    episodes: crudo.episodes,
    volumes: crudo.volumes,
    ratingHalf: Math.max(0, Math.min(MAX_SCORE_HALF, Math.round(Number.isFinite(crudo.ratingHalf) ? crudo.ratingHalf : 0))),
    summary: crudo.summary ?? null,
    bodyHtml: sanitizeHtml(crudo.bodyHtml),
    hasSpoilers: crudo.hasSpoilers ? 1 : 0,
    status: crudo.status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT',
    commentsMode: de(MODOS_COMENTARIOS, crudo.commentsMode, 'INHERIT'),
    coverKey: crudo.coverKey,
    coverAlt: crudo.coverAlt ?? null,
    seoTitle: crudo.seoTitle ?? null,
    seoDescription: crudo.seoDescription ?? null,
    genres: crudo.genreIds.flatMap((id) => {
      const genero = generos.get(id);
      return genero ? [{ id: genero.id, slug: genero.slug, name: genero.name }] : [];
    }),
    platforms,
  };
}
