import type { Bindings } from '../../types/env';
import type { ContentType } from '../../types/domain';
import { fichaPorImdb } from './tmdb';
import { yearRangeToInput } from './year';

/**
 * Rellenar un pendiente a partir del enlace de su ficha en IMDb o FilmAffinity.
 *
 * Es el buscador de fichas visto desde el otro lado: en vez de escribir el
 * título y elegir entre candidatas, se pega la dirección que ya se tenía a mano
 * —la que mandó alguien, la que se abrió en el móvil— y se rellena el
 * formulario. **No se crea nada**: lo que vuelve es una sugerencia que se
 * revisa y se guarda con el botón de siempre.
 *
 * Cada sitio se lee de una manera, y por motivos distintos:
 *
 *   - **FilmAffinity** no tiene API. Se pide su ficha con el agente propio —el
 *     de siempre, sin disfrazarse de navegador— y se leen los cuatro datos que
 *     hacen falta. Una petición por enlace pegado, cuando lo pega quien
 *     administra: lo mismo que haría su navegador al abrirlo. Si algún día lo
 *     cierran, se dice y se escribe a mano.
 *   - **IMDb** no se lee. Bloquea los accesos automáticos y sus condiciones lo
 *     prohíben. Del enlace sólo se saca el identificador `tt…`, y la ficha se
 *     le pide a TMDB, que lo traduce. Sin `TMDB_API_KEY` no hay ficha, y se
 *     dice por qué.
 *
 * La dirección que se visita **la construye el servidor** a partir del
 * identificador; la que se pega sólo sirve para reconocerlo. Así no hay forma de
 * que esto se convierta en una petición a donde diga el cliente.
 */

export type FuenteFicha = 'imdb' | 'filmaffinity';

export type EnlaceReconocido = { fuente: FuenteFicha; id: string };

/** Lo que se lleva al formulario. Todo opcional salvo el título. */
export interface FichaDeEnlace {
  fuente: FuenteFicha;
  /** La dirección canónica de la ficha, para el campo «Enlace». */
  enlace: string;
  titulo: string;
  tituloOriginal: string | null;
  creador: string | null;
  tipo: ContentType;
  /** Ya escrito como lo entiende el campo del formulario: «1999», «2020-2022», «2023-actualidad». */
  periodo: string;
  temporadas: number | null;
  portadaUrl: string | null;
}

export type MotivoSinFicha = 'no_reconocido' | 'sin_clave' | 'no_encontrada' | 'no_disponible';

export type ResultadoFicha = { ok: true; ficha: FichaDeEnlace } | { ok: false; motivo: MotivoSinFicha };

const AGENTE = 'TrianguloDeLectores/1.0 (+https://triangulodelectores.site)';
const TIMEOUT_MS = 8000;
/** Una ficha de FilmAffinity pesa unos 150 kB. Más de esto no es una ficha. */
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const FA_IMAGENES = 'pics.filmaffinity.com';

/**
 * ¿De qué sitio es el enlace y qué ficha es?
 *
 * Lista cerrada de dominios y de formas de ruta. Lo que no encaja es nulo,
 * incluido un enlace de IMDb a una persona o de FilmAffinity a una búsqueda.
 */
export function reconocerEnlace(texto: string): EnlaceReconocido | null {
  let url: URL;
  try {
    url = new URL(texto.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase().replace(/^(?:www|m)\./, '');

  if (host === 'imdb.com') {
    // `/title/tt0068646/`, con o sin idioma delante y con lo que sea detrás.
    const encontrado = /\/title\/(tt\d{5,10})(?:\/|$)/.exec(url.pathname);
    return encontrado ? { fuente: 'imdb', id: encontrado[1]! } : null;
  }
  if (host === 'filmaffinity.com') {
    const encontrado = /\/film(\d{3,9})\.html$/.exec(url.pathname);
    return encontrado ? { fuente: 'filmaffinity', id: encontrado[1]! } : null;
  }
  return null;
}

export function enlaceCanonico(enlace: EnlaceReconocido): string {
  return enlace.fuente === 'imdb'
    ? `https://www.imdb.com/title/${enlace.id}/`
    : `https://www.filmaffinity.com/es/film${enlace.id}.html`;
}

/** Lo que FilmAffinity dice de una ficha, antes de llevarlo al formulario. */
export interface FichaFilmAffinity {
  titulo: string;
  tituloOriginal: string | null;
  anio: number | null;
  directores: string[];
  tipo: ContentType;
  portadaUrl: string | null;
}

const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', ntilde: 'ñ', uuml: 'ü',
  Aacute: 'Á', Eacute: 'É', Iacute: 'Í', Oacute: 'Ó', Uacute: 'Ú', Ntilde: 'Ñ', Uuml: 'Ü',
};

function decodificar(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entera, cuerpo: string) => {
    if (cuerpo[0] === '#') {
      const codigo = cuerpo[1] === 'x' || cuerpo[1] === 'X' ? parseInt(cuerpo.slice(2), 16) : parseInt(cuerpo.slice(1), 10);
      return Number.isFinite(codigo) && codigo > 0 && codigo < 0x110000 ? String.fromCodePoint(codigo) : entera;
    }
    return ENTIDADES[cuerpo] ?? entera;
  });
}

