import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  reconocerEnlace,
  enlaceCanonico,
  leerFichaFilmAffinity,
  fichaDesdeEnlace,
  isFilmAffinityImageUrl,
} from '../../src/server/lib/ficha-enlace';
import { fichaPorImdb } from '../../src/server/lib/tmdb';
import { traerPortada } from '../../src/server/lib/obras';

/**
 * El alta de un pendiente por el enlace de su ficha.
 *
 * Lo que se prueba es lo que puede salir mal sin que nada avise: que un enlace
 * de otro sitio se cuele, que la dirección que se visita la decida quien pega
 * el enlace, que una ficha de FilmAffinity con el marcado cambiado reviente en
 * vez de quedarse a medias, y que IMDb sin clave diga por qué no hay ficha.
 *
 * El HTML es sintético: reproduce el marcado de una ficha de FilmAffinity, no
 * es una copia de ninguna.
 */

afterEach(() => {
  vi.unstubAllGlobals();
});

const FICHA_PELICULA = `
<html><head>
<meta property="og:image" content="https://pics.filmaffinity.com/ejemplo-000000001-mmed.jpg" >
</head><body>
<h1 id="main-title">
    <span itemprop="name">La película de ejemplo</span>
    <span class="movie-type"></span>
</h1>
<dl class="movie-info">
    <dt>Título original</dt>
    <dd>
        The Example Movie            </dd>
    <dt>Año</dt>
    <dd itemprop="datePublished">1999</dd>
    <dt>País</dt>
    <dd><span id="country-img"><img class="nflag" src="/imgs/countries2/US.png" alt="Estados Unidos"></span>&nbsp;Estados Unidos</dd>
    <dt>Dirección</dt>
    <dd class="directors">
<div class="credits"><span class="nb" itemprop="director" itemscope><a class="link" itemprop="url" href="#"><span itemprop="name">Nombre Apellido</span></a></span>,
<span class="nb" itemprop="director" itemscope><a class="link" itemprop="url" href="#"><span itemprop="name">Otra Persona</span></a></span></div>
    </dd>
    <dt>Género</dt>
    <dd class="card-genres"><span itemprop="genre"><a href="#">Drama</a></span></dd>
</dl>
<img itemprop="image" width="160" height="241" src="https://pics.filmaffinity.com/ejemplo-000000001-mmed.jpg" alt="">
</body></html>`;

const FICHA_ANIME = FICHA_PELICULA
  .replace('<span class="movie-type"></span>', '<span class="movie-type">Serie de TV</span>')
  .replace('Estados Unidos</dd>', 'Japón</dd>')
  .replace('<a href="#">Drama</a>', '<a href="#">Animación</a>');

describe('reconocer el enlace', () => {
  it('IMDb con o sin idioma, con o sin www y con lo que lleve detrás', () => {
    expect(reconocerEnlace('https://www.imdb.com/title/tt0068646/')).toEqual({ fuente: 'imdb', id: 'tt0068646' });
    expect(reconocerEnlace('https://m.imdb.com/es-es/title/tt0068646/?ref_=nv_sr_srsg_0')).toEqual({ fuente: 'imdb', id: 'tt0068646' });
    expect(reconocerEnlace('  http://imdb.com/title/tt10872600  ')).toEqual({ fuente: 'imdb', id: 'tt10872600' });
  });

  it('FilmAffinity en cualquier idioma y en la versión móvil', () => {
    expect(reconocerEnlace('https://www.filmaffinity.com/es/film809297.html')).toEqual({ fuente: 'filmaffinity', id: '809297' });
    expect(reconocerEnlace('https://m.filmaffinity.com/en/film809297.html')).toEqual({ fuente: 'filmaffinity', id: '809297' });
  });

  it('lo que no es una ficha de película o serie de esos dos sitios no vale', () => {
    expect(reconocerEnlace('https://www.imdb.com/name/nm0000338/')).toBeNull();
    expect(reconocerEnlace('https://www.filmaffinity.com/es/search.php?stext=padrino')).toBeNull();
    expect(reconocerEnlace('https://imdb.com.example.org/title/tt0068646/')).toBeNull();
    expect(reconocerEnlace('https://example.org/title/tt0068646/')).toBeNull();
    expect(reconocerEnlace('javascript:alert(1)')).toBeNull();
    expect(reconocerEnlace('no es una dirección')).toBeNull();
  });

  it('la dirección que se visita la construye el servidor, no la que se pega', () => {
    const pegado = reconocerEnlace('https://m.filmaffinity.com/en/film809297.html?x=https://otro.example')!;
    expect(enlaceCanonico(pegado)).toBe('https://www.filmaffinity.com/es/film809297.html');
    expect(enlaceCanonico({ fuente: 'imdb', id: 'tt0068646' })).toBe('https://www.imdb.com/title/tt0068646/');
  });
});

