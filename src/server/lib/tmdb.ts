import type { Bindings } from '../../types/env';
import type { WorkCandidate } from './openlibrary';

/**
 * Fichas de cine, series y anime, vía TMDB.
 *
 * La gemela de `openlibrary.ts` para lo que no se publica en papel. Mismas dos
 * reglas y por los mismos motivos:
 *   - la consulta la hace **el Worker**, así que la CSP sigue con
 *     `connect-src 'self'` y la dirección de quien escribe no llega a un tercero;
 *   - lo que devuelve es una sugerencia, y la ficha se guarda sólo cuando
 *     alguien la elige.
 *
 * A diferencia de Open Library, TMDB **pide clave**. Es opcional: sin ella esto
 * devuelve lista vacía y el buscador sigue sirviendo para libros. Un entorno sin
 * la clave tiene menos ayuda, no un error.
 *
 * TMDB exige atribución en la interfaz de quien use su API; va en el pie del
 * panel, que es donde se usa.
 */

const ORIGIN = 'https://api.themoviedb.org/3';
/** El tamaño que se pide del póster. 780 px de ancho cubre la portada 2:3. */
const IMAGES_ORIGIN = 'https://image.tmdb.org';
const POSTER_SIZE = 'w780';
const TIMEOUT_MS = 6000;
const MAX_CANDIDATES = 5;

/** Qué se busca en TMDB: una película o algo que se emite por episodios. */
export type TmdbKind = 'movie' | 'tv';

interface SearchResult {
  title?: unknown;
  name?: unknown;
  original_title?: unknown;
  original_name?: unknown;
  release_date?: unknown;
  first_air_date?: unknown;
  poster_path?: unknown;
}

const str = (value: unknown): string | null =>
  typeof value === 'string' && value.trim().length ? value.trim() : null;

/** «2019-05-13» -> 2019. Lo que no empiece por cuatro dígitos no vale. */
function year(value: unknown): number | null {
  const texto = str(value);
  const match = texto ? /^(\d{4})/.exec(texto) : null;
  return match ? Number(match[1]) : null;
}

/**
 * Busca por título.
 *
 * `language=es-ES` para que el título llegue en español cuando exista, e
 * `include_adult=false` porque esto es un buscador de fichas, no un catálogo.
 */
export async function searchTitles(
  env: Pick<Bindings, 'TMDB_API_KEY'>,
  query: string,
  kind: TmdbKind,
): Promise<WorkCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  // Sin clave no hay búsqueda, y no es un fallo: se dice con una lista vacía.
  if (!env.TMDB_API_KEY) return [];

  const url = new URL(`${ORIGIN}/search/${kind}`);
  url.searchParams.set('query', q);
  url.searchParams.set('language', 'es-ES');
  url.searchParams.set('include_adult', 'false');
  url.searchParams.set('page', '1');

  let payload: unknown;
  try {
    const response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        // La clave va en la cabecera y no en la query: así no acaba en los logs
        // de nadie ni en el `Referer` de una petición posterior.
        Authorization: `Bearer ${env.TMDB_API_KEY}`,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return [];
    payload = await response.json();
  } catch {
    // Un tercero caído o lento no puede tumbar el editor de reseñas.
    return [];
  }

  const results = (payload as { results?: unknown } | null)?.results;
  if (!Array.isArray(results)) return [];

  return results
    .slice(0, MAX_CANDIDATES)
    .map((raw) => toCandidate(raw as SearchResult, kind))
    .filter((candidate): candidate is WorkCandidate => candidate !== null);
}

function toCandidate(result: SearchResult, kind: TmdbKind): WorkCandidate | null {
  // Una película trae `title` y una serie `name`. Es la misma cosa con dos
  // nombres, y por eso se normaliza aquí y no en quien lo consume.
  const title = kind === 'movie' ? str(result.title) : str(result.name);
  if (!title) return null;

  const original = kind === 'movie' ? str(result.original_title) : str(result.original_name);
  const poster = str(result.poster_path);

  return {
    title,
    // TMDB no da la dirección en la búsqueda —haría falta otra petición por
    // ficha—, así que el campo de autor se deja vacío en vez de inventarlo.
    authors: null,
    year: year(kind === 'movie' ? result.release_date : result.first_air_date),
    coverUrl: poster ? `${IMAGES_ORIGIN}/t/p/${POSTER_SIZE}${poster}` : null,
    isbn13: null,
    // El título original sólo se ofrece si de verdad es otro: repetirlo en los
    // dos campos no aporta nada y hay que borrarlo a mano.
    titleOriginal: original && original !== title ? original : null,
  };
}

/** Sólo se descargan pósteres del dominio de imágenes de TMDB. */
export function isTmdbImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.host === new URL(IMAGES_ORIGIN).host;
  } catch {
    return false;
  }
}

