import type { FC } from 'hono/jsx';
import { IMAGE_ACCEPT, MAX_IMAGE_BYTES } from '../../lib/images';
import { Field } from './ui';

/**
 * El panel de portada de una ficha: vista previa, subida, quitar y texto
 * alternativo.
 *
 * Lo comparten el editor de reseñas y el formulario de pendientes, que eran dos
 * copias del mismo marcado —con la pista de formatos sólo en una—. La isla
 * `cover-uploader` lo encuentra por sus `data-*`, y el buscador de fichas y el
 * alta por enlace dejan aquí la portada que traen: cambiar uno de esos atributos
 * es romper los tres.
 */
export const CoverPanel: FC<{ coverUrl: string | null; coverKey: string | null; coverAlt: string | null }> = ({
  coverUrl,
  coverKey,
  coverAlt,
}) => (
  <section class="panel">
    <h2 class="panel__title">Portada</h2>
    <div class="cover-uploader" data-cover-uploader>
      <div class="cover-uploader__preview">
        {coverUrl ? (
          <img src={coverUrl} alt="Portada actual" data-cover-preview width="200" height="300" />
        ) : (
          <div class="cover-uploader__empty" data-cover-preview-empty>
            Sin portada
          </div>
        )}
      </div>
      <input type="hidden" name="coverKey" value={coverKey ?? ''} data-cover-key />
      <label class="btn btn--ghost btn--block">
        <span>Subir imagen</span>
        <input type="file" class="visually-hidden" accept={IMAGE_ACCEPT} data-cover-input />
      </label>
      <button type="button" class="btn btn--link" data-cover-remove>
        Quitar portada
      </button>
      <p class="field__hint">JPEG, PNG, WebP o AVIF. Máximo {Math.round(MAX_IMAGE_BYTES / (1024 * 1024))} MB.</p>
      <Field label="Texto alternativo" name="coverAlt">
        <input id="f-coverAlt" class="input" type="text" name="coverAlt" value={coverAlt ?? ''} maxlength={200} />
      </Field>
    </div>
  </section>
);
