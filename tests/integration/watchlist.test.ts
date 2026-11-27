import { describe, it, expect, beforeAll } from 'vitest';
import { env, SELF } from 'cloudflare:test';
import {
  ORIGIN, loginAsAdmin, resetAdminRateLimit, createReview, CATEGORY_ID, type AdminSession,
} from './helpers';

let session: AdminSession;

beforeAll(async () => {
  session = await loginAsAdmin();
  await resetAdminRateLimit();
});

async function adminPost(path: string, fields: Record<string, string>): Promise<Response> {
  const response = await SELF.fetch(`${ORIGIN}${path}`, {
    method: 'POST',
    body: new URLSearchParams({ _csrf: session.csrf, ...fields }),
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: session.cookie,
      Origin: ORIGIN,
      'Sec-Fetch-Site': 'same-origin',
    },
    redirect: 'manual',
  });
  // Consumir el cuerpo: dejar streams abiertos impide cerrar el runtime de test.
  await response.text();
  return response;
}

async function crearPendiente(fields: Record<string, string> = {}): Promise<string> {
  const titulo = fields.titleEs ?? `Pendiente ${crypto.randomUUID().slice(0, 8)}`;
  const response = await adminPost('/admin/pendientes', {
    titleEs: titulo,
    contentType: 'GAME',
    priority: 'MEDIUM',
    isPublic: '1',
    ...fields,
  });
  expect(response.status).toBe(303);

  const row = await env.DB.prepare('SELECT id FROM watchlist_items WHERE title_es = ? ORDER BY created_at DESC LIMIT 1')
    .bind(titulo)
    .first<{ id: string }>();
  return row!.id;
}

describe('el filtro de la cola del panel', () => {
  async function filtrar(query: string): Promise<string> {
    const response = await SELF.fetch(`${ORIGIN}/admin/pendientes${query}`, {
      headers: { Cookie: session.cookie, Accept: 'text/html' },
    });
    return response.text();
  }

  it('busca por texto aunque el formulario mande los desplegables vacíos', async () => {
    await crearPendiente({ titleEs: 'Filtrable Uno' });
    await crearPendiente({ titleEs: 'Filtrable Dos' });

    // Así es exactamente como envía el formulario: los «Todos los…» valen "".
    const html = await filtrar('?status=ACTIVE&type=&priority=&sort=priority&q=Filtrable+Uno');

    expect(html).toContain('Filtrable Uno');
    expect(html).not.toContain('Filtrable Dos');
  });

  it('un desplegable vacío no tumba el resto del filtro', async () => {
    await crearPendiente({ titleEs: 'Solo Pelicula', contentType: 'MOVIE' });
    await crearPendiente({ titleEs: 'Solo Juego', contentType: 'GAME' });

    const html = await filtrar('?type=MOVIE&priority=&q=&sort=priority&status=ACTIVE');

    expect(html).toContain('Solo Pelicula');
    expect(html).not.toContain('Solo Juego');
  });
});

describe('la cola del panel enseña las portadas', () => {
  /** Clave con la forma que exige `isSafeMediaKey()`: año, dos hex y un UUID. */
  const CLAVE = `reviews/covers/2026/ab/${crypto.randomUUID()}.jpg`;

  it('pinta la miniatura cuando hay portada y el marcador gris cuando no', async () => {
    const conPortada = await crearPendiente({ titleEs: 'Pendiente con portada' });
    await env.DB.prepare('UPDATE watchlist_items SET cover_key = ? WHERE id = ?').bind(CLAVE, conPortada).run();
    await crearPendiente({ titleEs: 'Pendiente sin portada' });

    const html = await (
      await SELF.fetch(`${ORIGIN}/admin/pendientes?q=Pendiente+&status=ALL`, {
        headers: { Cookie: session.cookie, Accept: 'text/html' },
      })
    ).text();

    // La que tiene portada sale como imagen, con su clave en el `src`.
    expect(html).toContain('class="queue-item__img"');
    expect(html).toContain(CLAVE);
    // La que no, con marcador: así la fila no cambia de altura según haya imagen.
    expect(html).toContain('queue-item__img--placeholder');
  });

  it('la miniatura no se anuncia dos veces al lector de pantalla', async () => {
    const html = await (
      await SELF.fetch(`${ORIGIN}/admin/pendientes`, {
        headers: { Cookie: session.cookie, Accept: 'text/html' },
      })
    ).text();

    // El título va al lado y en texto: la imagen es decorativa aquí.
    expect(html).toContain('class="queue-item__cover" aria-hidden="true"');
    expect(html).not.toContain('class="queue-item__img" src="" alt="Portada');
  });
});

