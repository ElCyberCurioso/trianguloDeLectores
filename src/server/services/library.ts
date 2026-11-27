import type { Container } from './container';
import type { SessionUser } from '../lib/auth';
import type { LibraryPatch, LibraryRecord, LibrarySource, LibraryStatus } from '../../db/repos/library';
import type { MappedBook } from '../lib/mylibrary';
import { LIBRARY_SORT_DEFAULT } from '../lib/library-sort';
import { slugify } from '../lib/slug';
import { librarySearchSchema, type LibraryBookInput, type LibrarySearchInput } from '../../validation/schemas';
import { badRequest, conflict, notFound } from '../lib/http';
import { validateImage } from '../lib/images';
import { buildBookCoverKey, isSafeBookCoverKey } from '../lib/books';
import { lookupIsbn, fetchCover, type BookDraft } from '../lib/openlibrary';
import { parseIsbn } from '../lib/isbn';

/** Libros por tanda. Cada uno pide su edición, sus autores y su portada: seis
 * deja holgura bajo el techo de cincuenta peticiones aunque haya varios autores. */
const LOTE_PORTADAS = 6;

const EXT_BY_TYPE = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
} as const;

export interface LookupResult {
  draft: BookDraft;
  /** Si ya está en el catálogo, el registro existente. No se da de alta dos veces. */
  existing: LibraryRecord | null;
}

/**
 * Un libro para dar de alta: los campos de la ficha —los mismos que saca la
 * importación de MyLibrary, y por eso se heredan en vez de repetirse— más la
 * portada y de dónde viene.
 */
export interface NewBookInput extends MappedBook {
  coverKey: string | null;
  /** URL de portada de Open Library que el servidor descargará y guardará. */
  coverUrl?: string | null;
  source: LibrarySource;
}

/** Catálogo de la biblioteca física: alta por ISBN, portadas y edición. */
export class LibraryService {
  constructor(private readonly c: Container) {}

  /** Consulta Open Library y avisa si el libro ya estaba. */
  async lookup(rawIsbn: string): Promise<LookupResult> {
    const parsed = parseIsbn(rawIsbn);
    if (!parsed) throw badRequest('invalid_isbn', 'Ese número no es un ISBN válido');

    const existing = await this.c.library.findByIsbn13(parsed.isbn13);
    const draft = await lookupIsbn(parsed.isbn13);

    if (!draft) {
      // Sin ficha en Open Library el alta sigue siendo posible: se devuelve un
      // borrador con lo único que se sabe seguro, el ISBN.
      return {
        existing,
        draft: {
          isbn13: parsed.isbn13,
          isbn10: parsed.isbn10,
          title: '',
          subtitle: null,
          authors: null,
          publisher: null,
          publishedYear: null,
          pageCount: null,
          language: null,
          coverUrl: null,
        },
      };
    }
    return { draft, existing };
  }

