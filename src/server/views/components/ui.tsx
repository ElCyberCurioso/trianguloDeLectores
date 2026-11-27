import type { FC, PropsWithChildren } from 'hono/jsx';
import { formatScore } from '../../../types/domain';
import { Icon, type IconName } from './icons';

/**
 * La nota, en la presentación del brand kit: cifra grande sobre 10, con coma
 * decimal, y el denominador en gris al lado. Sustituye a las estrellas, que el
 * sistema no contempla («las notas van sobre 10, con coma»).
 *
 * El tamaño sigue nombrándose sm/md/lg para no cambiar la firma en las decenas
 * de sitios que la usan.
 */
export const StarRating: FC<{ rating: number; size?: 'sm' | 'md' | 'lg'; showValue?: boolean }> = ({
  rating,
  size = 'md',
}) => (
  <span class={`score score--${size}`}>
    <span class="score__value">{formatScore(rating)}</span>
    <span class="score__max" aria-hidden="true">
      / 10
    </span>
    <span class="visually-hidden">de 10</span>
  </span>
);

export type BadgeTone = 'neutral' | 'accent' | 'warn' | 'alert' | 'ok';

/**
 * Etiqueta de estado. Se escribía a mano en diez sitios —`<span class="badge
 * badge--…">`— y el componente no lo usaba nadie. [label] es para cuando lo que
 * se ve, un número suelto, no dice qué cuenta.
 */
export const Badge: FC<PropsWithChildren<{ tone?: BadgeTone; label?: string }>> = ({
  tone = 'neutral',
  label,
  children,
}) => (
  <span class={`badge badge--${tone}`} aria-label={label}>
    {children}
  </span>
);

/** Publicada o borrador. Lo enseñan igual el escritorio y la lista de reseñas. */
export const ReviewStatusBadge: FC<{ status: string }> = ({ status }) => (
  <Badge tone={status === 'PUBLISHED' ? 'ok' : 'neutral'}>{status === 'PUBLISHED' ? 'Publicada' : 'Borrador'}</Badge>
);

export const EmptyState: FC<{ title: string; hint?: string; icon?: IconName }> = ({
  title,
  hint,
  icon = 'book',
}) => (
  <div class="empty">
    <Icon name={icon} size={30} class="empty__icon" />
    <p class="empty__title">{title}</p>
    {hint ? <p class="empty__hint">{hint}</p> : null}
  </div>
);

export interface PaginationProps {
  page: number;
  totalPages: number;
  /** función que construye la URL de una página */
  hrefFor: (page: number) => string;
}

export const Pagination: FC<PaginationProps> = ({ page, totalPages, hrefFor }) => {
  if (totalPages <= 1) return null;
  const windowSize = 2;
  const pages: number[] = [];
  for (let p = Math.max(1, page - windowSize); p <= Math.min(totalPages, page + windowSize); p++) pages.push(p);

  return (
    <nav class="pagination" aria-label="Paginación">
      <a
        class={`pagination__step${page <= 1 ? ' is-disabled' : ''}`}
        href={page > 1 ? hrefFor(page - 1) : '#'}
        rel="prev"
        aria-disabled={page <= 1 ? 'true' : 'false'}
      >
        Anterior
      </a>
      {pages[0]! > 1 ? (
        <>
          <a class="pagination__page" href={hrefFor(1)}>
            1
          </a>
          {pages[0]! > 2 ? <span class="pagination__gap">…</span> : null}
        </>
      ) : null}
      {pages.map((p) => (
        <a
          class={`pagination__page${p === page ? ' is-current' : ''}`}
          href={hrefFor(p)}
          aria-current={p === page ? 'page' : undefined}
        >
          {p}
        </a>
      ))}
      {pages[pages.length - 1]! < totalPages ? (
        <>
          {pages[pages.length - 1]! < totalPages - 1 ? <span class="pagination__gap">…</span> : null}
          <a class="pagination__page" href={hrefFor(totalPages)}>
            {totalPages}
          </a>
        </>
      ) : null}
      <a
        class={`pagination__step${page >= totalPages ? ' is-disabled' : ''}`}
        href={page < totalPages ? hrefFor(page + 1) : '#'}
        rel="next"
        aria-disabled={page >= totalPages ? 'true' : 'false'}
      >
        Siguiente
      </a>
    </nav>
  );
};


