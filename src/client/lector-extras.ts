/**
 * Lo que el lector de PDF del teléfono tenía y el de la web no: buscar dentro
 * del documento, su índice, el color del papel, seguir sus enlaces y llevarse
 * las notas en Markdown.
 *
 * Vive aparte de `books.ts` para no engordar un fichero que ya pasaba de las
 * mil líneas. El lector le pasa lo que necesita —el documento, las páginas y
 * sus anotaciones— y le avisa cada vez que pinta una página, porque al cambiar
 * el zoom las páginas se rehacen y los enlaces y los resaltados con ellas.
 *
 * Las reglas son las de la aplicación: la búsqueda no distingue tildes ni
 * mayúsculas, un enlace externo se confirma con la dirección a la vista y sólo
 * si es web o correo, y seguir uno interno deja un botón para volver.
 */

import {
  normalizar,
  notasEnMarkdown,
  rectFromPdf,
  urlSegura,
  type AnotacionLector,
  type VistaPdf,
} from './lector-puro';

export { rectFromPdf };
export type { AnotacionLector, VistaPdf };

export interface PaginaPdf {
  getViewport(options: { scale: number }): VistaPdf;
  getTextContent(): Promise<{ items: { str?: string; hasEOL?: boolean }[] }>;
  getAnnotations(options?: { intent?: string }): Promise<{ subtype?: string; rect?: number[] | null; dest?: unknown; url?: string | null }[]>;
}

interface EntradaPdf { title: string; dest: unknown; items?: EntradaPdf[] }

export interface DocumentoPdf {
  numPages: number;
  getPage(number: number): Promise<PaginaPdf>;
  getOutline(): Promise<EntradaPdf[] | null>;
  getDestination(name: string): Promise<unknown[] | null>;
  getPageIndex(ref: unknown): Promise<number>;
}

export interface ContextoLector {
  root: HTMLElement;
  pane: HTMLElement;
  documento: DocumentoPdf;
  seccion(page: number): HTMLElement | undefined;
  anotaciones(): AnotacionLector[];
  toast(message: string, kind?: 'ok' | 'error' | 'info'): void;
}

const MAX_RESULTADOS = 500;
const PAPELES = ['blanco', 'sepia', 'noche'] as const;
type Papel = (typeof PAPELES)[number];