describe('alta de pendientes', () => {
  it('crea un pendiente desde el formulario rápido', async () => {
    const id = await crearPendiente({ titleEs: 'Disco Elysium', contentType: 'GAME', priority: 'HIGH' });

    const row = await env.DB.prepare('SELECT * FROM watchlist_items WHERE id = ?').bind(id)
      .first<Record<string, unknown>>();
    expect(row!.title_es).toBe('Disco Elysium');
    expect(row!.status).toBe('PENDING');
    expect(row!.priority).toBe('HIGH');
    expect(row!.is_public).toBe(1);
    expect(row!.review_id).toBeNull();
  });

  it('guarda la ficha completa al editar', async () => {
    const id = await crearPendiente({ titleEs: 'Vinland Saga' });

    const response = await adminPost(`/admin/pendientes/${id}`, {
      titleEs: 'Vinland Saga',
      titleOriginal: 'Vinland Saga',
      contentType: 'MANGA',
      categoryId: CATEGORY_ID,
      year: '2005',
      creator: 'Makoto Yukimura',
      note: 'Me lo recomiendan sin parar.',
      sourceUrl: 'https://example.com/vinland',
      priority: 'HIGH',
      status: 'IN_PROGRESS',
      isPublic: '1',
      sortOrder: '3',
    });
    expect(response.status).toBe(303);

    const row = await env.DB.prepare('SELECT * FROM watchlist_items WHERE id = ?').bind(id)
      .first<Record<string, unknown>>();
    expect(row!.content_type).toBe('MANGA');
    expect(row!.year).toBe(2005);
    expect(row!.creator).toBe('Makoto Yukimura');
    expect(row!.source_url).toBe('https://example.com/vinland');
    expect(row!.status).toBe('IN_PROGRESS');
    expect(row!.sort_order).toBe(3);
  });

  it('rechaza datos inválidos', async () => {
    const response = await adminPost('/admin/pendientes', { titleEs: '', contentType: 'GAME' });
    expect(response.status).toBe(400);
  });

  it('rechaza un enlace que no es una URL', async () => {
    const id = await crearPendiente();
    const response = await adminPost(`/admin/pendientes/${id}`, {
      titleEs: 'Con enlace roto',
      contentType: 'GAME',
      priority: 'LOW',
      status: 'PENDING',
      sourceUrl: 'javascript:alert(1)',
    });
    expect(response.status).toBe(400);
  });

  it('ignora campos no declarados (mass assignment)', async () => {
    const titulo = `Sin inyección ${crypto.randomUUID().slice(0, 6)}`;
    await adminPost('/admin/pendientes', {
      titleEs: titulo,
      contentType: 'BOOK',
      review_id: '00000000-0000-4000-8000-000000000000',
      completed_at: '123',
    });

    const row = await env.DB.prepare('SELECT review_id, completed_at FROM watchlist_items WHERE title_es = ?')
      .bind(titulo)
      .first<{ review_id: string | null; completed_at: number | null }>();
    expect(row!.review_id).toBeNull();
    expect(row!.completed_at).toBeNull();
  });

  it('añade varios títulos de golpe', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    const response = await adminPost('/admin/pendientes/lote', {
      titles: `Uno ${marca}\nDos ${marca}\n\n   \nTres ${marca}`,
      contentType: 'MOVIE',
      priority: 'LOW',
      isPublic: '1',
    });
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toContain('added=3');

    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS total FROM watchlist_items WHERE title_es LIKE ? AND content_type = 'MOVIE'",
    ).bind(`%${marca}`).first<{ total: number }>();
    expect(row!.total).toBe(3);
  });
});