describe('leer una ficha de FilmAffinity', () => {
  it('título, original, año, dirección, tipo y la portada grande', () => {
    const ficha = leerFichaFilmAffinity(FICHA_PELICULA)!;
    expect(ficha.titulo).toBe('La película de ejemplo');
    expect(ficha.tituloOriginal).toBe('The Example Movie');
    expect(ficha.anio).toBe(1999);
    expect(ficha.directores).toEqual(['Nombre Apellido', 'Otra Persona']);
    expect(ficha.tipo).toBe('MOVIE');
    expect(ficha.portadaUrl).toBe('https://pics.filmaffinity.com/ejemplo-000000001-large.jpg');
    expect(isFilmAffinityImageUrl(ficha.portadaUrl!)).toBe(true);
  });

  it('una serie de animación japonesa es anime', () => {
    expect(leerFichaFilmAffinity(FICHA_ANIME)!.tipo).toBe('ANIME');
    const serie = FICHA_ANIME.replace('Japón</dd>', 'España</dd>');
    expect(leerFichaFilmAffinity(serie)!.tipo).toBe('SERIES');
  });

  it('sin título no hay ficha, y lo que falta sale vacío en vez de romper', () => {
    expect(leerFichaFilmAffinity('<html><body>Algo cambió</body></html>')).toBeNull();
    const minima = '<h1 id="main-title"><span itemprop="name">Sólo el título</span></h1>';
    expect(leerFichaFilmAffinity(minima)).toEqual({
      titulo: 'Sólo el título',
      tituloOriginal: null,
      anio: null,
      directores: [],
      tipo: 'MOVIE',
      portadaUrl: null,
    });
  });

  it('una imagen que no es del dominio de pósteres no se ofrece', () => {
    const ajena = FICHA_PELICULA.replaceAll('https://pics.filmaffinity.com/', 'https://otro.example/');
    expect(leerFichaFilmAffinity(ajena)!.portadaUrl).toBeNull();
  });

  it('el título original igual al título no se repite, y las entidades se deshacen', () => {
    const igual = FICHA_PELICULA.replace('The Example Movie', 'La pel&iacute;cula de ejemplo');
    expect(leerFichaFilmAffinity(igual)!.tituloOriginal).toBeNull();
  });
});

describe('la ficha completa', () => {
  it('FilmAffinity: pide la dirección canónica, sin seguir redirecciones, y lleva el periodo escrito', async () => {
    const fetchFalso = vi.fn(async (_url: string, _init?: RequestInit) => new Response(FICHA_PELICULA, { status: 200 }));
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);

    const resultado = await fichaDesdeEnlace({}, 'https://m.filmaffinity.com/en/film123456.html');
    expect(resultado.ok).toBe(true);
    if (!resultado.ok) return;
    expect(fetchFalso.mock.calls[0]![0]).toBe('https://www.filmaffinity.com/es/film123456.html');
    expect(fetchFalso.mock.calls[0]![1]?.redirect).toBe('manual');
    expect(resultado.ficha).toMatchObject({
      fuente: 'filmaffinity',
      enlace: 'https://www.filmaffinity.com/es/film123456.html',
      creador: 'Nombre Apellido, Otra Persona',
      periodo: '1999',
    });
  });

  it('FilmAffinity: una ficha que ya no está es «no encontrada», y una redirección no se sigue', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })) as unknown as typeof fetch);
    expect(await fichaDesdeEnlace({}, 'https://www.filmaffinity.com/es/film1234.html')).toEqual({ ok: false, motivo: 'no_encontrada' });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 302, headers: { Location: 'https://otro.example' } })) as unknown as typeof fetch);
    expect(await fichaDesdeEnlace({}, 'https://www.filmaffinity.com/es/film1234.html')).toEqual({ ok: false, motivo: 'no_encontrada' });
  });

  it('IMDb sin clave de TMDB dice por qué, sin pedir nada a nadie', async () => {
    const fetchFalso = vi.fn();
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);
    expect(await fichaDesdeEnlace({}, 'https://www.imdb.com/title/tt0068646/')).toEqual({ ok: false, motivo: 'sin_clave' });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('un enlace que no se reconoce no llega a pedirse', async () => {
    const fetchFalso = vi.fn();
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);
    expect(await fichaDesdeEnlace({}, 'https://example.org/peli')).toEqual({ ok: false, motivo: 'no_reconocido' });
    expect(fetchFalso).not.toHaveBeenCalled();
  });

  it('la portada de FilmAffinity se puede traer; la de cualquier otro sitio, no', async () => {
    const fetchFalso = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);
    expect(await traerPortada('https://pics.filmaffinity.com/ejemplo-large.jpg')).toEqual(new Uint8Array([1, 2, 3]));
    expect(await traerPortada('https://otro.example/ejemplo-large.jpg')).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });
});

