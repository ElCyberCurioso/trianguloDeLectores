import type { FC } from 'hono/jsx';
import { Icon } from './icons';
import { formatBytes } from './ui';

/**
 * El listado de copias de seguridad, con su enlace de descarga.
 *
 * Lo enseñan el panel del sitio y la biblioteca privada, cada uno con sus
 * copias y bajo su propia ruta —[base]—, porque son dos aplicaciones y ninguna
 * sirve lo de la otra. Era el mismo marcado copiado en las dos pantallas.
 */
export const ListaDeCopias: FC<{ backups: { day: string; size: number }[]; base: string }> = ({ backups, base }) =>
  backups.length === 0 ? (
    <p class="empty">Todavía no hay ninguna copia. La primera se hará esta noche.</p>
  ) : (
    <ul class="backuplist">
      {backups.map((backup) => (
        <li class="backup">
          <span class="backup__day">{backup.day}</span>
          <span class="backup__size">{formatBytes(backup.size)}</span>
          <a class="btn btn--ghost btn--sm" href={`${base}/${backup.day}`} download>
            <Icon name="download" size={13} />
            <span>Descargar</span>
          </a>
        </li>
      ))}
    </ul>
  );