/** Fecha legible en español. Los timestamps son epoch ms en UTC. */
/**
 * Tamaño legible, con coma decimal: «640 kB», «12,4 MB». Lo usan la estantería
 * de PDF y los dos listados de copias, que tenían cada uno su versión.
 */
export function formatBytes(bytes: number): string {
  const kb = bytes / 1024;
  return kb >= 1024 ? `${(kb / 1024).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(kb))} kB`;
}

export function formatDate(ts: number | null | undefined): string {
  if (!ts) return '';
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Madrid',
  }).format(new Date(ts));
}

export function formatDateTime(ts: number | null | undefined): string {
  if (!ts) return '';
  return new Intl.DateTimeFormat('es-ES', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Madrid',
  }).format(new Date(ts));
}

export function isoDate(ts: number | null | undefined): string | undefined {
  return ts ? new Date(ts).toISOString() : undefined;
}

/**
 * Hueco del widget de Turnstile.
 *
 * Dos cosas que no son adorno:
 *
 *   - **El hueco existe antes de que llegue el widget** (`.turnstile-slot`, de
 *     altura fija). Lo que se inserta después del primer pintado no puede
 *     empujar el botón de enviar hacia abajo.
 *   - **Lleva dentro un aviso oculto.** Si el script de Cloudflare no carga
 *     —una extensión que lo bloquea, la red, el modo estricto de un navegador—
 *     el recuadro no aparece, el formulario se envía sin token y el servidor lo
 *     rechaza. Sin este aviso eso es un callejón sin salida: no se ve nada y el
 *     error no dice qué hacer. El JavaScript lo destapa cuando detecta que el
 *     widget no ha llegado.
 *
 * `data-refresh-expired="auto"` es explícito a propósito: el token caduca a los
 * cinco minutos, y quien deja el formulario abierto se encontraba con un fallo
 * de verificación sin haber tocado nada.
 */
export const TurnstileSlot: FC<{ siteKey: string }> = ({ siteKey }) => (
  <div class="turnstile-slot">
    <div
      class="cf-turnstile"
      data-sitekey={siteKey}
      data-theme="auto"
      data-size="normal"
      data-refresh-expired="auto"
    />
    <p class="turnstile-slot__fallback" data-turnstile-fallback hidden role="alert">
      No se ha podido cargar la comprobación anti-bot de Cloudflare. Suele bloquearla una extensión del
      navegador o el bloqueo de rastreadores. Desactívalo para este sitio y recarga la página.
    </p>
  </div>
);

// ------------------------------------------------- piezas de formulario --

export const CsrfField: FC<{ token: string }> = ({ token }) => (
  <input type="hidden" name="_csrf" value={token} />
);

export const Field: FC<
  PropsWithChildren<{ label: string; name: string; hint?: string; error?: string; required?: boolean }>
> = ({ label, name, hint, error, required, children }) => (
  <div class={`field${error ? ' field--error' : ''}`}>
    <label class="field__label" for={`f-${name}`}>
      {label}
      {required ? <span class="field__req" aria-hidden="true"> *</span> : null}
    </label>
    {children}
    {hint ? <p class="field__hint">{hint}</p> : null}
    {error ? (
      <p class="field__error" role="alert">
        {error}
      </p>
    ) : null}
  </div>
);

export const Flash: FC<{ kind: 'ok' | 'error'; message: string }> = ({ kind, message }) => (
  <p class={`flash flash--${kind}`} role={kind === 'error' ? 'alert' : 'status'}>
    {message}
  </p>
);