describe('IMDb a través de TMDB', () => {
  const CON_CLAVE = { TMDB_API_KEY: 'clave-de-pruebas' };

  function tmdbFalso(respuestas: Record<string, unknown>) {
    return vi.fn(async (url: string, _init?: RequestInit) => {
      const ruta = new URL(url).pathname.replace(/^\/3/, '');
      const cuerpo = respuestas[ruta];
      return cuerpo === undefined
        ? new Response('{}', { status: 404 })
        : new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json' } });
    });
  }

  it('una película: título, original, año, dirección y póster', async () => {
    const fetchFalso = tmdbFalso({
      '/find/tt0000001': { movie_results: [{ id: 42, title: 'Película', original_title: 'Movie', release_date: '1999-05-01', poster_path: '/p.jpg' }], tv_results: [] },
      '/movie/42': { title: 'Película', credits: { crew: [{ job: 'Director', name: 'Nombre Apellido' }, { job: 'Writer', name: 'Otra Persona' }] } },
    });
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);

    const ficha = await fichaPorImdb(CON_CLAVE, 'tt0000001');
    expect(ficha).toMatchObject({
      titulo: 'Película',
      tituloOriginal: 'Movie',
      anio: 1999,
      creador: 'Nombre Apellido',
      tipo: 'MOVIE',
      portadaUrl: 'https://image.tmdb.org/t/p/w780/p.jpg',
    });
    // La clave va en la cabecera, nunca en la dirección.
    expect(String(fetchFalso.mock.calls[0]![0])).not.toContain('clave-de-pruebas');
  });

  it('una serie que sigue en emisión tiene el periodo abierto y sus temporadas', async () => {
    vi.stubGlobal('fetch', tmdbFalso({
      '/find/tt0000002': { movie_results: [], tv_results: [{ id: 7, name: 'Serie', first_air_date: '2020-01-01' }] },
      '/tv/7': { name: 'Serie', status: 'Returning Series', number_of_seasons: 3, created_by: [{ name: 'Creadora' }], last_air_date: '2024-02-01' },
    }) as unknown as typeof fetch);

    const resultado = await fichaDesdeEnlace(CON_CLAVE, 'https://www.imdb.com/title/tt0000002/');
    expect(resultado.ok && resultado.ficha).toMatchObject({ tipo: 'SERIES', periodo: '2020-actualidad', temporadas: 3, creador: 'Creadora' });
  });

  it('una serie terminada lleva su año de fin, y una de animación japonesa es anime', async () => {
    vi.stubGlobal('fetch', tmdbFalso({
      '/find/tt0000003': { movie_results: [], tv_results: [{ id: 8, name: 'Anime', first_air_date: '2015-04-01', genre_ids: [16], original_language: 'ja' }] },
      '/tv/8': { name: 'Anime', status: 'Ended', last_air_date: '2017-09-01' },
    }) as unknown as typeof fetch);

    const resultado = await fichaDesdeEnlace(CON_CLAVE, 'https://www.imdb.com/title/tt0000003/');
    expect(resultado.ok && resultado.ficha).toMatchObject({ tipo: 'ANIME', periodo: '2015-2017' });
  });

  it('si la ficha completa falla, vale con lo que dio la primera petición', async () => {
    vi.stubGlobal('fetch', tmdbFalso({
      '/find/tt0000004': { movie_results: [{ id: 9, title: 'Sólo find', release_date: '2001-01-01' }] },
    }) as unknown as typeof fetch);
    expect(await fichaPorImdb(CON_CLAVE, 'tt0000004')).toMatchObject({ titulo: 'Sólo find', anio: 2001, creador: null });
  });

  it('un identificador que TMDB no conoce es «no encontrada»; uno con otra forma ni se pide', async () => {
    const fetchFalso = tmdbFalso({ '/find/tt0000005': { movie_results: [], tv_results: [] } });
    vi.stubGlobal('fetch', fetchFalso as unknown as typeof fetch);
    expect(await fichaDesdeEnlace(CON_CLAVE, 'https://www.imdb.com/title/tt0000005/')).toEqual({ ok: false, motivo: 'no_encontrada' });
    expect(await fichaPorImdb(CON_CLAVE, '../movie/1')).toBeNull();
    expect(fetchFalso).toHaveBeenCalledTimes(1);
  });

  it('TMDB caído es «no disponible», que no es lo mismo que «no existe»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 503 })) as unknown as typeof fetch);
    expect(await fichaDesdeEnlace(CON_CLAVE, 'https://www.imdb.com/title/tt0000006/')).toEqual({ ok: false, motivo: 'no_disponible' });
  });
});
