/**
 * «Buscar las portadas que faltan»: encadena tandas hasta revisar todos los
 * libros con ISBN y sin portada.
 *
 * El servidor hace cada tanda —Open Library y R2 los toca él, no el navegador—
 * y devuelve un cursor; aquí sólo se va pidiendo la siguiente y se cuenta. Al
 * acabar se recarga la página para enseñar las portadas nuevas.
 */
type Api = <T>(url: string, options?: RequestInit) => Promise<T>;
type Toast = (message: string, kind?: 'ok' | 'error' | 'info') => void;

export function initPortadasEnLote(api: Api, toast: Toast): void {
  const boton = document.querySelector<HTMLButtonElement>('[data-fill-covers]');
  const estado = document.querySelector<HTMLElement>('[data-fill-covers-status]');
  if (!boton) return;
  boton.hidden = false;

  boton.addEventListener('click', async () => {
    boton.disabled = true;
    if (estado) estado.hidden = false;
    let desde: string | null = null;
    let revisados = 0;
    let puestas = 0;
    try {
      do {
        const tanda: { revisados: number; puestas: number; siguiente: string | null } = await api(
          '/api/biblioteca/portadas',
          { method: 'POST', body: JSON.stringify({ desde }) },
        );
        revisados += tanda.revisados;
        puestas += tanda.puestas;
        desde = tanda.siguiente;
        if (estado) estado.textContent = `Revisados ${revisados} · portadas nuevas ${puestas}…`;
      } while (desde);

      // Lo que Open Library no tiene se queda sin portada, y se dice: si no,
      // el botón volvería a salir y parecería que no ha hecho nada.
      const sinEncontrar = revisados - puestas;
      toast(
        puestas
          ? `${puestas} portadas nuevas.${sinEncontrar ? ` De ${sinEncontrar} libros Open Library no tiene ninguna.` : ''}`
          : 'Open Library no tiene portada de ninguno de los que faltaban.',
        puestas ? 'ok' : 'info',
      );
      if (puestas) window.setTimeout(() => window.location.reload(), 1200);
    } catch {
      toast('Se ha cortado a medias. Las que ya estaban puestas se quedan; vuelve a pulsar para seguir.', 'error');
    } finally {
      boton.disabled = false;
    }
  });
}