export async function fetchPoster(url: string): Promise<Uint8Array | null> {
  if (!isTmdbImageUrl(url)) return null;
  try {
    const response = await fetch(url, {
      // `'manual'` y no `'error'`: workerd rechaza `'error'` con un TypeError.
      // Ver la regla en CLAUDE.md; costó que ninguna portada se descargara.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status >= 300 && response.status < 400) return null;
    if (!response.ok) return null;
    return new Uint8Array(await response.arrayBuffer());
  } catch {
    return null;
  }
}

/** Lo que TMDB sabe de una obra que se ha encontrado por su identificador de IMDb. */
export interface FichaTmdb {
  titulo: string;
  tituloOriginal: string | null;
  anio: number | null;
  anioFin: number | null;
  enEmision: boolean;
  creador: string | null;
  tipo: 'MOVIE' | 'SERIES' | 'ANIME';
  temporadas: number | null;
  portadaUrl: string | null;
}

/** El género «Animación» de TMDB, igual en películas y en series. */
const GENERO_ANIMACION = 16;

/** Series que todavía se emiten o se están rodando: su periodo sigue abierto. */
const EN_EMISION = new Set(['Returning Series', 'In Production', 'Planned']);

async function pedirTmdb(env: Pick<Bindings, 'TMDB_API_KEY'>, url: URL): Promise<unknown | 'no_disponible' | null> {
  try {
    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json', Authorization: `Bearer ${env.TMDB_API_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 404) return null;
    if (!response.ok) return 'no_disponible';
    return await response.json();
  } catch {
    return 'no_disponible';
  }
}

const nombres = (lista: unknown): string[] =>
  Array.isArray(lista)
    ? lista.map((p) => str((p as { name?: unknown } | null)?.name)).filter((n): n is string => n !== null)
    : [];

/**
 * La ficha de una película o una serie a partir de su identificador de IMDb.
 *
 * Dos peticiones: `find` traduce el `tt…` al identificador de TMDB y dice si es
 * película o serie, y la ficha completa trae lo que `find` no da —la dirección
 * de una película, la creación, las temporadas y el final de una serie—. Si la
 * segunda falla, se rellena con lo de la primera: mejor una ficha con menos
 * campos que ninguna.
 *
 * Devuelve nulo si TMDB no conoce ese identificador, y `'no_disponible'` si no
 * ha podido contestar: son dos cosas distintas para quien pegó el enlace.
 */
export async function fichaPorImdb(
  env: Pick<Bindings, 'TMDB_API_KEY'>,
  imdbId: string,
): Promise<FichaTmdb | 'no_disponible' | null> {
  if (!env.TMDB_API_KEY) return 'no_disponible';
  // El identificador acaba en la ruta de la petición: sólo vale con su forma.
  if (!/^tt\d{5,10}$/.test(imdbId)) return null;

  const find = new URL(`${ORIGIN}/find/${imdbId}`);
  find.searchParams.set('external_source', 'imdb_id');
  find.searchParams.set('language', 'es-ES');
  const encontrado = await pedirTmdb(env, find);
  if (encontrado === 'no_disponible' || encontrado === null) return encontrado;

  const respuesta = encontrado as { movie_results?: unknown; tv_results?: unknown };
  const pelicula = Array.isArray(respuesta.movie_results) ? respuesta.movie_results[0] : undefined;
  const serie = Array.isArray(respuesta.tv_results) ? respuesta.tv_results[0] : undefined;
  const base = (pelicula ?? serie) as Record<string, unknown> | undefined;
  if (!base || typeof base.id !== 'number') return null;
  const esSerie = !pelicula;

  const detalle = new URL(`${ORIGIN}/${esSerie ? 'tv' : 'movie'}/${base.id}`);
  detalle.searchParams.set('language', 'es-ES');
  if (!esSerie) detalle.searchParams.set('append_to_response', 'credits');
  const completo = await pedirTmdb(env, detalle);
  const ficha = { ...base, ...(completo && completo !== 'no_disponible' ? (completo as Record<string, unknown>) : {}) };

  const titulo = esSerie ? str(ficha.name) : str(ficha.title);
  if (!titulo) return null;
  const original = esSerie ? str(ficha.original_name) : str(ficha.original_title);
  const poster = str(ficha.poster_path);

  const generos = [
    ...(Array.isArray(ficha.genre_ids) ? ficha.genre_ids : []),
    ...(Array.isArray(ficha.genres) ? ficha.genres.map((g) => (g as { id?: unknown } | null)?.id) : []),
  ];
  const japonesa = ficha.original_language === 'ja'
    || (Array.isArray(ficha.origin_country) && ficha.origin_country.includes('JP'));
  const tipo = !esSerie ? 'MOVIE' : generos.includes(GENERO_ANIMACION) && japonesa ? 'ANIME' : 'SERIES';

  const direccion = !esSerie
    ? nombres(((ficha.credits as { crew?: unknown } | undefined)?.crew as unknown[] | undefined)
      ?.filter((p) => (p as { job?: unknown } | null)?.job === 'Director'))
    : nombres(ficha.created_by);

  const enEmision = esSerie && EN_EMISION.has(String(ficha.status ?? ''));
  const temporadas = esSerie && typeof ficha.number_of_seasons === 'number' && ficha.number_of_seasons > 0
    ? ficha.number_of_seasons
    : null;

  return {
    titulo,
    tituloOriginal: original && original !== titulo ? original : null,
    anio: year(esSerie ? ficha.first_air_date : ficha.release_date),
    anioFin: esSerie && !enEmision ? year(ficha.last_air_date) : null,
    enEmision,
    creador: direccion.length ? [...new Set(direccion)].join(', ') : null,
    tipo,
    temporadas,
    portadaUrl: poster ? `${IMAGES_ORIGIN}/t/p/${POSTER_SIZE}${poster}` : null,
  };
}