describe('cola y acciones', () => {
  it('empieza, termina, descarta y reabre', async () => {
    const id = await crearPendiente();

    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'start' });
    expect(await estado(id)).toBe('IN_PROGRESS');

    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'complete' });
    expect(await estado(id)).toBe('DONE');
    const completado = await env.DB.prepare('SELECT completed_at FROM watchlist_items WHERE id = ?')
      .bind(id)
      .first<{ completed_at: number | null }>();
    expect(completado!.completed_at).toBeGreaterThan(0);

    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'reopen' });
    expect(await estado(id)).toBe('PENDING');

    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'drop' });
    expect(await estado(id)).toBe('DROPPED');
  });

  it('alterna la visibilidad pública', async () => {
    const id = await crearPendiente();
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'toggle-public' });

    const row = await env.DB.prepare('SELECT is_public FROM watchlist_items WHERE id = ?').bind(id)
      .first<{ is_public: number }>();
    expect(row!.is_public).toBe(0);
  });

  it('elimina de la lista', async () => {
    const id = await crearPendiente();
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'delete' });

    const row = await env.DB.prepare('SELECT id FROM watchlist_items WHERE id = ?').bind(id).first();
    expect(row).toBeNull();
  });

  it('rechaza acciones desconocidas', async () => {
    const id = await crearPendiente();
    const response = await adminPost(`/admin/pendientes/${id}/accion`, { action: 'publicar' });
    expect(response.status).toBe(400);
  });

  it('registra las acciones en auditoría', async () => {
    const id = await crearPendiente();
    const row = await env.DB.prepare(
      "SELECT action, actor_role FROM audit_log WHERE entity_id = ? AND action = 'watchlist.create'",
    ).bind(id).first<{ action: string; actor_role: string }>();
    expect(row!.actor_role).toBe('ADMIN');
  });
});