  async create(input: NewBookInput, actor: SessionUser): Promise<string> {
    if (input.isbn13) {
      const existing = await this.c.library.findByIsbn13(input.isbn13);
      if (existing) throw conflict('duplicate_isbn', `Ese ISBN ya está en el catálogo como «${existing.title}»`);
    }

    // La portada de Open Library la baja el servidor y se guarda en R2: así no
    // se enlaza a un tercero desde el navegador (ni se le filtra la IP de quien
    // mira) y el catálogo sigue completo aunque ese servicio desaparezca.
    let coverKey = input.coverKey;
    if (!coverKey && input.coverUrl) coverKey = await this.importCover(input.coverUrl);

    const id = crypto.randomUUID();
    await this.c.library.create({
      id,
      isbn13: input.isbn13,
      isbn10: input.isbn10,
      title: input.title,
      subtitle: input.subtitle,
      authors: input.authors,
      publisher: input.publisher,
      publishedYear: input.publishedYear,
      pageCount: input.pageCount,
      language: input.language,
      coverKey,
      location: input.location,
      status: input.status,
      rating: input.rating,
      notes: input.notes,
      lentTo: input.lentTo ?? null,
      lentAt: input.lentAt ?? null,
      source: input.source,
      addedBy: actor.id,
    });

    await this.c.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'library.create',
      entityType: 'library_book',
      entityId: id,
      metadata: { isbn13: input.isbn13, source: input.source },
    });
    return id;
  }

  async update(id: string, patch: LibraryPatch, actor: SessionUser): Promise<void> {
    const book = await this.c.library.get(id);
    if (!book) throw notFound('El libro no existe');

    // Si cambia la portada, la anterior se va: R2 se cobra por lo almacenado.
    if (patch.coverKey !== undefined && book.coverKey && patch.coverKey !== book.coverKey) {
      await this.deleteCover(book.coverKey);
    }

    await this.c.library.update(id, patch);
    await this.c.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'library.update',
      entityType: 'library_book',
      entityId: id,
      metadata: { keys: Object.keys(patch) },
    });
  }

  async delete(id: string, actor: SessionUser): Promise<void> {
    const book = await this.c.library.get(id);
    if (!book) throw notFound('El libro no existe');

    await this.c.library.delete(id);
    if (book.coverKey) await this.deleteCover(book.coverKey);

    await this.c.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'library.delete',
      entityType: 'library_book',
      entityId: id,
      metadata: { title: book.title },
    });
  }

  /**
   * Portada subida a mano. Mismo pipeline que las portadas de las reseñas
   * —magic bytes, rango de dimensiones, clave generada en servidor— pero bajo
   * el prefijo privado `books/covers/`.
   */
  async uploadCover(file: File | Blob): Promise<string> {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = validateImage(bytes);
    if (!result.ok) throw badRequest('invalid_image', 'La imagen no es válida');

    const key = buildBookCoverKey(EXT_BY_TYPE[result.value.type]);
    await this.c.env.MEDIA.put(key, bytes, {
      httpMetadata: { contentType: result.value.type, cacheControl: 'private, max-age=0, no-store' },
    });
    return key;
  }

  /**
   * Guarda una portada para un libro, a partir de la imagen en crudo.
   *
   * Es la gemela de `DocumentService.setCover`: misma validación por magic
   * bytes, misma clave generada en servidor y mismo borrado de la anterior. La
   * usa la importación masiva, que trae las portadas ya decodificadas desde el
   * fichero de origen.
   */
  async setCover(bookId: string, bytes: Uint8Array, actor: SessionUser): Promise<string> {
    const book = await this.c.library.get(bookId);
    if (!book) throw notFound('El libro no existe');

    const result = validateImage(bytes);
    if (!result.ok) throw badRequest('invalid_image', 'La imagen de portada no es válida');

    const key = buildBookCoverKey(EXT_BY_TYPE[result.value.type]);
    await this.c.env.MEDIA.put(key, bytes, {
      httpMetadata: { contentType: result.value.type, cacheControl: 'private, max-age=0, no-store' },
    });

    const previous = book.coverKey;
    await this.c.library.update(bookId, { coverKey: key });
    if (previous && previous !== key) await this.deleteCover(previous);

    await this.c.audit.record({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'library.update',
      entityType: 'library_book',
      entityId: bookId,
      metadata: { cover: 'set', bytes: bytes.length },
    });
    return key;
  }

  /**
   * Una tanda de portadas que faltan, buscadas por ISBN en Open Library.
   *
   * Por el mismo camino que el alta por ISBN —`lookupIsbn` y la descarga
   * validada de `importCover`—, sin uno nuevo. Son dos peticiones por libro, y
   * el plan gratuito deja cincuenta por invocación: por eso va por tandas y el
   * navegador las encadena con el cursor. Una sola entrada de auditoría por
   * tanda, no una por libro, que serían doscientas para un clic.
   */
  async rellenarPortadas(
    desde: string | null,
    actor: SessionUser,
    lote = LOTE_PORTADAS,
  ): Promise<{ revisados: number; puestas: number; siguiente: string | null }> {
    const libros = await this.c.library.sinPortadaDesde(desde, lote);
    let puestas = 0;
    for (const libro of libros) {
      const ficha = await lookupIsbn(libro.isbn13).catch(() => null);
      if (!ficha?.coverUrl) continue;
      const clave = await this.importCover(ficha.coverUrl).catch(() => null);
      if (!clave) continue;
      await this.c.library.update(libro.id, { coverKey: clave });
      puestas += 1;
    }

    if (puestas) {
      await this.c.audit.record({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'library.update',
        entityType: 'library_book',
        entityId: 'lote',
        metadata: { cover: 'batch', revisados: libros.length, puestas },
      });
    }
    return {
      revisados: libros.length,
      puestas,
      siguiente: libros.length === lote ? libros[libros.length - 1]!.id : null,
    };
  }

  /** Sirve una portada privada. Nunca pasa por la ruta pública de medios. */
  async serveCover(key: string, request: Request): Promise<Response> {
    if (!isSafeBookCoverKey(key)) return new Response('Not found', { status: 404 });

    const object = await this.c.env.MEDIA.get(key, { onlyIf: request.headers });
    if (!object) return new Response('Not found', { status: 404 });

    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('etag', object.httpEtag);
    // Privada: se permite guardarla en el navegador, nunca en caché compartida.
    headers.set('Cache-Control', 'private, max-age=86400');
    headers.set('X-Content-Type-Options', 'nosniff');
    headers.set('Content-Disposition', 'inline');
    headers.set('Content-Security-Policy', "default-src 'none'; sandbox");

    if (!('body' in object) || object.body === null) return new Response(null, { status: 304, headers });
    return new Response(object.body, { headers });
  }

  private async importCover(url: string): Promise<string | null> {
    const bytes = await fetchCover(url);
    if (!bytes) return null;
    // Lo que baja de fuera pasa por la misma validación que lo que se sube: que
    // el origen sea conocido no lo convierte en una imagen válida.
    const result = validateImage(bytes);
    if (!result.ok) return null;

    const key = buildBookCoverKey(EXT_BY_TYPE[result.value.type]);
    await this.c.env.MEDIA.put(key, bytes, {
      httpMetadata: { contentType: result.value.type, cacheControl: 'private, max-age=0, no-store' },
    });
    return key;
  }

  private async deleteCover(key: string): Promise<void> {
    if (isSafeBookCoverKey(key)) await this.c.env.MEDIA.delete(key).catch(() => undefined);
  }
}

