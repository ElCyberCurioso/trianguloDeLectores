import { pedir, rellenarSiVacio, traerPortadaAlFormulario, type Toast } from './lookup';

/**
 * Rellenar el alta de un pendiente pegando el enlace de su ficha.
 *
 * El servidor reconoce el enlace —IMDb o FilmAffinity—, lee la ficha y devuelve
 * los datos; aquí sólo se llevan al formulario. **No se guarda nada**: el
 * pendiente se crea con el botón de siempre, después de revisarlo.
 *
 * Mismas reglas que el buscador de fichas de las reseñas: sólo se rellena lo
 * que está vacío, porque lo escrito a mano manda, y la portada la baja el
 * servidor y la guarda en R2.
 */
interface FichaDeEnlace {
  enlace: string;
  titulo: string;
  tituloOriginal: string | null;
  creador: string | null;
  tipo: string;
  periodo: string;
  temporadas: number | null;
  portadaUrl: string | null;
}

export function initFichaDesdeEnlace(toast: Toast): void {
  const caja = document.querySelector<HTMLElement>('[data-ficha-enlace]');
  if (!caja) return;

  const input = caja.querySelector<HTMLInputElement>('[data-ficha-enlace-input]');
  const boton = caja.querySelector<HTMLButtonElement>('[data-ficha-enlace-go]');
  const form = caja.closest('form');
  if (!input || !boton || !form) return;

  /*
   * El tipo es un desplegable, y un desplegable nunca está vacío: siempre trae
   * el de por omisión. Para no pisar una elección hecha a mano, se apunta si
   * alguien lo ha cambiado; si no, manda lo que diga la ficha.
   */
  const tipo = form.querySelector<HTMLSelectElement>('#f-contentType');
  let tipoElegido = false;
  tipo?.addEventListener('change', (event) => {
    if (event.isTrusted) tipoElegido = true;
  });

  const aplicar = async (ficha: FichaDeEnlace) => {
    rellenarSiVacio(form, '#f-titleEs', ficha.titulo);
    rellenarSiVacio(form, '#f-titleOriginal', ficha.tituloOriginal);
    rellenarSiVacio(form, '#f-creator', ficha.creador);
    rellenarSiVacio(form, '#f-year', ficha.periodo || null);
    rellenarSiVacio(form, '#f-seasons', ficha.temporadas ? String(ficha.temporadas) : null);
    rellenarSiVacio(form, '#f-sourceUrl', ficha.enlace);

    if (tipo && !tipoElegido && tipo.value !== ficha.tipo && tipo.querySelector(`option[value="${ficha.tipo}"]`)) {
      tipo.value = ficha.tipo;
      // La isla de campos por tipo escucha este evento para destapar las
      // temporadas y el «o periodo» de una serie.
      tipo.dispatchEvent(new Event('change', { bubbles: true }));
    }

    input.value = '';

    const conPortada = form.querySelector<HTMLInputElement>('[data-cover-key]')?.value.trim();
    if (!ficha.portadaUrl || conPortada) {
      toast(conPortada ? 'Ficha rellenada. La portada que ya había se queda.' : 'Ficha rellenada. No trae portada.', 'ok');
      return;
    }

    toast('Trayendo la portada…', 'info', 3000);
    try {
      await traerPortadaAlFormulario(form, ficha.portadaUrl);
      toast('Ficha rellenada y portada guardada. Revísalo y añádelo a la lista.', 'ok');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se ha podido traer la portada.', 'error');
    }
  };

  const rellenar = async () => {
    const url = input.value.trim();
    if (!url) {
      toast('Pega primero el enlace de la ficha.', 'error');
      return;
    }
    boton.disabled = true;
    try {
      const data = await pedir<{ ficha: FichaDeEnlace }>('/admin/api/obras/enlace', { url }, form);
      await aplicar(data.ficha);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se ha podido leer la ficha.', 'error');
    } finally {
      boton.disabled = false;
    }
  };

  boton.addEventListener('click', () => void rellenar());

  // Sin esto, el Intro enviaría el formulario a medio rellenar: el campo vive
  // dentro de él y el navegador hace lo que hace.
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    void rellenar();
  });
}