/** Texto de un trozo de HTML: sin etiquetas, sin entidades y con los blancos juntos. */
function texto(html: string | undefined): string {
  if (!html) return '';
  return decodificar(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/** El `<dd>` que sigue al `<dt>` con esa etiqueta, en la tabla de la ficha. */
function definicion(html: string, etiqueta: string): string | undefined {
  const patron = new RegExp(`<dt>\\s*${etiqueta}\\s*</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`, 'i');
  return patron.exec(html)?.[1];
}

/**
 * Lee una ficha de FilmAffinity.
 *
 * Con expresiones acotadas a trozos concretos de la página, no con un
 * analizador de HTML: los tests unitarios corren en Node y `HTMLRewriter` sólo
 * existe en workerd. Si FilmAffinity cambia el marcado, lo que deje de
 * encontrarse sale vacío —y el título, si falta, hace que no haya ficha—, nunca
 * una excepción.
 *
 * El tipo sale de lo que la propia ficha dice: «Serie de TV» o «Miniserie de
 * TV» junto al título es una serie, y una serie de animación japonesa es anime.
 * Una película de animación japonesa sigue siendo película: anime, aquí, es lo
 * que se emite por temporadas.
 */
export function leerFichaFilmAffinity(html: string): FichaFilmAffinity | null {
  const cabecera = /<h1 id="main-title">([\s\S]*?)<\/h1>/.exec(html)?.[1] ?? '';
  const titulo = texto(/<span itemprop="name">([\s\S]*?)<\/span>/.exec(cabecera)?.[1]);
  if (!titulo) return null;

  const etiquetaTipo = texto(/<span class="movie-type">([\s\S]*?)<\/span>/.exec(cabecera)?.[1]);
  // FilmAffinity añade «aka» y títulos alternativos al original en algunas
  // fichas; se queda lo de antes.
  const original = texto(definicion(html, 'Título original')).replace(/\s+aka\b.*$/i, '').trim();
  const anio = /itemprop="datePublished"[^>]*>\s*(\d{4})/.exec(html)?.[1];

  const bloqueDireccion = /<dd class="directors">([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? '';
  const directores = [...bloqueDireccion.matchAll(/itemprop="name">([^<]+)</g)]
    .map((m) => texto(m[1]))
    .filter((nombre, i, todos) => nombre.length > 0 && todos.indexOf(nombre) === i);

  const imagenTag = /<img\b[^>]*\bitemprop="image"[^>]*>/.exec(html)?.[0] ?? '';
  const imagen = /\bsrc="([^"]+)"/.exec(imagenTag)?.[1]
    ?? /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1]
    ?? null;

  const esSerie = /serie/i.test(etiquetaTipo);
  const generos = texto(definicion(html, 'Género'));
  const pais = texto(definicion(html, 'País'));
  const tipo: ContentType = !esSerie ? 'MOVIE' : /animaci[oó]n/i.test(generos) && /jap[oó]n/i.test(pais) ? 'ANIME' : 'SERIES';

  return {
    titulo,
    tituloOriginal: original && original !== titulo ? original : null,
    anio: anio ? Number(anio) : null,
    directores,
    tipo,
    portadaUrl: imagen ? portadaGrande(decodificar(imagen)) : null,
  };
}

/**
 * La versión grande del póster. La ficha enseña la mediana («-mmed»), de 160 px
 * de ancho, que en una portada 2:3 se ve borrosa; FilmAffinity sirve la misma
 * con «-large».
 */
function portadaGrande(url: string): string | null {
  if (!isFilmAffinityImageUrl(url)) return null;
  return url.replace(/-(?:mmed|msmall|small|med|mtiny)\.jpg$/, '-large.jpg');
}

/** Sólo se descargan imágenes del dominio de pósteres de FilmAffinity. */
export function isFilmAffinityImageUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.host === FA_IMAGENES;
  } catch {
    return false;
  }
}