/**
 * Un libro sin ISBN que parece el mismo que otro ya catalogado.
 *
 * Mismo título y, si se escribió, mismo autor, comparados con `slugify()` en el
 * Worker y no en SQL: SQLite no toca los acentos, y «Amélie» y «amelie» tienen
 * que contar igual. Con ISBN no hace falta: el índice único ya lo decide.
 */
export function duplicadoSinIsbn(libros: LibraryRecord[], titulo: string, autores: string | null): LibraryRecord | null {
  const t = slugify(titulo);
  const a = autores ? slugify(autores) : '';
  if (!t) return null;
  return libros.find((l) => slugify(l.title) === t && (!a || slugify(l.authors ?? '') === a)) ?? null;
}

/**
 * La ficha de un libro a partir del formulario validado, con el ISBN ya
 * normalizado.
 *
 * Lo hacían igual, campo a campo, el alta y la edición de la web y del teléfono:
 * cuatro copias de lo mismo. El alta y la edición sólo difieren en lo que va
 * alrededor —la portada y de dónde viene el libro—, y eso lo pone cada caso.
 */
export function fichaDeLibro(datos: LibraryBookInput): MappedBook {
  const isbn = datos.isbn13 ? parseIsbn(datos.isbn13) : null;
  return {
    isbn13: isbn?.isbn13 ?? null,
    isbn10: isbn?.isbn10 ?? null,
    title: datos.title,
    subtitle: datos.subtitle ?? null,
    authors: datos.authors ?? null,
    publisher: datos.publisher ?? null,
    publishedYear: datos.publishedYear ?? null,
    pageCount: datos.pageCount ?? null,
    language: datos.language ?? null,
    location: datos.location ?? null,
    status: datos.status as LibraryStatus,
    rating: datos.rating ?? null,
    notes: datos.notes ?? null,
    ...prestamoDe(datos),
  };
}

/**
 * A quién y desde cuándo, **sólo si está prestado**.
 *
 * Fuera de ese estado se vacían las dos cosas: un libro devuelto no tiene que
 * seguir diciendo quién lo tuvo. Prestado y sin fecha, cuenta desde hoy, que
 * es lo que suele pasar: se marca al dejarlo.
 */
function prestamoDe(datos: LibraryBookInput): { lentTo: string | null; lentAt: number | null } {
  if (datos.status !== 'LENT') return { lentTo: null, lentAt: null };
  const dia = datos.lentAt ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(datos.lentAt) : null;
  const fecha = dia ? Date.UTC(Number(dia[1]), Number(dia[2]) - 1, Number(dia[3])) : NaN;
  return { lentTo: datos.lentTo || null, lentAt: Number.isFinite(fecha) ? fecha : Date.now() };
}

/**
 * Un alta: la ficha, la portada y el origen. Un libro con ISBN válido o con
 * portada de Open Library viene de allí; el resto se escribió a mano.
 */
export function altaDeLibro(datos: LibraryBookInput): NewBookInput {
  const ficha = fichaDeLibro(datos);
  return {
    ...ficha,
    coverKey: datos.coverKey || null,
    coverUrl: datos.coverUrl || null,
    source: datos.coverUrl || ficha.isbn13 ? 'OPENLIBRARY' : 'MANUAL',
  };
}

/**
 * La consulta del catálogo, leída de la dirección. Si algo no vale, la de por
 * omisión entera: el criterio de orden entra por una lista cerrada y nunca se
 * construye nada con lo que venga.
 */
export function consultaDeBiblioteca(param: (nombre: string) => string | undefined): LibrarySearchInput {
  const parsed = librarySearchSchema.safeParse({
    q: param('q') ?? '',
    status: param('status') ?? 'ALL',
    sort: param('sort') ?? LIBRARY_SORT_DEFAULT,
  });
  return parsed.success ? parsed.data : { q: undefined, status: 'ALL', sort: LIBRARY_SORT_DEFAULT };
}