describe('conversión en reseña', () => {
  it('crea un borrador con los datos del pendiente y enlaza ambos', async () => {
    const id = await crearPendiente({ titleEs: 'Perfect Days', contentType: 'MOVIE' });
    await adminPost(`/admin/pendientes/${id}`, {
      titleEs: 'Perfect Days',
      contentType: 'MOVIE',
      categoryId: CATEGORY_ID,
      year: '2023',
      creator: 'Wim Wenders',
      note: 'Para una tarde tranquila.',
      priority: 'MEDIUM',
      status: 'PENDING',
      isPublic: '1',
    });

    const response = await adminPost(`/admin/pendientes/${id}/accion`, { action: 'convert' });
    expect(response.status).toBe(303);
    const location = response.headers.get('Location') ?? '';
    expect(location).toMatch(/\/admin\/resenas\/[0-9a-f-]{36}/);

    const reviewId = /\/admin\/resenas\/([0-9a-f-]{36})/.exec(location)![1];
    const review = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(reviewId)
      .first<Record<string, unknown>>();

    expect(review!.title_es).toBe('Perfect Days');
    expect(review!.content_type).toBe('MOVIE');
    expect(review!.year).toBe(2023);
    expect(review!.creator).toBe('Wim Wenders');
    // Nace como borrador: publicar sigue siendo un acto explícito.
    expect(review!.status).toBe('DRAFT');
    expect(review!.published_at).toBeNull();
    expect(review!.rating_half).toBe(0);
    // La nota arranca el cuerpo, escapada.
    expect(review!.body_html).toContain('Para una tarde tranquila.');

    const item = await env.DB.prepare('SELECT status, review_id FROM watchlist_items WHERE id = ?').bind(id)
      .first<{ status: string; review_id: string }>();
    expect(item!.status).toBe('DONE');
    expect(item!.review_id).toBe(reviewId);
  });

  it('la conversión arrastra la portada, el periodo y la ficha entera', async () => {
    /*
     * Es el camino más barato que hay para publicar: la cola tiene ciento y
     * pico fichas con título, tipo, año y portada ya puestos. Si la conversión
     * deja algo por el camino hay que volver a teclearlo, y entonces deja de
     * ser un atajo. Por eso se comprueba campo a campo y no sólo que responda.
     */
    const clave = `reviews/covers/2026/cd/${crypto.randomUUID()}.jpg`;
    const id = await crearPendiente({
      titleEs: 'Serie con periodo abierto',
      titleOriginal: 'Series With An Open Period',
      contentType: 'SERIES',
      categoryId: CATEGORY_ID,
      year: '2020-actualidad',
      seasons: '3',
      creator: 'Quien sea',
      priority: 'HIGH',
      status: 'PENDING',
      isPublic: '1',
    });
    await env.DB.prepare('UPDATE watchlist_items SET cover_key = ?, cover_alt = ? WHERE id = ?')
      .bind(clave, 'Portada de la serie', id)
      .run();

    const response = await adminPost(`/admin/pendientes/${id}/accion`, { action: 'convert' });
    expect(response.status).toBe(303);
    const reviewId = /\/admin\/resenas\/([0-9a-f-]{36})/.exec(response.headers.get('Location') ?? '')![1];

    const review = await env.DB.prepare('SELECT * FROM reviews WHERE id = ?').bind(reviewId)
      .first<Record<string, unknown>>();

    expect(review!.title_original).toBe('Series With An Open Period');
    expect(review!.category_id).toBe(CATEGORY_ID);
    expect(review!.seasons).toBe(3);
    // El periodo entero, no sólo el año de inicio: «2020-actualidad» son tres
    // columnas y perder la tercera convertiría una serie en emisión en un año
    // suelto de 2020.
    expect(review!.year).toBe(2020);
    expect(review!.year_ongoing).toBe(1);
    // Y la portada, que es lo que más cuesta volver a conseguir.
    expect(review!.cover_key).toBe(clave);
    expect(review!.cover_alt).toBe('Portada de la serie');
  });

  it('escapa la nota al pasarla al cuerpo de la reseña', async () => {
    const id = await crearPendiente({ titleEs: 'Nota con XSS' });
    await adminPost(`/admin/pendientes/${id}`, {
      titleEs: 'Nota con XSS',
      contentType: 'BOOK',
      priority: 'LOW',
      status: 'PENDING',
      note: '<img src=x onerror=alert(1)>',
    });
    const response = await adminPost(`/admin/pendientes/${id}/accion`, { action: 'convert' });
    const reviewId = /\/admin\/resenas\/([0-9a-f-]{36})/.exec(response.headers.get('Location') ?? '')![1];

    const review = await env.DB.prepare('SELECT body_html FROM reviews WHERE id = ?').bind(reviewId)
      .first<{ body_html: string }>();
    expect(review!.body_html).not.toContain('<img');
    expect(review!.body_html).toContain('&lt;img');
  });

  it('no deja convertir dos veces el mismo pendiente', async () => {
    const id = await crearPendiente({ titleEs: 'Solo una vez' });
    expect((await adminPost(`/admin/pendientes/${id}/accion`, { action: 'convert' })).status).toBe(303);
    expect((await adminPost(`/admin/pendientes/${id}/accion`, { action: 'convert' })).status).toBe(409);
  });
});

