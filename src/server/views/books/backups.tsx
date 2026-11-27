import type { FC } from 'hono/jsx';
import { Icon } from '../components/icons';
import { BACKUP_RETENTION_DAYS } from '../../services/backup';
import { ListaDeCopias } from '../components/backup-list';

export const BackupsPage: FC<{
  backups: { key: string; day: string; size: number }[];
  csrfToken: string | null;
}> = ({ backups, csrfToken }) => (
  <>
    <section class="section-rule">
      <h1 class="page-title">Copias de seguridad</h1>
      <p class="page-lead">
        Cada madrugada se guarda un volcado del catálogo, las fichas de los PDF, el progreso de lectura y las
        anotaciones. Se conservan {BACKUP_RETENTION_DAYS} días. Los ficheros PDF no entran: ya están en R2.
      </p>
    </section>

    <form method="post" action="/copias/ahora" class="library__actions">
      <input type="hidden" name="_csrf" value={csrfToken ?? ''} />
      <button class="btn btn--ghost" type="submit">
        <Icon name="download" size={14} />
        <span>Hacer una copia ahora</span>
      </button>
    </form>

    <ListaDeCopias backups={backups} base="/copias" />
  </>
);
