/**
 * Lo del lector web que no toca el navegador: la cuenta de los rectángulos, la
 * búsqueda, los enlaces que se pueden abrir y el Markdown de las notas.
 *
 * Aparte de `lector-extras.ts` para poder probarlo en Node: el programa de los
 * tests no lleva `lib.DOM`, y no debe llevarlo para que algo de navegador no se
 * cuele en el código de herramientas.
 */

export interface VistaPdf {
  width: number;
  height: number;
  convertToViewportRectangle(rect: number[]): number[];
  convertToViewportPoint(x: number, y: number): number[];
}

export interface AnotacionLector {
  page: number;
  kind: 'HIGHLIGHT' | 'NOTE';
  quote: string | null;
  body: string | null;
}

/**
 * Del rectángulo del PDF al 0..1 de la página.
 *
 * `convertToViewportRectangle` es quien sabe de esto: aplica el giro de la
 * página y el origen del recorte, que no siempre es el cero. Hacer la cuenta a
 * mano deja las notas de un documento apaisado en el margen equivocado.
 */
export function rectFromPdf(
  rect: number[] | null | undefined,
  viewport: VistaPdf,
): { x: number; y: number; w: number; h: number } | null {
  if (!rect || rect.length < 4 || !viewport.width || !viewport.height) return null;

  const [x1, y1, x2, y2] = viewport.convertToViewportRectangle(rect);
  if (![x1, y1, x2, y2].every((value) => Number.isFinite(value))) return null;

  const clamp = (value: number) => Math.min(1, Math.max(0, value));
  const x = clamp(Math.min(x1!, x2!) / viewport.width);
  const y = clamp(Math.min(y1!, y2!) / viewport.height);
  const w = clamp(Math.abs(x2! - x1!) / viewport.width);
  const h = clamp(Math.abs(y2! - y1!) / viewport.height);
  if (w <= 0 || h <= 0) return null;

  return { x, y, w, h };
}

/** Sin tildes, sin mayúsculas y con las ligaduras deshechas, como en el teléfono. */
export function normalizar(texto: string): string {
  return texto.normalize('NFKD').replace(/\p{Mn}+/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Web o correo y nada más, como en el teléfono. Lista blanca, no negra. */
export function urlSegura(url: string | null | undefined): string | null {
  const limpia = (url ?? '').trim();
  const esquema = limpia.slice(0, Math.max(0, limpia.indexOf(':'))).toLowerCase();
  if (!['http', 'https', 'mailto'].includes(esquema)) return null;
  if (limpia.length <= esquema.length + 1 || /[\s\p{Cc}]/u.test(limpia)) return null;
  return limpia;
}

/**
 * Las notas y subrayados en Markdown, por página: el mismo formato que exporta
 * el teléfono, para que dé igual desde dónde se saquen.
 */
export function notasEnMarkdown(titulo: string, anotaciones: AnotacionLector[]): string {
  const lineas = [`# ${titulo.trim() || 'Sin título'}`];
  const porPagina = new Map<number, AnotacionLector[]>();
  for (const a of anotaciones) porPagina.set(a.page, [...(porPagina.get(a.page) ?? []), a]);

  [...porPagina.keys()].sort((a, b) => a - b).forEach((pagina) => {
    lineas.push('', `## Página ${pagina}`);
    for (const a of porPagina.get(pagina)!) {
      const cita = a.quote?.trim();
      const texto = a.body?.trim();
      if (cita) lineas.push('', ...cita.split('\n').map((l) => `> ${l.trim()}`));
      else if (a.kind === 'HIGHLIGHT' && !texto) lineas.push('', '> (zona subrayada, sin texto)');
      if (texto) lineas.push('', texto);
    }
  });
  return `${lineas.join('\n')}\n`;
}