describe('página pública', () => {
  it('muestra los pendientes públicos y activos', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    await crearPendiente({ titleEs: `Publico ${marca}`, isPublic: '1' });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).toContain(`Publico ${marca}`);
  });

  it('oculta los marcados como privados', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    const id = await crearPendiente({ titleEs: `Privado ${marca}` });
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'toggle-public' });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).not.toContain(`Privado ${marca}`);
  });

  it('oculta los ya terminados y los descartados', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    const terminado = await crearPendiente({ titleEs: `Terminado ${marca}` });
    const descartado = await crearPendiente({ titleEs: `Descartado ${marca}` });
    await adminPost(`/admin/pendientes/${terminado}/accion`, { action: 'complete' });
    await adminPost(`/admin/pendientes/${descartado}/accion`, { action: 'drop' });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).not.toContain(`Terminado ${marca}`);
    expect(html).not.toContain(`Descartado ${marca}`);
  });

  it('separa lo que está en curso de lo que está en cola', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    const id = await crearPendiente({ titleEs: `Viendo ${marca}` });
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'start' });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).toContain('Ahora mismo');
    expect(html).toContain(`Viendo ${marca}`);
  });

  it('filtra por tipo de contenido', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    await crearPendiente({ titleEs: `Libro ${marca}`, contentType: 'BOOK' });
    await crearPendiente({ titleEs: `Juego ${marca}`, contentType: 'GAME' });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes?type=BOOK`, { headers: { Accept: 'text/html' } })).text();
    expect(html).toContain(`Libro ${marca}`);
    expect(html).not.toContain(`Juego ${marca}`);
  });

  it('ignora un tipo inventado en vez de romper', async () => {
    const response = await SELF.fetch(`${ORIGIN}/pendientes?type=PODCAST`, { headers: { Accept: 'text/html' } });
    expect(response.status).toBe(200);
    await response.text();
  });

  it('escapa el contenido en el HTML', async () => {
    const marca = crypto.randomUUID().slice(0, 6);
    const id = await crearPendiente({ titleEs: `XSS ${marca}` });
    await adminPost(`/admin/pendientes/${id}`, {
      titleEs: `XSS ${marca}`,
      contentType: 'BOOK',
      priority: 'LOW',
      status: 'PENDING',
      isPublic: '1',
      note: '<script>alert(1)</script>',
    });

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('es cacheable en el borde', async () => {
    const response = await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } });
    expect(response.headers.get('Cache-Control')).toContain('s-maxage');
    await response.text();
  });

  it('publicar un pendiente invalida la caché de la sección', async () => {
    const antes = await env.CACHE.get('cachever:watchlist');
    await crearPendiente({ titleEs: `Invalida ${crypto.randomUUID().slice(0, 6)}` });
    const despues = await env.CACHE.get('cachever:watchlist');
    expect(despues).not.toBe(antes);
  });
});

describe('control de acceso', () => {
  it('la lista del panel exige sesión de administrador', async () => {
    const response = await SELF.fetch(`${ORIGIN}/admin/pendientes`, {
      headers: { Accept: 'application/json' },
    });
    expect(response.status).toBe(401);
    await response.text();
  });

  it('crear un pendiente sin sesión no funciona', async () => {
    const response = await SELF.fetch(`${ORIGIN}/admin/pendientes`, {
      method: 'POST',
      body: new URLSearchParams({ titleEs: 'Intruso', contentType: 'BOOK' }),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
        Origin: ORIGIN,
        'Sec-Fetch-Site': 'same-origin',
      },
      redirect: 'manual',
    });
    expect(response.status).toBe(401);
    await response.text();

    const row = await env.DB.prepare("SELECT id FROM watchlist_items WHERE title_es = 'Intruso'").first();
    expect(row).toBeNull();
  });

  it('exige token CSRF', async () => {
    const response = await SELF.fetch(`${ORIGIN}/admin/pendientes`, {
      method: 'POST',
      body: new URLSearchParams({ titleEs: 'Sin CSRF', contentType: 'BOOK' }),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookie,
        Origin: ORIGIN,
        'Sec-Fetch-Site': 'same-origin',
      },
      redirect: 'manual',
    });
    expect(response.status).toBe(403);
    await response.text();
  });
});

describe('un pendiente y su reseña no coexisten', () => {
  /**
   * El caso que motivó todo esto: la reseña se escribe a mano, sin usar el
   * botón de convertir, y la obra se quedaba anunciada como «por ver» en la
   * portada mientras su propia reseña estaba publicada.
   */
  it('al crear la reseña, el pendiente del mismo título se enlaza y sale de la lista', async () => {
    const titulo = `Pendiente reseñado ${crypto.randomUUID().slice(0, 8)}`;
    const pendienteId = await crearPendiente({ titleEs: titulo, contentType: 'MOVIE', isPublic: '1' });

    const antes = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(antes).toContain(titulo);

    const { id: reviewId } = await createReview(session, { title: titulo });

    const item = await env.DB.prepare('SELECT status, review_id, completed_at FROM watchlist_items WHERE id = ?')
      .bind(pendienteId)
      .first<{ status: string; review_id: string; completed_at: number }>();
    expect(item!.review_id).toBe(reviewId);
    expect(item!.status).toBe('DONE');
    expect(item!.completed_at).toBeTruthy();

    const despues = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(despues).not.toContain(titulo);
  });

  it('empareja ignorando mayúsculas y acentos', async () => {
    const pendienteId = await crearPendiente({ titleEs: 'Amélie', contentType: 'MOVIE' });
    await createReview(session, { title: 'amelie' });

    const item = await env.DB.prepare('SELECT review_id FROM watchlist_items WHERE id = ?')
      .bind(pendienteId)
      .first<{ review_id: string | null }>();
    expect(item!.review_id).toBeTruthy();
  });

  it('no toca un pendiente de otro tipo de contenido con el mismo título', async () => {
    // Un libro y su adaptación comparten título y son dos obras distintas.
    const libro = await crearPendiente({ titleEs: 'Dune libro y película', contentType: 'BOOK' });
    await createReview(session, { title: 'Dune libro y película' }); // MOVIE

    const item = await env.DB.prepare('SELECT review_id FROM watchlist_items WHERE id = ?')
      .bind(libro)
      .first<{ review_id: string | null }>();
    expect(item!.review_id).toBeNull();
  });

  it('un pendiente con reseña no vuelve a la lista pública aunque se reabra', async () => {
    const titulo = `Reabierto ${crypto.randomUUID().slice(0, 8)}`;
    const pendienteId = await crearPendiente({ titleEs: titulo, contentType: 'MOVIE', isPublic: '1' });
    await createReview(session, { title: titulo });

    // Se devuelve a «pendiente» a mano: manda el vínculo, no el estado.
    await env.DB.prepare('UPDATE watchlist_items SET status = ? WHERE id = ?').bind('PENDING', pendienteId).run();
    await env.CACHE.delete('cachever:watchlist');

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).not.toContain(titulo);
  });

  it('un pendiente creado cuando la obra ya está reseñada nace enlazado', async () => {
    const titulo = `Ya reseñada ${crypto.randomUUID().slice(0, 8)}`;
    const { id: reviewId } = await createReview(session, { title: titulo });

    // No se rechaza el alta: se guarda enlazada y terminada, y no llega a la
    // lista pública.
    const pendienteId = await crearPendiente({ titleEs: titulo, contentType: 'MOVIE', isPublic: '1' });

    const item = await env.DB.prepare('SELECT status, review_id FROM watchlist_items WHERE id = ?')
      .bind(pendienteId)
      .first<{ status: string; review_id: string }>();
    expect(item!.review_id).toBe(reviewId);
    expect(item!.status).toBe('DONE');

    const html = await (await SELF.fetch(`${ORIGIN}/pendientes`, { headers: { Accept: 'text/html' } })).text();
    expect(html).not.toContain(titulo);
  });
});

async function estado(id: string): Promise<string> {
  const row = await env.DB.prepare('SELECT status FROM watchlist_items WHERE id = ?').bind(id)
    .first<{ status: string }>();
  return row!.status;
}

describe('la misma obra no entra dos veces', () => {
  /*
   * Los títulos llevan una marca única por corrida.
   *
   * Los ficheros de integración comparten base de datos y el orden entre ellos
   * no está garantizado: un título fijo que otro fichero también use haría que
   * estas pruebas —que cuentan filas por título— pasaran o fallaran según quién
   * corriera antes.
   */
  const MARCA = crypto.randomUUID().slice(0, 8);
  const T = (nombre: string) => `${nombre} ${MARCA}`;

  /** El alta pública devuelve la página entera, que es lo que hay que mirar. */
  async function altaPublica(fields: Record<string, string>): Promise<{ status: number; html: string }> {
    const response = await SELF.fetch(`${ORIGIN}/pendientes/nuevo`, {
      method: 'POST',
      body: new URLSearchParams({ _csrf: session.csrf, priority: 'MEDIUM', status: 'PENDING', ...fields }),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookie,
        Origin: ORIGIN,
        'Sec-Fetch-Site': 'same-origin',
        Accept: 'text/html',
      },
      redirect: 'manual',
    });
    return { status: response.status, html: await response.text() };
  }

  async function cuantos(titleEs: string): Promise<number> {
    const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM watchlist_items WHERE title_es = ?')
      .bind(titleEs)
      .first<{ n: number }>();
    return row!.n;
  }

  it('el alta rápida del panel lleva a la ficha que ya había', async () => {
    const original = await crearPendiente({ titleEs: T('Outer Wilds'), contentType: 'GAME' });

    const response = await adminPost('/admin/pendientes', {
      titleEs: T('Outer Wilds'),
      contentType: 'GAME',
      priority: 'HIGH',
      isPublic: '1',
    });

    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe(`/admin/pendientes/${original}?dup=1`);
    expect(await cuantos(T('Outer Wilds'))).toBe(1);
  });

  it('el alta pública vuelve al formulario con lo escrito y enlaza el original', async () => {
    const original = await crearPendiente({ titleEs: T('Kentucky Route Zero'), contentType: 'GAME' });

    const { status, html } = await altaPublica({
      titleEs: T('Kentucky Route Zero'),
      contentType: 'GAME',
      note: 'Esta nota no se puede perder.',
      creator: 'Cardboard Computer',
    });

    expect(status).toBe(409);
    expect(html).toContain(`/pendientes/${original}/editar`);
    // Lo escrito vuelve en el formulario: no hay que teclearlo otra vez.
    expect(html).toContain('Esta nota no se puede perder.');
    expect(html).toContain('Cardboard Computer');
    expect(await cuantos(T('Kentucky Route Zero'))).toBe(1);
  });

  it('acentos y mayúsculas no hacen dos obras de una', async () => {
    await crearPendiente({ titleEs: T('Amélie'), contentType: 'MOVIE' });

    const { status } = await altaPublica({ titleEs: T('amelie').toLowerCase(), contentType: 'MOVIE' });

    expect(status).toBe(409);
    expect(await cuantos(T('amelie').toLowerCase())).toBe(0);
  });

  it('el mismo título en otro tipo de contenido sí entra', async () => {
    await crearPendiente({ titleEs: T('Dune'), contentType: 'MOVIE' });

    const { status } = await altaPublica({ titleEs: T('Dune'), contentType: 'BOOK' });

    expect(status).toBe(303);
    expect(await cuantos(T('Dune'))).toBe(2);
  });

  it('un terminado también cuenta: la obra ya está en la lista', async () => {
    const original = await crearPendiente({ titleEs: T('Pentiment'), contentType: 'GAME' });
    await env.DB.prepare("UPDATE watchlist_items SET status = 'DONE' WHERE id = ?").bind(original).run();

    const { status } = await altaPublica({ titleEs: T('Pentiment'), contentType: 'GAME' });

    expect(status).toBe(409);
    expect(await cuantos(T('Pentiment'))).toBe(1);
  });

  it('guardar una ficha sin tocarle el título no choca consigo misma', async () => {
    const id = await crearPendiente({ titleEs: T('Disco Elysium'), contentType: 'GAME' });

    const response = await adminPost(`/admin/pendientes/${id}`, {
      titleEs: T('Disco Elysium'),
      contentType: 'GAME',
      priority: 'LOW',
      status: 'PENDING',
      isPublic: '1',
      sortOrder: '0',
    });

    // Guardar devuelve a la cola, igual que en la página pública.
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe('/admin/pendientes?guardado=1');

    const row = await env.DB.prepare('SELECT priority FROM watchlist_items WHERE id = ?').bind(id)
      .first<{ priority: string }>();
    expect(row!.priority).toBe('LOW');
  });

  it('renombrar hasta chocar con otra ficha devuelve el formulario con lo escrito', async () => {
    const original = await crearPendiente({ titleEs: T('Return of the Obra Dinn'), contentType: 'GAME' });
    const otro = await crearPendiente({ titleEs: T('Papers Please'), contentType: 'GAME' });

    const response = await SELF.fetch(`${ORIGIN}/pendientes/${otro}/editar`, {
      method: 'POST',
      body: new URLSearchParams({
        _csrf: session.csrf,
        titleEs: T('Return of the Obra Dinn'),
        contentType: 'GAME',
        priority: 'MEDIUM',
        status: 'PENDING',
        note: 'Esta nota tampoco se puede perder.',
        isPublic: '1',
        sortOrder: '0',
      }),
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: session.cookie,
        Origin: ORIGIN,
        'Sec-Fetch-Site': 'same-origin',
        Accept: 'text/html',
      },
      redirect: 'manual',
    });
    const html = await response.text();

    expect(response.status).toBe(409);
    expect(html).toContain(`/pendientes/${original}/editar`);
    expect(html).toContain('Esta nota tampoco se puede perder.');

    // Y no se ha guardado: el otro sigue llamándose como se llamaba.
    const row = await env.DB.prepare('SELECT title_es FROM watchlist_items WHERE id = ?').bind(otro)
      .first<{ title_es: string }>();
    expect(row!.title_es).toBe(T('Papers Please'));
  });

  it('cambiarle el tipo a uno donde ese título ya estaba también choca', async () => {
    await crearPendiente({ titleEs: T('Akira'), contentType: 'MANGA' });
    const pelicula = await crearPendiente({ titleEs: T('Akira'), contentType: 'MOVIE' });

    const response = await adminPost(`/admin/pendientes/${pelicula}`, {
      titleEs: T('Akira'),
      contentType: 'MANGA',
      priority: 'MEDIUM',
      status: 'PENDING',
      isPublic: '1',
      sortOrder: '0',
    });

    expect(response.status).toBe(409);
    const row = await env.DB.prepare('SELECT content_type FROM watchlist_items WHERE id = ?').bind(pelicula)
      .first<{ content_type: string }>();
    expect(row!.content_type).toBe('MOVIE');
  });

  it('el alta por lotes se salta los repetidos en vez de tirar la lista entera', async () => {
    await crearPendiente({ titleEs: T('Celeste'), contentType: 'OTHER' });

    const response = await adminPost('/admin/pendientes/lote', {
      titles: [T('Celeste'), T('Hollow Knight'), T('hollow knight').toLowerCase(), T('Tunic')].join('\n'),
      contentType: 'OTHER',
      priority: 'MEDIUM',
      isPublic: '1',
    });

    expect(response.status).toBe(303);
    // Dos añadidos —«Hollow Knight» y «Tunic»—; los otros dos ya estaban, uno
    // en la base y otro dentro del propio pegote.
    expect(response.headers.get('Location')).toBe('/admin/pendientes?added=2&repetidos=2');
    expect(await cuantos(T('Celeste'))).toBe(1);
    expect(await cuantos(T('hollow knight').toLowerCase())).toBe(0);
  });
});

/*
 * La portada enseña lo que está en curso.
 *
 * Lo que importa: que sólo salga lo público —quien decide es `onlyPublic`, no
 * la URL— y que mover un pendiente refresque la portada aunque esté en la
 * caché, que es para lo que la portada depende ahora de los dos sellos.
 */
describe('la portada enseña lo que está en curso', () => {
  it('lo público en curso sale, lo privado no, y moverlo refresca la portada', async () => {
    await createReview(session, { status: 'PUBLISHED' });
    const sufijo = crypto.randomUUID().slice(0, 8);
    const visible = `Se ve en portada ${sufijo}`;
    const oculto = `Privado en curso ${sufijo}`;
    const id = await crearPendiente({ titleEs: visible });
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'start' });
    const privado = await crearPendiente({ titleEs: oculto, isPublic: '' });
    await adminPost(`/admin/pendientes/${privado}/accion`, { action: 'start' });

    const antes = await (await SELF.fetch(`${ORIGIN}/`)).text();
    expect(antes).toContain('Ahora mismo');
    expect(antes).toContain(visible);
    expect(antes).not.toContain(oculto);

    // Terminado deja de estar en curso, y la portada cacheada se entera.
    await adminPost(`/admin/pendientes/${id}/accion`, { action: 'complete' });
    const despues = await (await SELF.fetch(`${ORIGIN}/`)).text();
    expect(despues).not.toContain(visible);
  });
});