export function initLectorExtras(ctx: ContextoLector): {
  alPintarPagina(numero: number, seccion: HTMLElement, pagina: PaginaPdf, vista: VistaPdf): Promise<void>;
} {
  const { root, pane, documento, toast } = ctx;

  // ------------------------------------------------------------ papel --
  /*
   * El color del papel, como una clase en el lector: el filtro lo pone la CSS
   * sobre el lienzo, nunca un `style=` —la CSP no lleva `unsafe-inline`—, y lo
   * que va encima —los subrayados— no pasa por él.
   */
  const selectorPapel = root.querySelector<HTMLSelectElement>('[data-papel]');
  const ponerPapel = (papel: Papel) => {
    PAPELES.forEach((p) => root.classList.toggle(`reader--papel-${p}`, p === papel && p !== 'blanco'));
    if (selectorPapel) selectorPapel.value = papel;
  };
  let papelGuardado: string | null = null;
  try { papelGuardado = window.localStorage.getItem('tdl:papel'); } catch { /* sin almacenamiento */ }
  ponerPapel(PAPELES.includes(papelGuardado as Papel) ? (papelGuardado as Papel) : 'blanco');
  selectorPapel?.addEventListener('change', () => {
    const papel = PAPELES.includes(selectorPapel.value as Papel) ? (selectorPapel.value as Papel) : 'blanco';
    ponerPapel(papel);
    try { window.localStorage.setItem('tdl:papel', papel); } catch { /* sin almacenamiento */ }
  });

  // ------------------------------------------------- destinos y vuelta --
  /** De un destino de pdf.js —con nombre o directo— a página y altura (0..1). */
  async function resolverDestino(destino: unknown): Promise<{ pagina: number; altura: number | null } | null> {
    try {
      const explicito = typeof destino === 'string' ? await documento.getDestination(destino) : destino;
      if (!Array.isArray(explicito) || !explicito.length) return null;
      const ref = explicito[0];
      const indice = typeof ref === 'number' ? ref : await documento.getPageIndex(ref);
      if (!Number.isInteger(indice) || indice < 0 || indice >= documento.numPages) return null;

      // Sólo «XYZ» y «FitH» llevan altura; el resto, al principio de la página.
      const modo = (explicito[1] as { name?: string } | undefined)?.name;
      const arriba = modo === 'XYZ' ? explicito[3] : modo === 'FitH' || modo === 'FitBH' ? explicito[2] : null;
      let altura: number | null = null;
      if (typeof arriba === 'number') {
        const pagina = await documento.getPage(indice + 1);
        const vista = pagina.getViewport({ scale: 1 });
        const [, y] = vista.convertToViewportPoint(0, arriba);
        if (Number.isFinite(y) && vista.height) altura = Math.min(1, Math.max(0, y! / vista.height));
      }
      return { pagina: indice + 1, altura };
    } catch {
      return null;
    }
  }

  function irA(pagina: number, altura: number | null = null): void {
    const seccion = ctx.seccion(pagina);
    if (!seccion) return;
    const arriba = seccion.offsetTop - pane.offsetTop;
    // Con altura, un poco por encima del destino: pegado al borde no se ve que
    // es ese renglón.
    pane.scrollTop = altura === null ? arriba : Math.max(0, arriba + altura * seccion.offsetHeight - pane.clientHeight * 0.1);
  }

  const botonVolver = root.querySelector<HTMLButtonElement>('[data-volver]');
  const paginaVolver = root.querySelector<HTMLElement>('[data-volver-pagina]');
  let volverA: number | null = null;

  /** Recuerda por dónde se iba antes de seguir un enlace. Una nota al pie es ir y volver. */
  function recordarRegreso(): void {
    volverA = pane.scrollTop;
    const actual = [...pane.querySelectorAll<HTMLElement>('.pdfpage')].find((s) => s.offsetTop - pane.offsetTop + s.offsetHeight > pane.scrollTop);
    if (paginaVolver) paginaVolver.textContent = actual?.dataset.pageNumber ?? '';
    if (botonVolver) botonVolver.hidden = false;
  }
  botonVolver?.addEventListener('click', () => {
    if (volverA !== null) pane.scrollTop = volverA;
    volverA = null;
    botonVolver.hidden = true;
  });

  // ----------------------------------------------------------- índice --
  const caja = root.querySelector<HTMLElement>('[data-outline]');
  const listaIndice = root.querySelector<HTMLElement>('[data-outline-list]');
  void (async () => {
    const indice = await documento.getOutline().catch(() => null);
    if (!caja || !listaIndice || !indice?.length) return;
    let cuantas = 0;
    const pintar = (entradas: EntradaPdf[], nivel: number, destino: HTMLElement) => {
      for (const entrada of entradas) {
        // Tope de entradas y de nivel: un índice es una lista de un fichero de
        // fuera, y uno roto o enorme no puede colgar el lector.
        if (cuantas++ >= 3000 || nivel > 12) return;
        const item = document.createElement('li');
        const boton = document.createElement('button');
        boton.type = 'button';
        boton.className = `outline__item outline__item--nivel-${Math.min(nivel, 4)}`;
        boton.textContent = (entrada.title || 'Sin título').replace(/\s+/g, ' ').trim();
        boton.addEventListener('click', async () => {
          const sitio = await resolverDestino(entrada.dest);
          if (sitio) irA(sitio.pagina, sitio.altura);
        });
        item.appendChild(boton);
        destino.appendChild(item);
        if (entrada.items?.length) pintar(entrada.items, nivel + 1, destino);
      }
    };
    pintar(indice, 0, listaIndice);
    caja.hidden = false;
  })();

  // ---------------------------------------------------------- búsqueda --
  const barraBusqueda = root.querySelector<HTMLElement>('[data-search-bar]');
  const campoBusqueda = root.querySelector<HTMLInputElement>('[data-search-input]');
  const cuenta = root.querySelector<HTMLElement>('[data-search-count]');
  const textos = new Map<number, string>();
  let resultados: number[] = [];
  let actual = -1;
  let consulta = '';
  let busqueda = 0;

  async function textoDe(numero: number): Promise<string> {
    const guardado = textos.get(numero);
    if (guardado !== undefined) return guardado;
    try {
      const pagina = await documento.getPage(numero);
      const contenido = await pagina.getTextContent();
      const texto = normalizar(contenido.items.map((i) => `${i.str ?? ''}${i.hasEOL ? ' ' : ''}`).join(''));
      textos.set(numero, texto);
      return texto;
    } catch {
      textos.set(numero, '');
      return '';
    }
  }

  /** Marca en una página pintada los fragmentos que contienen lo buscado. */
  function resaltar(seccion: HTMLElement, numero: number): void {
    seccion.querySelectorAll('.pdfpage__text .hallado').forEach((s) => s.classList.remove('hallado', 'hallado--actual'));
    if (!consulta) return;
    const fragmentos = [...seccion.querySelectorAll<HTMLElement>('.pdfpage__text span')]
      .filter((s) => !s.children.length && normalizar(s.textContent ?? '').includes(consulta));
    fragmentos.forEach((s) => s.classList.add('hallado'));
    // El resultado actual es la n-ésima aparición de esta página.
    if (resultados[actual] === numero) {
      const enEstaPagina = resultados.slice(0, actual).filter((p) => p === numero).length;
      fragmentos[Math.min(enEstaPagina, fragmentos.length - 1)]?.classList.add('hallado--actual');
    }
  }

  function decir(texto: string): void {
    if (cuenta) cuenta.textContent = texto;
  }

  async function mostrar(posicion: number): Promise<void> {
    if (!resultados.length) return;
    actual = (posicion + resultados.length) % resultados.length;
    const pagina = resultados[actual]!;
    irA(pagina);
    decir(`${actual + 1} de ${resultados.length}`);
    const seccion = ctx.seccion(pagina);
    if (seccion) resaltar(seccion, pagina);
    seccion?.querySelector('.hallado--actual')?.scrollIntoView({ block: 'center' });
  }

  /*
   * Busca página a página y enseña los resultados según llegan. Se busca al
   * pulsar Intro, no a cada letra: recorrer un libro por cada pulsación sería
   * gastar para enseñar «ca», «cas» y «casa», que nadie ha pedido.
   */
  async function buscar(): Promise<void> {
    consulta = normalizar(campoBusqueda?.value ?? '');
    const esta = ++busqueda;
    resultados = [];
    actual = -1;
    pane.querySelectorAll('.pdfpage').forEach((s) => resaltar(s as HTMLElement, Number((s as HTMLElement).dataset.pageNumber)));
    if (consulta.length < 2) {
      decir(consulta ? 'Escribe al menos dos letras' : '');
      return;
    }
    let conTexto = false;
    for (let numero = 1; numero <= documento.numPages; numero += 1) {
      if (esta !== busqueda) return;
      const texto = await textoDe(numero);
      if (texto) conTexto = true;
      for (let desde = texto.indexOf(consulta); desde >= 0; desde = texto.indexOf(consulta, desde + consulta.length)) {
        resultados.push(numero);
        if (resultados.length >= MAX_RESULTADOS) break;
      }
      if (resultados.length >= MAX_RESULTADOS) break;
      if (numero % 10 === 0) decir(`Buscando… página ${numero} de ${documento.numPages} · ${resultados.length}`);
      if (resultados.length && actual < 0) await mostrar(0);
    }
    if (esta !== busqueda) return;
    if (!resultados.length) {
      decir(conTexto ? 'Sin resultados' : 'Este documento no lleva texto: es una imagen escaneada');
      return;
    }
    if (actual < 0) await mostrar(0);
    else decir(`${actual + 1} de ${resultados.length}${resultados.length >= MAX_RESULTADOS ? '+' : ''}`);
  }

  root.querySelector('[data-toggle-search]')?.addEventListener('click', () => {
    if (!barraBusqueda) return;
    barraBusqueda.hidden = !barraBusqueda.hidden;
    if (!barraBusqueda.hidden) campoBusqueda?.focus();
  });
  campoBusqueda?.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (normalizar(campoBusqueda.value) === consulta && resultados.length) void mostrar(actual + (event.shiftKey ? -1 : 1));
      else void buscar();
    } else if (event.key === 'Escape' && barraBusqueda) {
      barraBusqueda.hidden = true;
    }
  });
  root.querySelector('[data-search-next]')?.addEventListener('click', () => void mostrar(actual + 1));
  root.querySelector('[data-search-prev]')?.addEventListener('click', () => void mostrar(actual - 1));
  root.querySelector('[data-search-close]')?.addEventListener('click', () => {
    if (barraBusqueda) barraBusqueda.hidden = true;
  });

  // --------------------------------------------------------- exportar --
  root.querySelector('[data-export-notes]')?.addEventListener('click', () => {
    const anotaciones = ctx.anotaciones();
    if (!anotaciones.length) {
      toast('Todavía no hay notas ni subrayados que exportar.', 'info');
      return;
    }
    const titulo = root.querySelector('.reader__title')?.textContent ?? 'Notas';
    const fichero = new Blob([notasEnMarkdown(titulo, anotaciones)], { type: 'text/markdown;charset=utf-8' });
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(fichero);
    enlace.download = `notas-${normalizar(titulo).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'documento'}.md`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    window.setTimeout(() => URL.revokeObjectURL(enlace.href), 1000);
  });

  // -------------------------------------------------- al pintar página --
  return {
    async alPintarPagina(numero, seccion, pagina, vista) {
      resaltar(seccion, numero);

      /*
       * Los enlaces del PDF, en una capa encima del texto.
       *
       * La capa no recibe toques; sólo los reciben los enlaces, así que
       * seleccionar texto para subrayar sigue funcionando entre uno y otro.
       */
      seccion.querySelector('.pdfpage__links')?.remove();
      let crudas: Awaited<ReturnType<PaginaPdf['getAnnotations']>>;
      try {
        crudas = await pagina.getAnnotations({ intent: 'display' });
      } catch {
        return;
      }
      const enlaces = crudas.filter((a) => a.subtype === 'Link');
      if (!enlaces.length) return;

      const capa = document.createElement('div');
      capa.className = 'pdfpage__links';
      for (const enlace of enlaces) {
        const rect = rectFromPdf(enlace.rect, vista);
        const externa = urlSegura(enlace.url);
        if (!rect || (!externa && enlace.dest === undefined)) continue;

        const zona = document.createElement('a');
        zona.className = 'pdflink';
        zona.href = externa ?? '#';
        zona.setAttribute('aria-label', externa ? `Enlace a ${externa}` : 'Ir a otro sitio del documento');
        zona.style.left = `${rect.x * 100}%`;
        zona.style.top = `${rect.y * 100}%`;
        zona.style.width = `${rect.w * 100}%`;
        zona.style.height = `${rect.h * 100}%`;
        zona.addEventListener('click', async (event) => {
          event.preventDefault();
          if (externa) {
            // Un PDF es un fichero de fuera y el texto de un enlace no tiene
            // por qué decir a dónde lleva: se enseña la dirección entera.
            if (window.confirm(`Abrir fuera del lector:\n\n${externa}`)) window.open(externa, '_blank', 'noopener,noreferrer');
            return;
          }
          const sitio = await resolverDestino(enlace.dest);
          if (!sitio) return;
          recordarRegreso();
          irA(sitio.pagina, sitio.altura);
        });
        capa.appendChild(zona);
      }
      if (capa.childElementCount) seccion.appendChild(capa);
    },
  };
}
