import type { Context } from 'hono';
import type { AppEnv } from '../../types/env';
import { watchlistInputSchema, type WatchlistInput } from '../../validation/schemas';
import * as F from './form';
import { parseYearRange } from './year';

/**
 * Las columnas de un pendiente que salen del formulario, ya validado.
 *
 * Estaban escritas tres veces campo a campo —al crear, al editar y al devolver
 * el formulario con errores— y por eso el periodo y las temporadas hubo que
 * meterlos en tres sitios. Lo que no sale del formulario —el id, quién lo creó,
 * las fechas, el enlace con su reseña— lo pone cada caso.
 *
 * Los booleanos se guardan como 0 y 1, y un enlace vacío es «sin enlace», no
 * la cadena vacía.
 */
export function columnasDePendiente(input: WatchlistInput) {
  return {
    titleEs: input.titleEs,
    titleOriginal: input.titleOriginal ?? null,
    contentType: input.contentType,
    categoryId: input.categoryId ?? null,
    year: input.year ?? null,
    yearEnd: input.yearEnd ?? null,
    yearOngoing: input.yearOngoing ? 1 : 0,
    seasons: input.seasons ?? null,
    creator: input.creator ?? null,
    note: input.note ?? null,
    sourceUrl: input.sourceUrl && input.sourceUrl.length ? input.sourceUrl : null,
    priority: input.priority,
    status: input.status,
    isPublic: input.isPublic ? 1 : 0,
    coverKey: input.coverKey ?? null,
    coverAlt: input.coverAlt ?? null,
    sortOrder: input.sortOrder,
  };
}

/**
 * Del formulario al esquema de dominio. Lo leen igual el panel y la página
 * pública de pendientes, que tenían cada uno su copia.
 *
 * El año llega como **texto** —«2020-2022», «2023-actualidad»— y se traduce
 * aquí a los tres campos que se guardan. La traducción vive en el adaptador del
 * formulario y no en el esquema a propósito: el esquema valida lo que se guarda,
 * y cómo se escriba una fecha en un `input` es cosa de quien lee el formulario.
 */
export async function leerFormularioPendiente(c: Context<AppEnv>) {
  const body = await c.req.parseBody({ all: true });
  const periodo = parseYearRange(F.str(body, 'year', 40));

  return watchlistInputSchema.safeParse({
    titleEs: F.strOrEmpty(body, 'titleEs', 200),
    titleOriginal: F.str(body, 'titleOriginal', 200),
    contentType: F.str(body, 'contentType', 20),
    categoryId: F.str(body, 'categoryId', 40) ?? null,
    year: periodo.year,
    yearEnd: periodo.yearEnd,
    yearOngoing: periodo.yearOngoing,
    seasons: F.num(body, 'seasons') ?? null,
    creator: F.str(body, 'creator', 200),
    note: F.str(body, 'note', 500),
    sourceUrl: F.str(body, 'sourceUrl', 500) ?? '',
    priority: F.str(body, 'priority', 10) ?? 'MEDIUM',
    status: F.str(body, 'status', 20) ?? 'PENDING',
    isPublic: F.bool(body, 'isPublic'),
    coverKey: F.str(body, 'coverKey', 120) ?? null,
    coverAlt: F.str(body, 'coverAlt', 200),
    sortOrder: F.num(body, 'sortOrder') ?? 0,
  });
}