export async function fetchFilmAffinityImage(url: string): Promise<Uint8Array | null> {
  if (!isFilmAffinityImageUrl(url)) return null;
  try {
    const respuesta = await fetch(url, {
      headers: { 'User-Agent': AGENTE },
      // `'manual'` y no `'error'`: workerd rechaza `'error'` con un TypeError.
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (respuesta.status >= 300 && respuesta.status < 400) return null;
    if (!respuesta.ok) return null;
    return new Uint8Array(await respuesta.arrayBuffer());
  } catch {
    return null;
  }
}

/** Lee el cuerpo hasta un techo de bytes; más allá, no es lo que se esperaba. */
async function textoConTecho(respuesta: Response, techo: number): Promise<string | null> {
  if (!respuesta.body) return null;
  const lector = respuesta.body.getReader();
  const trozos: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    total += value.byteLength;
    if (total > techo) {
      await lector.cancel();
      return null;
    }
    trozos.push(value);
  }
  const todo = new Uint8Array(total);
  let desde = 0;
  for (const trozo of trozos) {
    todo.set(trozo, desde);
    desde += trozo.byteLength;
  }
  return new TextDecoder('utf-8').decode(todo);
}

async function fichaDeFilmAffinity(enlace: EnlaceReconocido): Promise<ResultadoFicha> {
  let respuesta: Response;
  try {
    respuesta = await fetch(enlaceCanonico(enlace), {
      headers: { 'User-Agent': AGENTE, Accept: 'text/html', 'Accept-Language': 'es-ES' },
      redirect: 'manual',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return { ok: false, motivo: 'no_disponible' };
  }
  // Una ficha que no existe responde 404; una redirección es que ya no está
  // donde se dice, y no se sigue.
  if (respuesta.status === 404 || (respuesta.status >= 300 && respuesta.status < 400)) {
    return { ok: false, motivo: 'no_encontrada' };
  }
  if (!respuesta.ok) return { ok: false, motivo: 'no_disponible' };

  const html = await textoConTecho(respuesta, MAX_HTML_BYTES).catch(() => null);
  const leida = html ? leerFichaFilmAffinity(html) : null;
  if (!leida) return { ok: false, motivo: 'no_disponible' };

  return {
    ok: true,
    ficha: {
      fuente: 'filmaffinity',
      enlace: enlaceCanonico(enlace),
      titulo: leida.titulo,
      tituloOriginal: leida.tituloOriginal,
      creador: leida.directores.length ? leida.directores.join(', ') : null,
      tipo: leida.tipo,
      periodo: yearRangeToInput({ year: leida.anio, yearEnd: null, yearOngoing: 0 }),
      temporadas: null,
      portadaUrl: leida.portadaUrl,
    },
  };
}

async function fichaDeImdb(env: Pick<Bindings, 'TMDB_API_KEY'>, enlace: EnlaceReconocido): Promise<ResultadoFicha> {
  if (!env.TMDB_API_KEY) return { ok: false, motivo: 'sin_clave' };
  const ficha = await fichaPorImdb(env, enlace.id);
  if (ficha === 'no_disponible') return { ok: false, motivo: 'no_disponible' };
  if (!ficha) return { ok: false, motivo: 'no_encontrada' };

  return {
    ok: true,
    ficha: {
      fuente: 'imdb',
      enlace: enlaceCanonico(enlace),
      titulo: ficha.titulo,
      tituloOriginal: ficha.tituloOriginal,
      creador: ficha.creador,
      tipo: ficha.tipo,
      periodo: yearRangeToInput({ year: ficha.anio, yearEnd: ficha.anioFin, yearOngoing: ficha.enEmision ? 1 : 0 }),
      temporadas: ficha.temporadas,
      portadaUrl: ficha.portadaUrl,
    },
  };
}

export async function fichaDesdeEnlace(env: Pick<Bindings, 'TMDB_API_KEY'>, url: string): Promise<ResultadoFicha> {
  const enlace = reconocerEnlace(url);
  if (!enlace) return { ok: false, motivo: 'no_reconocido' };
  return enlace.fuente === 'imdb' ? fichaDeImdb(env, enlace) : fichaDeFilmAffinity(enlace);
}

/** Lo que se le dice a quien pegó el enlace, por cada motivo. */
export const MENSAJE_SIN_FICHA: Record<MotivoSinFicha, string> = {
  no_reconocido: 'Pega la dirección de una ficha de IMDb o de FilmAffinity.',
  sin_clave: 'Para leer fichas de IMDb hace falta la clave de TMDB, y este entorno no la tiene. Prueba con FilmAffinity.',
  no_encontrada: 'Esa ficha no existe o ya no está ahí.',
  no_disponible: 'No se ha podido leer la ficha ahora mismo. Rellénala a mano.',
};
