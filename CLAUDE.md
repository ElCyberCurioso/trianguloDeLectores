# Triángulo de Lectores — notas para trabajar en este repositorio

Aplicación de reseñas construida **para Cloudflare Workers desde el diseño**.
Antes de tocar nada, lee el README: explica la arquitectura y el porqué de cada
decisión. Estas son las reglas que no se negocian.

## Reglas del runtime

- **Sin APIs de Node en `src/server`, `src/db` y `src/do`.** Nada de `fs`,
  `child_process`, `net`, `tls`. `nodejs_compat` está desactivado a propósito y
  el workflow de seguridad falla si aparece un import prohibido.
- Sólo APIs Web estándar: `fetch`, `Request`, `Response`, `WebCrypto`,
  `Streams`, `FormData`, `URL`.
- Cuatro tsconfig separados por runtime: `tsconfig.json` (Worker, sin
  `lib.DOM`), `tsconfig.client.json` (navegador, con DOM), `tsconfig.node.json`
  (scripts y herramientas, sin DOM) y `tsconfig.e2e.json` (tests de Playwright,
  con DOM porque el cuerpo de `page.evaluate()` corre en el navegador).
  `npm run typecheck` corre los cuatro.
- **PBKDF2 tiene techo: 100.000 iteraciones.** WebCrypto en Workers rechaza más
  con `NotSupportedError`, aunque OWASP recomiende 600.000 y Node lo permita.
  No lo subas: el login devolvería 500 en el runtime real y no en local.

## Reglas de seguridad

- **Nunca renderizar HTML de usuario sin pasar por `src/server/lib/sanitize.ts`.**
  El HTML de las reseñas se sanea *antes de guardarse*; los comentarios se
  guardan como texto plano y se escapan al renderizar.
- **Sin estilos ni scripts en línea sin nonce.** La CSP no lleva `unsafe-inline`
  ni `unsafe-eval` y así debe seguir. Los valores dinámicos van por clases y
  atributos `data-*`, nunca por `style=`.
- **El rol se lee siempre de la sesión en base de datos**, jamás de una cabecera
  ni de un campo del formulario.
- **Toda entrada pasa por Zod** (`src/validation/schemas.ts`) con esquemas
  cerrados. Nada de aceptar campos no declarados.
- **Nunca registrar** contraseñas, tokens, cookies ni secretos. El logger redacta
  por nombre de clave; no lo esquives.
- **Las IP no se guardan en claro**: usa `pseudonymize()`.
- **La IP sale sólo de `CF-Connecting-IP`** (`clientIp()`). Ninguna otra
  cabecera vale: las pone el cliente y alimentan el limitador, así que aceptar
  `X-Real-IP` permitía elegirse la propia identidad.
- **No detectes errores de base de datos leyendo su texto.** El antiduplicado de
  reportes lo hacía y se rompió en silencio al actualizar el ORM. Usa
  `ON CONFLICT DO NOTHING` y comprueba el resultado.
- Los formularios públicos llevan techo de tamaño (`assertBodySize`, 64 kB),
  token de formulario firmado, comprobación de origen, honeypot y Turnstile.
- **El widget de Turnstile puede no llegar nunca** —lo bloquea una extensión, la
  red falla— y entonces el formulario se envía sin token. Ese caso se cuenta:
  el hueco lleva dentro un aviso oculto que el cliente destapa a los 8 segundos
  (`data-turnstile-fallback`) y el servidor distingue los códigos de error en
  `turnstileMessageForCodes()`. No lo devuelvas a un único mensaje genérico: sin
  recuadro visible y sin explicación, no hay forma de entrar ni de saber por qué.
- **El interruptor de Turnstile del panel está detrás del propio login.** Si
  deja fuera a quien administra, la salida es `npm run turnstile:off -- --env
  production`, que escribe en `settings` y purga la caché de KV sin navegador.
  Siguen en pie el límite por IP, el global y el bloqueo de cuenta.
- La cookie de sesión lleva prefijo `__Host-` fuera de desarrollo.
- Sólo hay tres dependencias de runtime: `hono`, `zod` y `drizzle-orm`. Antes de
  añadir una cuarta, piénsalo dos veces; `npm audit` sobre ellas debe estar
  limpio (el resto de avisos son de herramientas y no se empaquetan).

## Reglas de marca y estilo

El sistema visual es **Modernist / rejilla editorial** y la marca es
**1C · Tres reglas**, ambos definidos en el brand kit (`tdl_brandkit.zip`).
`public/assets/styles.css` implementa sus tokens; consúmelos siempre como
variables CSS, nunca como hex sueltos.

Reglas que no se rompen:

1. **Ninguna esquina redondeada.** Los radios valen 0 en todo el sitio.
2. **Nada centrado**, ni las etiquetas de botón: una etiqueta más estrecha que
   su botón empieza en el padding izquierdo.
3. **Un solo rojo, y siempre significa algo.** `#ec3013` no decora. Como texto
   pequeño o relleno de botón se usa `--color-accent-700`, que es el único que
   llega a contraste AA.
4. **Las reglas de 1 px y 2 px no se sustituyen por aire**: 2 px entre secciones
   y bajo la cabecera, 1 px dentro de una sección.
5. **Las notas van sobre 10 y con coma** (`formatScore`), siempre con un
   decimal: «8,0» y «7,5» ocupan lo mismo y una columna de notas no baila.
   Internamente son un entero en **medios puntos**, 0..20.
6. **Las portadas, en color; los fotogramas del cuerpo, en blanco y negro**
   (`filter: grayscale(1) contrast(1.08)` sólo en `.prose img`). Desvío
   deliberado del kit, pedido: el kit pone todas las imágenes en gris, pero la
   portada es identidad de la obra y se queda en color. Portadas 2:3,
   fotogramas 16:10. Si falta material, marcador gris.
7. **Las tres reglas de la marca: 100 / 66 / 33, en ese orden.** Nunca con
   puntas redondeadas, ni centrada, ni toda en rojo, ni invertida.

- La marca vive en **SVG en línea** (`src/server/views/components/brand.tsx`),
  no en ficheros de imagen: hereda `currentColor` y así sirve sobre fondo, sobre
  tinta y sobre acento sin duplicar versiones por tema.
- Los únicos mapas de bits son el favicon, los iconos de aplicación y la tarjeta
  social. Se generan con `python3 scripts/build-brand.py` y llevan el isotipo en
  caja de tinta, nunca sobre fondo claro.
- **Iconos**: Lucide, trazo 2,2 y remate recto, en `components/icons.tsx`. Un
  icono por medio y nunca dos medios con el mismo (`MEDIA_ICON`). El único
  propio es el de filtro, reservado a controles de orden y filtrado.
- **Tipografía**: Archivo para todo, autoalojada en `public/assets/fonts/`.
  800 en titulares y cifras, 600 en metadatos, 400 en cuerpo. Nada de enlazar a
  Google Fonts: filtraría la IP de cada visitante a un tercero.
- **Tema oscuro por omisión.** `:root` ya son los valores oscuros; el claro vive
  en `:root[data-theme="light"]`. No se consulta `prefers-color-scheme`: la
  decisión es del sitio y quien quiera el claro lo elige con el conmutador.
- Dos desvíos deliberados del kit, ambos pedidos: el contenido se centra a
  1480 px (el kit dice 1180 sobre lienzo gris), y el tema oscuro no existe en el
  kit —se deriva intercambiando hueso y tinta y subiendo el rojo un paso—.

## Reglas de la ficha de una reseña

- **Lo que resalta es la reseña, no su resumen.** El resumen estaba encima del
  cuerpo, en tipografía de titular y a 20 px: lo primero que se leía era el
  propio resumen y el texto de verdad quedaba debajo y más pequeño. Ahora vive
  en un `<details>` plegado de una línea y se lee a tamaño de cuerpo, porque es
  una nota al margen y no la obra.
- **El desplegable es nativo y sin JavaScript.** El navegador ya le da el papel
  de botón y lo anuncia a los lectores de pantalla. Las dos etiquetas —«Ver» y
  «Ocultar»— están las dos en el HTML y la CSS enseña la que toca según
  `[open]`: con JavaScript haría falta una isla para algo que el navegador sabe
  hacer, y sin él el botón se quedaría diciendo «ver» con el resumen a la vista.
- **El resumen va en el HTML aunque esté plegado**, no detrás de una petición:
  se indexa igual y se lee con el buscador del navegador.
- **Las plataformas van después del cuerpo.** Estaban entre el resumen y la
  reseña, empujándola hacia abajo con una tabla que sólo interesa cuando ya has
  decidido que quieres verlo, y ese momento es el final.
- **El control se alinea a la columna de texto** (`max-width: var(--measure)`),
  no al ancho de la página: un filete cruzando los 1480 px lo convierte en un
  separador de sección y parte la ficha en dos.
- **Casi nunca hay reseñas sin resumen, pero haberlas haylas.** Si no se
  escribe, `ReviewService.prepare()` lo deriva del cuerpo con `htmlToText`; lo
  que no puede es derivarlo de un cuerpo vacío, y entonces el desplegable
  simplemente no se pinta. Hay una así en staging —una ficha a medio crear— y es
  el comportamiento correcto, no un fallo: comprobado en el HTML servido.

## Reglas de las páginas de sección

- **`/categoria/:slug` y `/genero/:slug` son páginas; `/?genre=…` es una
  consulta.** Listan lo mismo y no son lo mismo: la sección tiene titular
  propio, texto y sitio en el sitemap, y es por donde entra quien no conoce el
  sitio. Reutilizan la vista del catálogo entera —retícula, filtros,
  paginación—; lo único suyo es la cabecera y a dónde apuntan los enlaces.
- **El filtro de la sección lo manda la ruta, nunca la query.**
  `/genero/drama?genre=terror` enseña drama. Y dentro de una sección su propio
  filtro no se repite en los enlaces: `/genero/drama?genre=drama` sería la misma
  página escrita dos veces.
- **Una portada filtrada no es una página nueva.** Si el único filtro es una
  categoría o un género, el canónico apunta a su página propia; cualquier otra
  combinación canoniza a `/` y lleva `noindex`. Antes cada combinación se
  publicaba como página indexable y con cinco filtros salían cientos de URLs
  casi iguales repartiéndose la autoridad.
- **Al sitemap sólo van las secciones con contenido.** Un género vacío es una
  página que dice «no hay reseñas»; mandarla a indexar es pedir que se guarde un
  hueco. Entran y salen solas según tengan reseñas.
- **Una categoría desactivada deja de existir para el público** (404), o se
  seguiría entrando por un enlace viejo a algo que ya no se enseña.
- **Un subselect correlado hay que cualificarlo a mano.** Interpolar
  `${categories.id}` en una plantilla `sql` emite `"id"` a secas, y dentro de un
  `FROM reviews r` eso resuelve contra `reviews`: la condición se convertía en
  `r.category_id = r.id` y **todos los contadores daban cero** —en los filtros,
  en la portada y en el sitemap— sin que nada fallara. Se escribe
  `r.category_id = categories.id`. Hay test que lo pilla.

## Reglas de los filtros y los listados

- **Un parámetro vacío en la query significa «sin filtro», y hay que quitarlo
  antes de validar** (`F.queryParams()`). Un `<select>` en «Todos» no manda
  nada: manda `type=`, la cadena vacía, y para Zod eso no es «ausente» sino un
  valor que no está en el enum. Como los listados caen a los valores por
  omisión cuando `safeParse` falla, **un desplegable sin elegir reseteaba el
  filtro entero, búsqueda incluida**: parecía que el buscador no hacía nada.
  Pasó en la cola del panel, en el catálogo público y en la lista pública de
  pendientes a la vez.
- Ese `parsed.success ? parsed.data : schema.parse({})` es cómodo pero muerde:
  descarta **todo** el filtro por un solo campo malo. Quitar los vacíos arregla
  el caso real; si algún día hay más campos delicados, conviene revisar si
  merece la pena validar campo a campo.

## Reglas del modal de reseñas

- **Una sola barra de desplazamiento, y es la del contenido.** El `<dialog>`
  recorta (`overflow: hidden`) y `.modal__content` es el único que se desplaza.
  Llevaban los dos `max-height: 88svh` y el navegador además le pone
  `overflow: auto` al diálogo por su cuenta: con el contenido tan alto como su
  contenedor más los 2 px de borde, salían dos barras, una dentro de la otra.
- **El `display` del diálogo va en `.modal[open]`, nunca en `.modal`.** Un
  `<dialog>` cerrado lo esconde el navegador con `display: none`, pero esa regla
  es suya y las del sitio le ganan siempre, pase lo que pase con la
  especificidad. Un `display: flex` suelto deja el diálogo cerrado a la vista al
  final de la portada.
- El hijo que se desplaza necesita `min-height: 0`: sin él un hijo flexible no
  se encoge por debajo de su contenido y no llega a desplazarse nunca.

## Reglas de móvil

- **Nunca `dvh`.** La altura dinámica cambia cuando el navegador móvil pliega su
  barra, y todo lo dimensionado con ella se redibuja: la página parece cambiar
  de tamaño sola. Usa `svh`.
- **Los campos de texto, a 16 px como mínimo.** Por debajo, Safari en iOS amplía
  la página al enfocarlos. Ojo con la especificidad: `.select` es un selector de
  clase y gana al de elemento aunque la media query vaya después.
- **44 px de alto en lo que se pulsa** (`@media (pointer: coarse)`); nunca por
  debajo de los 24 px que exige WCAG 2.2 SC 2.5.8.
- Márgenes, pie y avisos respetan `env(safe-area-inset-*)`.
- **Lo que llega por JavaScript necesita su hueco reservado de antemano.** El
  widget de Turnstile vive en `.turnstile-slot`, de altura fija y con el widget
  en posición absoluta: así no mueve nada al cargar. Mismo criterio para
  cualquier cosa que se inserte después del primer pintado.

## Reglas de datos

- El SQL de `migrations/` es la fuente de verdad; `src/db/schema.ts` es su
  espejo tipado. Si cambias uno, cambia el otro.
- Migraciones **aditivas** en el pipeline. Cualquier cambio destructivo se aplica
  a mano y con copia de seguridad.
- El acceso a D1 vive sólo en `src/db/repos/*`. Ninguna vista ni ruta escribe SQL.
- **El resumen de una reseña admite hasta 4.000 caracteres.** La columna es TEXT
  y no tiene límite; el techo vive en el esquema de Zod y en el `maxlength` del
  formulario. Estuvo en 600, que daba para dos frases.
- **La puntuación se almacena en medios puntos**: un entero 0..20 en
  `reviews.rating_half`, que son 0,0 a 10,0 de medio en medio. No la guardes
  como decimal: 7,5 no tiene representación exacta en binario y un entero se
  compara, se ordena y se indexa sin sorpresas. La conversión vive sólo en
  `scoreToHalf()` / `halfToScore()` y se pinta con `formatScore()`.
- **`reviews.rating` es columna heredada y no la lee nadie.** Sigue existiendo
  con su CHECK 0..10 y su NOT NULL porque cambiarlos obliga a reconstruir la
  tabla, que es destructivo. La rellena `conNotaHeredada()` en el repositorio
  —el único sitio por el que pasan todas las escrituras— con la nota redondeada.
  Retirarla se hará a mano y con copia de seguridad.
- **El campo del formulario se llama `ratingHalf` y lleva el entero**, no la
  nota con decimales: así no hay que decidir qué hacer cuando un teclado
  español escribe «7,5» con coma en vez de «7.5».
- **La nota se pone con estrellas, y debajo hay un `input[type=range]`**, no un
  puñado de botones ni veintiún radios. Es lo que hace que el control funcione
  sin JavaScript, se maneje con el teclado y tenga un objetivo táctil grande en
  el teléfono, donde diez estrellas partidas por la mitad dejarían zonas de
  pulsación de quince píxeles. Las estrellas son dos capas superpuestas y la de
  acento se recorta: el `overflow` es lo que dibuja la media estrella.
- **El relleno de las estrellas va por `data-half` y una regla de CSS por
  valor**, nunca por `style=`: la CSP no lleva `unsafe-inline`. Son veintiuna
  líneas porque `attr()` todavía no vale para longitudes.
- **Con JavaScript, el puntero habla con las estrellas y no con el
  deslizador** (`.rating--js` invierte los `pointer-events`). El deslizador
  reparte su anchura contando el ancho del pulgar, así que su mapeo y el de las
  estrellas no coinciden: pulsar sobre la séptima dejaba un 6,5. El deslizador
  se queda para el teclado y los lectores de pantalla.
- **Al señalar se previsualiza, no se fija** (`.rating--preview`). Sólo el ratón
  previsualiza: un dedo que arrastra fija directamente.
- **El cero se pone con un botón**, no pulsando en el borde: la mitad izquierda
  de la primera estrella vale 0,5 y con el ratón no habría forma de volver a
  «sin nota». Nace oculto y lo destapa la isla, con su fila reservada de
  antemano para no empujar el formulario al aparecer.
- **Un punto y coma dentro de un comentario SQL parte la sentencia** para el
  troceador de D1 remoto, aunque en local funcione. No los pongas.
- **Un `--` dentro de un comentario de bloque se come el `*/`.** El troceador de
  D1 remoto borra desde `--` hasta el final de la línea sin mirar si está dentro
  de un `/* … */`, así que el comentario se queda abierto y SQLite sigue
  comentando hasta el siguiente `*/`. En `0004_movil.sql` eso se llevó por
  delante las columnas `device_name` y `platform` de `device_tokens`, y el
  emparejamiento del móvil fallaba con un 500 en el `INSERT` **en los dos
  entornos remotos**. Ni los tests ni el entorno local lo ven: sólo pasa por el
  troceador lo que se aplica en remoto. Nada de `--` dentro de un comentario.
- Los comandos de base de datos usan el **binding** (`DB`), no el nombre de la
  base: `tdl-db` sólo existe en desarrollo y falla con `--env staging`.
- **Zod 4 desde el 2 de diciembre de 2026** (lo pidió un aviso de seguridad que
  sólo se arregla ahí). Lo que cambia sin que lo vean los tipos: `.uuid()` exige
  versión y variante RFC —todos los ids de producción las cumplen, comprobado
  en la base—, `.default()` devuelve su valor **sin** pasarlo por el esquema, y
  `.email()` y `.url()` son más estrictos.
- Toda URL que vaya a acabar en un `href` se valida con `httpUrl()`, no con
  `z.string().url()`: este último acepta `javascript:` y sería XSS. Al pintarla,
  vuelve a pasarla por `safeUrl()`.

## Reglas de caché

- La clave de caché lleva dos sellos: el de contenido (KV, `cachever:*`) y el de
  **versión desplegada** (`version_metadata`). Publicar código nuevo deja atrás
  el HTML anterior sin purgar nada a mano.
- **Una página que enseña dos cosas depende de los dos sellos** (`ns` admite una
  lista). La portada lleva reseñas y «Ahora mismo», los pendientes en curso: con
  sólo el sello de reseñas, terminar un pendiente lo dejaba en la portada hasta
  que caducara. La clave lleva la versión de todos, así que no hace falta vaciar
  uno para refrescar el otro. Hay test que lo pilla.
- Nada con sesión entra en la caché compartida (`isCacheable`), y las respuestas
  cacheadas llevan `Vary: Cookie` para que el navegador tampoco reutilice una
  copia anónima después de iniciar sesión.

## Reglas de la biblioteca privada (`books.`)

Vive en el **mismo Worker** que el sitio público, repartida por host en
`src/server/index.tsx`. `books.<dominio>` entra en `booksApp` y todo lo demás en
`app`. Son dos aplicaciones Hono con cadenas de middleware separadas a
propósito: ninguna cabecera, ninguna caché y ninguna ruta de una alcanza a la
otra.

- **La sesión no se comparte con el panel.** La cookie lleva prefijo `__Host-`,
  que la ata al host exacto. Entrar en `/admin` no abre `books.` ni al revés, y
  eso es la propiedad que se busca, no un efecto colateral.
- **El login de la biblioteca no cierra la sesión del panel.** `attemptLogin()`
  acepta `revokeOtherSessions: false` justo para eso: comparten tabla de
  usuarios y se usan a la vez.
- **El guardián va antes que las rutas**, con lista de exenciones explícita
  (`PUBLIC_PATHS` y `/assets/`). Una ruta nueva nace protegida. No lo cambies
  por comprobaciones ruta a ruta.
- **La CSP del subdominio añade dos cosas y sólo ahí**: `'wasm-unsafe-eval'`
  —lo pide pdf.js para JBIG2, JPEG2000 y color, que es lo que lleva un libro
  escaneado— y `camera=(self)` en `Permissions-Policy`, para el escáner. Sigue
  sin `unsafe-inline` y sin `unsafe-eval`. El dominio principal no cambia.
- **`isSafeMediaKey()` sólo reconoce `reviews/covers/`. No lo amplíes.** Es lo
  que impide que la ruta pública `/media/*` sirva un PDF o un backup. Lo de la
  biblioteca vive en `books/pdf/`, `books/covers/` y `backups/library/`, y sale
  únicamente por rutas autenticadas del subdominio.
- **Los PDF se suben en streaming**, nunca con `parseBody()`: son hasta 50 MB y
  bufferizarlos revienta la memoria del Worker. El cuerpo va en crudo y el
  título viaja en la query. R2 exige longitud conocida, así que el flujo pasa
  por `FixedLengthStream` — sin él falla con «Provided readable stream must have
  a known length».
- **El tipo se comprueba por los primeros bytes** (`%PDF-`), en un
  `TransformStream` que aborta la subida en cuanto lo sabe. El `Content-Type`
  declarado no decide nada, igual que en las portadas.
- **La huella antiduplicado es el MD5 que calcula R2**, no un SHA-256 nuestro:
  hacerlo aquí obligaría a tener el fichero entero en memoria. No es un control
  de seguridad, sólo evita subir dos veces el mismo libro.
- **Los subrayados se guardan en coordenadas normalizadas 0..1** respecto a la
  página, nunca en píxeles: así caen en su sitio con cualquier zoom y en
  cualquier pantalla.
- **El id del documento va en el `WHERE` de toda operación sobre una
  anotación**, además del id de la anotación. Sin eso, conocer un identificador
  bastaría para borrar la anotación de otro documento.
- **Las portadas se guardan siempre, nunca se enlazan.** Da igual el origen —la
  primera página del PDF, un fichero subido o una dirección de otro sitio—:
  todas pasan por `validateImage()` y acaban en R2 bajo `books/covers/`. Guardar
  la URL de un tercero dejaría el catálogo a merced de que la cambie, la borre o
  registre a quien la mira.
- **La portada por omisión la pinta el navegador**, no el Worker: rasterizar un
  PDF en el servidor exigiría traerse una librería entera y gastar CPU de la
  petición. Se genera al subir el fichero, cuando ya está en el navegador, y el
  lector la rellena para los documentos antiguos que aún no la tienen.
- **Descargar una imagen de una URL es superficie de SSRF.** Las guardas están
  en `lib/remote-image.ts`: sólo http/https, puertos 80 y 443, sin direcciones
  privadas ni de metadatos, sin IPv6 literal, **sin seguir redirecciones** y con
  techo real de bytes leídos. No relajes ninguna sin sustituirla por otra cosa.
- **«Sin seguir redirecciones» se escribe `redirect: 'manual'` y se comprueba a
  mano.** `redirect: 'error'` **no existe en workerd**: lanza un `TypeError`
  diciendo que no lo van a implementar. Como las dos descargas que lo usaban
  —`remote-image.ts` y `fetchCover()` de Open Library— tienen un `catch` que
  devuelve «no se ha podido», el fallo se tradujo en que **ninguna portada de
  Open Library se descargó nunca**, ni en la biblioteca ni en el móvil, y el
  libro se guardaba sin ella sin decir nada. Ahora se pide `'manual'` y la 3xx
  se descarta en el código, que es la misma decisión tomada donde se ve. Hay
  test de regresión en `tests/integration/obras.test.ts` y en `books.test.ts`.
- **Los metadatos por ISBN los consulta el Worker**, no el navegador: la CSP
  mantiene `connect-src 'self'` y la IP de quien usa la aplicación no llega a
  Open Library. La portada también la descarga el servidor y la guarda en R2,
  con la misma validación que una imagen subida a mano.
- **pdf.js y ZXing se autoalojan** (`scripts/build-client.mjs` los copia a
  `public/assets/`). Son dependencias de *desarrollo*: las de runtime siguen
  siendo tres. El decodificador de códigos va en su propio bundle y sólo se
  carga donde no existe `BarcodeDetector`.
- **El catálogo se ordena en el Worker, no en SQL** (`lib/library-sort.ts`).
  SQLite compara códigos de carácter y pone «Álvarez» detrás de «Zapata»;
  además el apellido no es una columna, hay que derivarlo de `authors`. Lo que
  no tiene dato va siempre al final y todos los criterios desempatan por título.
  El criterio entra por una lista cerrada de Zod: elige un comparador ya
  escrito, nunca una columna ni SQL que venga de la URL.
- **La importación de MyLibrary la traduce el servidor**
  (`src/server/lib/mylibrary.ts`), no el script: ahí están las decisiones
  discutibles y ahí se pueden probar. El script (`scripts/import-mylibrary.py`,
  en Python porque `node:sqlite` no existe en Node 20) sólo extrae y envía.
- **Las portadas de esa importación son opcionales y llevan orden explícito**
  (`--portadas <orden>`). El `elementHashcode` del fichero no sirve para
  emparejar —es el `hashCode()` de identidad de la JVM que exportó, comprobado
  contra todos los campos y combinaciones— y el orden bueno no está
  documentado: la suposición del orden por ID falló contra la exportación real
  **aunque las cantidades cuadrasen**. Que coincidan es condición necesaria, no
  suficiente. Hay un `--diagnostico` que vuelca muestras de cada hipótesis para
  compararlas a ojo. No pongas las portadas por omisión ni añadas heurísticas
  que adivinen: una portada en el libro equivocado es peor que ninguna.
- **Lo que el lector web añade al visor vive en `src/client/lector-extras.ts`**:
  búsqueda, índice, papel, enlaces del PDF, vuelta y exportar. `books.ts` sólo lo
  engancha y le avisa **al pintar cada página** (`alPintarPagina`), porque el
  zoom rehace las páginas y con ellas los enlaces y los resaltados. Lo que no
  toca el navegador va en `lector-puro.ts`, con tests: el programa de los tests
  no lleva `lib.DOM` y no debe llevarlo.
- **Las mismas reglas que en el teléfono**: la búsqueda no distingue tildes ni
  mayúsculas y va al pulsar Intro; un enlace externo sólo si es web o correo y
  con la dirección a la vista; seguir uno interno deja «Volver a la p. N»; las
  notas salen en el mismo Markdown. El papel es una clase en el lector y un
  filtro de la CSS sobre el lienzo, nunca un `style=`; de noche los subrayados
  dejan de multiplicar, que sobre el fondo oscuro los volvía negros.
- **El resaltado de la búsqueda marca fragmentos enteros de la capa de texto**,
  no letras: pdf.js parte el texto en trozos y lo buscado puede caer a caballo
  de dos, que entonces no se marcan aunque el resultado sí cuente.
- **Un préstamo es a quién y desde cuándo, y sólo mientras dura** (`lent_to` y
  `lent_at`, migración `0007`). La regla vive en `prestamoDe()`, el único camino
  de la web y del teléfono: fuera del estado «prestado» se vacían las dos, para
  que un libro devuelto no diga quién lo tuvo, y prestado sin fecha cuenta desde
  hoy. La fecha llega como «AAAA-MM-DD» y se guarda a medianoche UTC.
- **Las portadas que faltan se buscan en lote por el mismo camino que el alta
  por ISBN** (`rellenarPortadas`: `lookupIsbn` e `importCover`), por tandas de
  seis con cursor. Seis porque cada libro pide su edición, sus autores y su
  portada, y el plan gratuito deja cincuenta peticiones por invocación; con
  cursor porque un libro del que Open Library no tiene portada saldría el
  primero en cada tanda. Una entrada de auditoría por tanda, no por libro.
- **Un libro sin ISBN que se parece a otro se avisa, no se rechaza**
  (`duplicadoSinIsbn`): mismo título y, si se escribió, mismo autor, comparados
  con `slugify()`. Con ISBN el índice único decide y responde 409; sin él puede
  ser otra edición u otro ejemplar, así que el alta vuelve con lo escrito, un
  enlace al que ya está y «Guardarlo igualmente» (`forzar=1`). El teléfono
  igual: 409 con el código `possible_duplicate` y la ficha en `details`, la
  aplicación pregunta y repite con `?forzar=1` —en la query, porque el esquema
  del libro es cerrado—. Para eso el manejador de errores de `books.` devuelve
  ahora los `details` de un `AppError`, como ya hacía el del sitio.
- **Un formulario de libro rechazado vuelve con lo escrito**, en el alta y en
  la edición (`borradorDeLibro`, con tests), con un 400 y diciendo qué campo
  falla en castellano (`avisoDeCampos`), no con el mensaje de Zod. La edición
  acababa en una página de error y perdía todos los cambios. La portada sólo
  vuelve si es una clave nuestra: va a un campo oculto y de ahí a una URL.
- **El catálogo se exporta en CSV** (`/biblioteca/catalogo.csv`, `catalogoEnCsv`
  con tests): punto y coma y BOM, que es lo que Excel en castellano abre bien a
  la primera, y apóstrofo delante de lo que empieza por `=`, `+`, `-` o `@`, que
  una hoja de cálculo ejecutaría como fórmula. La ruta va antes de
  `/biblioteca/:id`, o «catalogo.csv» se tomaría por el id de un libro. Las
  etiquetas de estado viven en `LIBRARY_STATUS_LABELS`, que comparten la vista y
  el CSV.
- **El backup diario cuelga del cron que ya había** (`0 4 * * *`). Vuelca los
  registros —no los ficheros— a `backups/library/<fecha>.json.gz` con
  `CompressionStream`, y conserva 30 días.

## Reglas de las copias de seguridad

- **Hay dos volcados y son cosas distintas**: el del sitio público
  (`backups/public/`) y el de la biblioteca privada (`backups/library/`). Quien
  restaura uno casi nunca quiere restaurar el otro, y el recorte por retención
  mira el prefijo, así que mezclarlos ataría el borrado de uno al calendario del
  otro.
- **Se copian registros, nunca ficheros.** Ni portadas ni PDF: ya viven en R2,
  que es el mismo sitio donde iría la copia, y duplicarlos gastaría cuota sin
  proteger de lo que de verdad se pierde, que es la base de datos.
- **Fuera de la copia del sitio, a propósito**: `users` y `sessions` —la tabla
  de usuarios lleva los hash de contraseña, y una copia en R2 es un sitio más
  donde acaban; restaurar es rehacer la cuenta con `npm run admin:create`— y
  `audit_log`, que tiene retención propia y se purga por política de privacidad:
  copiarlo cada día resucitaría lo que esa política borra.
- **La del sitio público se programa sólo en producción**
  (`copiaDelSitioProcede`). Staging se siembra y se tira. El criterio es lista
  blanca y no negra: un entorno nuevo no hereda la copia por descuido, y un
  nombre mal escrito hace que no se copie, no que se copie donde no debe.
- **El disparo manual no mira el entorno.** El botón «Hacer una copia ahora»
  funciona en todos, que es justo lo que permite probarla fuera de producción.
  Quien decide por calendario es el cron, no la función.

## Reglas del buscador de fichas

- **La consulta la hace el Worker, nunca el navegador** (`lib/openlibrary.ts`,
  `POST /admin/api/obras`). Es la misma excepción que ya se aceptó para la
  biblioteca privada: un tercero en la operación, no en el navegador de quien
  escribe. La CSP sigue con `connect-src 'self'` y no hay que tocarla.
- **Lo que llega de fuera es una sugerencia, no una decisión.** Se ofrecen hasta
  cinco candidatas y no se aplica nada hasta que se pulsa una; después todos los
  campos siguen siendo editables. Al rellenar **no se pisa lo ya escrito**: sólo
  entra donde el campo está vacío.
- **La portada se guarda, nunca se enlaza.** Igual que en la biblioteca: la baja
  el servidor desde el dominio de portadas de Open Library y pasa por el mismo
  `MediaService.uploadCover()` que una imagen subida a mano —magic bytes, rango
  de dimensiones y clave generada en servidor—. Enlazar la de un tercero dejaría
  la reseña a merced de que la cambien, la borren o registren a quien la mira.
- **Qué catálogo se consulta lo decide el tipo de obra, en un solo sitio**
  (`PROVEEDOR`, en `lib/obras.ts`): obra publicada a Open Library, cine y series
  a TMDB. El tipo viaja en la petición por la lista cerrada de Zod; el cliente
  nunca elige proveedor. Lo que no está en ese mapa —videojuego y «Otro»— no
  tiene buscador, y el bloque se tapa: ofrecerlo sería prometer una búsqueda que
  siempre vuelve vacía.
- **Sin clave, el buscador lo dice** (`faltaClave`, respuesta con
  `sinClave`): antes una búsqueda de cine sin clave contestaba «nada con ese
  título», que era mentira.
- **TMDB pide clave y Open Library no.** `TMDB_API_KEY` es un secreto opcional:
  sin ella el cliente ni pregunta y devuelve lista vacía, así que un entorno sin
  clave tiene menos ayuda, no un error. La clave va en la cabecera
  `Authorization`, nunca en la query, para que no acabe en los logs del
  proveedor ni en un `Referer`. Y sus condiciones exigen atribución donde se
  use: está en el pie **del panel**, no en el sitio público, porque es ahí donde
  se usa.
- **Nace tapado y lo destapa la isla** (`data-js-only`). Sin JavaScript un
  buscador que no busca sólo estorba, y el formulario entero se rellena a mano
  igual que antes. Es la única marca que `initTypeFields()` mira en la primera
  pasada: el resto de campos por tipo se quedan como los pintó el servidor.
- **Su campo no lleva `name` y su Intro se intercepta.** Vive dentro del
  formulario de la reseña: con `name` se enviaría con ella, y sin interceptar el
  Intro el navegador enviaría la reseña a medio escribir.

## Reglas del alta de pendientes por enlace

- **Se pega la ficha de IMDb o de FilmAffinity y se rellena el alta; no se crea
  nada.** Mismas reglas que el buscador de fichas: sólo entra donde el campo
  está vacío, el tipo sólo si no se ha cambiado a mano, y la portada la baja el
  servidor y pasa por `uploadCover()`. Sólo en `/pendientes/nuevo`.
- **El enlace sólo se reconoce; la dirección que se visita la construye el
  servidor** con el identificador (`reconocerEnlace` y `enlaceCanonico`, en
  `lib/ficha-enlace.ts`). Lista cerrada de dominios y de formas de ruta. Así esto
  no puede convertirse en una petición a donde diga quien pega.
- **FilmAffinity se lee con el agente propio y honesto, nunca disfrazado de
  navegador**: una petición por enlace pegado, como la que haría el navegador de
  quien lo pega. Se analiza con expresiones acotadas (`leerFichaFilmAffinity`,
  con tests sobre HTML sintético), porque los tests unitarios corren en Node y
  `HTMLRewriter` sólo existe en workerd. Si cambia el marcado, lo que falte sale
  vacío; sin título no hay ficha.
- **IMDb no se lee**: bloquea los accesos automáticos y sus condiciones lo
  prohíben. Del enlace sólo se saca el `tt…` y la ficha se le pide a TMDB
  (`fichaPorImdb`: `/find` y luego la ficha completa). **Sin `TMDB_API_KEY` dice
  que falta la clave** y no pide nada.
- **El póster de FilmAffinity es el tercer dominio de `traerPortada()`**, con la
  versión `-large`: la que enseña la ficha mide 160 px de ancho.

## Reglas de las piezas compartidas de las vistas

- **Etiquetas de estado, con `Badge`**; nunca un `<span class="badge …">` a mano.
  Había diecisiete, y el componente no lo usaba nadie.
- **El panel de portada de reseñas y pendientes es `CoverPanel`.** Sus `data-*`
  los leen la subida, el buscador de fichas y el alta por enlace: tocar uno es
  romper los tres. El `accept` de cualquier campo de imagen es `IMAGE_ACCEPT`,
  que sale de la misma lista que valida el servidor.
- **Las columnas de un pendiente y la lectura de su formulario viven en
  `lib/pendientes.ts`**; las de una reseña, en `columnasDe()` del servicio; la
  ficha de un libro, en `fichaDeLibro()` y `altaDeLibro()`. Eran copias campo a
  campo en el alta, la edición y, en los libros, la web y el teléfono.
- **Un formulario de reseña rechazado vuelve con lo escrito** (`borradorDeResena`,
  con tests). `review` decide el modo del editor —alta o edición, a dónde se
  envía— y `valores` los campos. Eran la misma cosa, y un error devolvía el alta
  vacía y la edición con la versión guardada: la reseña entera perdida por un
  campo. El cuerpo se sanea antes de volver, porque el editor lo pinta con
  `raw()`.
- **El cuerpo de un error de la API sale de `apiError()`**, en los manejadores y
  en las rutas que validan: el cliente lee `error.message` en todos.

## Reglas del año y de las temporadas

- **El año es un periodo, no un número.** `year` es el principio —la única
  columna indexada y ordenable, por eso conserva el nombre—, `year_end` el
  final y `year_ongoing` dice si sigue. Nulo y nulo significa «un año suelto»,
  que es lo que tiene casi todo.
- **Se escribe en un campo de texto y lo traduce `parseYearRange()`**, en el
  adaptador del formulario y no en el esquema: el esquema valida lo que se
  guarda, y cómo se escriba una fecha en un `input` es cosa de quien lee el
  formulario. Acepta «1999», «2020-2022», «2023-actualidad», «desde 2023» y
  «2020-». Lo que no entiende se queda con el primer año que encuentra en vez
  de rechazar la ficha entera.
- **Al buscar por año se compara por solape, no por igualdad**: «2021» tiene
  que encontrar una serie de 2020-2022, porque en 2021 se emitía. El final sale
  de un `COALESCE` con tres casos; sin él, lo que no tiene año de fin —casi
  todo— se caería de cualquier búsqueda por años.
- **`yearRangeToInput()` y `parseYearRange()` son ida y vuelta.** El formulario
  de edición se rellena con el primero; si al guardar sin tocar nada el periodo
  cambiara, editar el título rompería la fecha.

## Reglas de las reseñas por episodio

- **Sólo series y anime** (`isSerial()`). Un cómic también sale por números,
  pero ahí lo que se reseña es el tomo y para eso está `volumes`.
- **`episode` a 0 significa «la temporada entera»**, no «el capítulo cero». Es
  un cero y no un nulo porque SQLite considera distintos dos NULL: con nulos, el
  índice único no impediría dar de alta dos veces la misma temporada.
- **`rating_half` admite nulo y eso significa «sin nota todavía»**, que no es lo
  mismo que un cero. Las cuentas sólo miran las filas con nota.
- **La nota de la reseña no se recalcula con los episodios.** Una serie puede
  tener una media de 7,2 y merecer un 9 por lo que es en conjunto. Mezclarlas
  convertiría la opinión en un promedio.
- **La fila de la temporada entera no entra en la media de sus capítulos**, o
  contaría dos veces lo mismo y arrastraría el promedio hacia su propia nota.
- **Las cuentas se hacen en el Worker** (`lib/episode-stats.ts`), no en SQL: son
  decenas de filas, se leen de un vistazo y así se prueban sin base de datos.
- **El reparto de notas se pinta con `data-share` y una regla de CSS por
  valor**, nunca con `style=`: la CSP no lleva `unsafe-inline` y `attr()`
  todavía no vale para longitudes. Mismo criterio que el relleno de las
  estrellas.
- **El id de la reseña va en el `WHERE` de toda operación sobre un episodio**,
  además del id del episodio. Misma regla que las anotaciones del lector.
- **Los formularios de episodio van fuera del formulario de la reseña.** Un
  formulario anidado no existe en HTML, y meterlos dentro obligaría a guardar la
  reseña entera para apuntar la nota de un capítulo.

## Reglas de la lista de pendientes

- **Un pendiente y su reseña no coexisten.** En cuanto una obra tiene reseña,
  su entrada en la cola queda enlazada (`review_id`) y terminada, y **el
  listado público filtra por el vínculo, no por el estado**: un item convertido
  al que alguien devuelve a «pendiente» volvería a la portada conviviendo con
  su propia reseña.
- **El emparejado es automático en los dos sentidos** y por título normalizado
  + tipo de contenido (`enlazarPendienteDe`, `resenaDelMismoTitulo`): al crear
  o publicar una reseña, y al dar de alta un pendiente cuya obra ya está
  reseñada. Antes esto sólo pasaba con el botón «convertir», así que escribir
  la reseña a mano dejaba el duplicado.
- **Los títulos se comparan con `slugify()` en el Worker, no con `LOWER()` en
  SQL**: SQLite no toca los acentos, así que «Amélie» y «amelie» no le parecen
  lo mismo.
- **Dar de alta un pendiente ya reseñado no es un error**: se guarda enlazado y
  fuera de la cola. Quien lo escribe no tiene por qué acordarse de lo que
  reseñó hace dos años, y un «ya existe» obliga a ir a buscarlo.
- **La misma obra no entra dos veces en la cola.** Antes de insertar se busca un
  item con el mismo título normalizado **y** el mismo tipo de contenido
  (`duplicadoDe()`), y cuenta cualquiera: pendiente, en curso, terminado o
  descartado. Lo que no cuenta es el tipo: la película y el libro de «Dune» son
  dos fichas legítimas.
- **Un duplicado no se contesta con un «ya existe» y nada más**, que es lo que
  obliga a ir a buscarlo. El error lleva el id del original en `details` —se
  reconoce por el **código** `watchlist_duplicate`, nunca leyendo el mensaje— y
  cada sitio lo aprovecha: el alta rápida del panel redirige a la ficha que ya
  había (`?dup=1`), y el alta pública vuelve al formulario con lo escrito, con
  el original enlazado y un 409. Ahí no vale la página de error: ese formulario
  lleva nota, enlace y hasta una portada ya subida.
- **En el alta por lotes los repetidos se saltan, no tumban la lista.** Cincuenta
  títulos pegados de golpe no se pueden tirar porque uno ya estuviera; se añade
  lo que falta y se dice cuántos se quedaron fuera (`added` y `repetidos` en la
  query). Cuenta también los repetidos dentro del propio pegote.
- **Editar pasa por la misma comprobación**, excluyendo la propia ficha: sin esa
  excepción, guardar sin tocar el título chocaría consigo misma y no se podría
  cambiar ni la prioridad. Se llega al choque por dos caminos —renombrando hasta
  coincidir con otra, o cambiándole el tipo a uno donde ese título ya estaba— y
  los dos se cortan. Aquí no se redirige al original ni en el panel: lo que hay
  en pantalla son cambios a medio guardar, y perderlos por un título repetido
  sería peor que el duplicado.
- **Guardar un pendiente devuelve a la cola**, tanto en la página pública como
  en el panel. Se abre una ficha para tocarla y volver: quedarse delante de un
  «guardado» obliga a pulsar «Volver» cada vez, y lo que se mira después de
  tocar un item es dónde ha quedado respecto a los demás. El aviso lo da la
  lista —`?ok=1` en la pública, `?guardado=1` en el panel, que allí `ok=1` ya
  significaba «lista actualizada» por una acción de cola—.
- **Se gestionan desde la página pública, no desde otra pantalla.** `/pendientes`
  lleva el botón de alta y cada tarjeta el de editar, y las dos cosas sólo
  aparecen con sesión. Las rutas (`/pendientes/nuevo`,
  `/pendientes/:id/editar`) van detrás de `requireAdmin` y `requireCsrf`, los
  mismos que el panel: **esconder el botón no es un control de acceso**, son las
  dos cosas. El panel se queda con lo suyo, que son las acciones de cola en
  bloque y la conversión en reseña.
- **Lo que se puede ver no lo decide la URL.** Sin sesión, `status` y
  `visibility` se recortan a lo público y activo antes de tocar la base de
  datos, pase lo que pase en los parámetros. Dejar que `visibility=PRIVATE`
  funcionara para cualquiera convertiría un parámetro de la query en la llave de
  lo privado.
- **Una lista filtrada lleva `noindex`**: no es una página distinta que indexar.
- **La cola del panel también enseña la portada**, en miniatura 2:3 y en color,
  con marcador gris donde falta para que la fila no cambie de altura. Con ciento
  y pico títulos, es lo que permite recorrer la lista con la vista en vez de
  leyéndola. La imagen va **decorativa** (`aria-hidden`, `alt=""`): el título
  está al lado y en texto, y anunciarla sería decirlo dos veces.
- **El alta y la edición comparten formulario** (`components/watchlist-form.tsx`).
  Eran dos copias y se notó al añadir el periodo: había que meterlo dos veces.
- **La tarjeta entera lleva a la edición, y el enlace es el título.** No se
  envuelve la tarjeta en un `<a>`: dentro hay otros enlaces —la reseña, la
  ficha— y un enlace dentro de otro no existe en HTML; los navegadores lo
  deshacen y el resultado depende de cuál. El título se estira con un `::after`
  que cubre la tarjeta, y los demás enlaces se levantan con `z-index` para
  seguir siendo pulsables. No hay botón «Editar»: sobraba en cuanto la tarjeta
  entera se pulsa, y el título dice mejor a dónde lleva. El precio es que la
  capa se come el arrastre del ratón y seleccionar la nota cuesta; aquí
  compensa, porque es una cola de trabajo y se abre mucho más de lo que se
  copia.
- **Que el enlace sólo aparezca con sesión no es lo que protege la edición.**
  Lo que la protege es `requireAdmin` en la ruta, que lee el rol de la sesión en
  base de datos. Sin enlace y sin sesión, escribir la URL a mano sigue dando
  401.

## Reglas de la aplicación Android (`android/`)

Un lector de PDF para el teléfono, en el mismo repositorio. Funciona solo con
documentos del dispositivo y, si se empareja, sincroniza con la biblioteca
privada. El APK se descarga de `/aplicacion` del sitio público.

- **La aplicación no usa la sesión del navegador.** La cookie caduca a las 2 h
  de inactividad y el CSRF exige un `Origin` que un cliente nativo no manda.
  Su credencial es un token de dispositivo en `Authorization: Bearer`
  (`device_tokens`, migración `0004_movil.sql`), guardado **hasheado** con
  SHA-256, de 90 días renovables y revocable de uno en uno. No relajes el CSRF
  ni el prefijo `__Host-` para que entre el móvil: esa es exactamente la salida
  que se descartó.
- **El emparejamiento pasa por `attemptLogin()`** con `establishSession: false`.
  Así hereda el límite global, el hash señuelo, el bloqueo por intentos y la
  auditoría. No escribas un login paralelo para el móvil.
- **El guardián de `/api/movil` va antes que sus rutas**, con una única
  exención explícita (`POST /api/movil/sesion`). Se monta **antes** que
  `booksRoutes` en `src/server/index.tsx` para poder aplicar el suyo, y lo que
  no case cae igualmente en el guardián de la cookie, que responde 401.
- **Los conflictos los decide SQLite, no JavaScript.** `mergeProgress`,
  `mergeAnnotation` y `mergeBookmark` comparan dentro del `ON CONFLICT DO
  UPDATE` (`setWhere`). Leer antes y decidir después deja una ventana entre la
  lectura y la escritura.
- **Las marcas de tiempo del cliente se recortan al reloj del servidor**, con un
  minuto de margen. Un teléfono con la fecha adelantada ganaría todos los
  conflictos futuros.
- **Las anotaciones se borran en lógico** (`deleted_at`), y toda lectura filtra
  por `IS NULL`. Sin lápida, lo borrado en la web revive en la siguiente
  sincronización del teléfono.
- **La bajada de sincronización devuelve `documentIds` entero.** Las fichas de
  documento sí se borran de verdad, así que es la única forma de que el móvil
  se entere de una baja.
- **El teléfono sube y luego baja, en ese orden.** Al revés, lo del servidor
  pisaría cambios locales todavía sin enviar.
- **La cabecera de la estantería es una sola fila.** Con dos filas y la marca
  bajo el título se gastaban unos 130 dp antes del primer documento, y la lista
  —que es lo que se viene a ver— empezaba fuera de la pantalla. Sólo «Abrir PDF»
  se queda a la vista; «Sincronizar» vive en el menú porque se pulsa de tarde en
  tarde y además la sincronización automática ya la hace sola. La marca se mudó
  a la pantalla de estantería vacía, donde sobra sitio.
- **Una pantalla sin `Surface` pinta el texto en negro.** `LocalContentColor`
  vale negro fijo en Material 3 y **no** se deriva del esquema de color: lo
  cambia un `Surface`, no `MaterialTheme`. La estantería se libraba porque su
  `Scaffold` lleva uno dentro; los ajustes y el lector eran `Column` pelados y
  salían en negro sobre el fondo oscuro. Un `Modifier.background` arregla el
  fondo y no el texto: hace falta el `Surface`, con `color` y `contentColor`.
- **El ancho de las páginas se mide fuera del scroll horizontal.**
  `horizontalScroll` mide su contenido con anchura infinita y `Box` baja el
  mínimo a cero, así que un `fillMaxWidth()` por dentro se queda en cero: la
  lista no llegaba a componerse y el lector salía en blanco con cualquier PDF.
- **Pintar y leer son dos motores distintos.** `PdfRenderer` pinta la página y
  no dice qué pone en ella; la capa de texto la da **PdfBox-Android** en
  `pdf/TextoPdf.kt`, que no pinta nada. Con eso el subrayado marca **texto**, en
  un rectángulo por renglón y con su `cita`, igual que el lector web. Lo que
  sigue sin haber es selección con manecillas para copiar: no lo prometas.
- **La búsqueda recorre la capa de texto página a página** (`buscarEnPagina`,
  lógica pura y con tests). Compara sin tildes, sin mayúsculas y con las
  ligaduras deshechas (`NFKD`): «ﬁ» es un carácter en el PDF y sin eso «fin» no
  aparece. La puntuación cuenta, a propósito. Una palabra partida con guion
  entre renglones no se encuentra: el PDF guarda dos.
- **Se busca al pulsar la tecla de buscar, no a cada letra**, con techo de
  `MAX_RESULTADOS` y resultados que llegan mientras se recorre. «Siguiente» la
  primera vez va al primero **desde la página en la que se está**, no al primero
  del libro.
- **Las palabras de la capa de texto se guardan con techo** (una LRU de páginas).
  Mientras sólo las pedía el subrayado daba igual; la búsqueda las pide todas, y
  un libro de mil páginas en objetos no cabe en un montón de menos de cien megas.
- **Ir a un resultado lo deja a la vista, no sólo en su página**: a un tercio del
  alto y, con zoom, encuadrado en horizontal. El alto de la página sale de la
  proporción ya medida, porque casi nunca está compuesta.
- **Lo encontrado se pinta en tinta y el resultado actual en el rojo**, nunca en
  un color de subrayado: no es algo que uno haya marcado.
- **El índice del PDF va en el diálogo de «Ir a…»**, que se abre tocando el
  número de página. Es la misma pregunta y la barra no tiene sitio. Se recorre
  con techo de entradas y de nivel y mirando cada entrada por identidad: un
  índice es una lista enlazada de un fichero de fuera y puede dar la vuelta
  sobre sí mismo.
- **Los enlaces del PDF se leen con el primer toque simple**, que es cuando se
  abre la capa de texto si no estaba abierta: tocar es un gesto que se hace a
  propósito, y desplazarse no cuenta. En modo subrayado el toque sigue marcando
  una palabra y no sigue enlaces.
- **Los internos se resuelven de las tres maneras** —destino directo, acción «ir
  a» y destino con nombre— y lo que no se sabe resolver se descarta: un toque
  que no hace nada es mejor que uno que lleva a otra página. La altura del
  destino sólo se usa con la página sin girar.
- **Seguir un enlace interno apunta de dónde se venía**: aparece «Volver a la p.
  N» y el botón atrás hace lo mismo. Una nota al pie es ir y volver.
- **Los externos pasan por `urlSegura` —sólo `http`, `https` y `mailto`, lista
  blanca— y se confirman con la dirección entera a la vista.** Un PDF es un
  fichero de fuera: un `intent:` abriría otra aplicación con parámetros
  elegidos por quien hizo el documento. Otras acciones de PDF —lanzar, enviar
  formularios, JavaScript— no se siguen.
- **La zona de un enlace se agranda un 1,5 % para tocarla** y, si dos se
  solapan, gana la que contiene el punto o la más pequeña (`enlaceEn`, con
  tests): una llamada de nota es un superíndice más pequeño que una yema.
- **La capa de texto se abre tarde y nunca al abrir el libro.** Analizar un
  escaneado de cincuenta megas cuesta segundos y memoria, y quien sólo va a leer
  no tiene por qué pagarlos: se abre al entrar en modo subrayado, al buscar, al
  pedir las notas o el índice del documento, o con el primer toque simple. Y se carga con `setupTempFileOnly`, a disco y no al
  montón, o el sistema mata el proceso a media lectura.
- **Una página sin texto no es un fallo.** Un escaneado sin OCR es una imagen:
  `palabras()` devuelve la lista vacía y el arrastre vuelve a marcar la zona,
  como antes. Lo decide la página, no un interruptor.
- **Las notas que trae el PDF dentro se leen, no se tocan.** Van en su propia
  sección del panel, sin borrar y sin sincronizar, y en la página se pintan en
  contorno y no en relleno: mezclarlas con las propias prometería que se pueden
  borrar, y están dentro del fichero.
- **Al leerlas no hay lista blanca de subtipos.** Se descarta sólo lo que no es
  una nota —`Popup`, `Link` y `Widget`— y todo lo demás entra, con nombre en
  castellano si se sabe y «Anotación» si no. Con la lista cerrada que había
  antes, un `Line`, un `Polygon` o un `Redact` con su comentario dentro
  desaparecían sin decir nada y el documento parecía no traer notas.
- **El texto de una nota viene por dos sitios.** `Contents` es el llano y es el
  normal, pero unos cuantos anotadores escriben sólo `RC`, el mismo comentario
  en XHTML, **dejando `Contents` vacío**. Mirando sólo el primero, esos
  documentos salían sin una sola nota aunque las tuvieran todas.
- **La sección de notas del documento se pinta siempre, aunque salga vacía.**
  Escondiéndola, un PDF que PDFBox no puede abrir —cifrado con contraseña, o
  roto— se veía exactamente igual que uno que no trae notas. Ahora lo dice, y
  `notasIncrustadasIlegibles` distingue las dos cosas.
- **El encuadre se vuelve a acotar cuando cambia el zoom o el tamaño del
  hueco.** El tope derecho es cero pase lo que pase, pero el izquierdo sale del
  zoom, y acotando sólo al arrastrar bajar el zoom con el botón, con el doble
  toque o girando el teléfono dejaba un desplazamiento que ya no era legal: el
  documento se iba fuera de la vista por la izquierda y, con el zoom otra vez a
  uno, no había forma de traerlo —el gesto de un dedo sólo actúa si hay zoom—.
  Se acota también al pintar: el efecto llega un fotograma tarde.
- **Dentro del pellizco se acota con el zoom pedido, no con el de la
  composición.** `collectAsState` no se entera hasta la recomposición siguiente,
  y con el valor viejo el margen se queda corto mientras se amplía.
- **Todo cambio de zoom se ancla a un punto, y pasa por `ampliarEn`**: entre
  los dedos en el pellizco, bajo el dedo en el doble toque, el centro del hueco
  con los botones. Sólo el pellizco se anclaba; los otros dos ampliaban desde la
  esquina y lo que se leía se iba de la vista. El doble toque llega en
  coordenadas de la página sin ampliar y hay que pasarlo al hueco sumando dónde
  empieza la página en la lista.
- **El zoom se ancla al punto medio entre los dedos**, nunca a una esquina.
  Ampliar es acercarse a algo, y ese algo es lo que hay entre los dedos: ese
  punto del documento se queda quieto debajo. `transformOrigin` sigue en la
  esquina —es lo que hace que la anchura escalada sea una multiplicación y el
  encuadre se pueda acotar con una cuenta—, así que la compensación se hace a
  mano en los dos ejes con el factor **ya recortado** por el techo y el suelo:
  con el factor pedido, seguir pellizcando en el tope movería el documento sin
  ampliarlo. El eje vertical lo lleva la lista, que mide en píxeles de
  rasterizado, de ahí la división por la escala.
- **El techo de rasterizado sale de la memoria concedida, no de una constante.**
  `Runtime.maxMemory()` va de 96 MB a 512 según el teléfono; un número fijo o se
  queda corto en el bueno o tira el malo. Se reserva como mucho un octavo del
  montón para una sola página. Por encima de unos tres aumentos la página entera
  se estira en vez de repintarse, y encima va el mosaico.
- **El mosaico pinta sólo el trozo visible de cada página, a la resolución de
  la pantalla**, cuando la página se estira (`seEstira`). Ese trozo nunca pasa
  del tamaño de la pantalla, así que la memoria no crece con el zoom. Se pide
  cuando zoom, encuadre y lista llevan 200 ms quietos —pintar mientras se mueve
  es lo que daba el tirón—, y se coloca en coordenadas de la página: viaja con
  ella y nunca se ve descolocado, sólo algo más blando hasta el siguiente. La
  región se redondea **hacia fuera** (`regionEnPixeles`), o quedaría un borde de
  un píxel ampliado sin cubrir. Geometría en `Encuadre.kt`, con tests.
- **La página siguiente se pinta antes de que asome**, cuando la lista lleva
  400 ms quieta y si la caché no la tiene ya a ese ancho. Sólo la siguiente: al
  leer se baja.
- **La lista del lector se dispone al ancho del hueco y nunca más; quien amplía
  es la GPU.** Es la regla de la que cuelga todo el zoom, y se tardó tres
  intentos en dar con ella. Lo que se ve ocupa `anchoLista * zoom` empezando en
  `desplazamientoX`, que es exactamente el intervalo que acota `margenX()`: la
  cuenta del encuadre es correcta **por construcción**. En cuanto la lista se
  mide con otra anchura aparece un desfase constante entre lo que se dibuja y lo
  que el encuadre cree que se dibuja, y entonces sobra documento por un lado y
  falta por el otro: con `width(anchoRaster)` el `Box` recortaba la anchura en
  silencio y al soltar los dedos se veía sólo el borde derecho; con
  `requiredWidth(anchoRaster)` la lista sí crecía, pero pasaba a medir más que
  su `Box` —`BoxMeasurePolicy` devuelve `max(minWidth, hijo)`— y el ancho del
  hueco dejaba de ser el ancho del hueco.
- **El zoom que se ve y el zoom al que se pinta son dos cosas distintas.**
  `estado.zoom` sigue al dedo y lo aplica la GPU con `graphicsLayer`;
  `zoomRaster` **no dimensiona nada**, sólo dice a cuántos píxeles se rasteriza
  cada página, o sea lo nítida que se ve, y se mueve 180 ms después de que el
  gesto pare. Rasterizar en cada paso del pellizco era lo que daba el tirón.
- **Ampliar no vuelve a medir nada, y por eso no hay scroll que recolocar.** El
  alto de cada página sale del ancho de la lista, que no se mueve con el zoom.
  Mientras el alto sí dependía del rasterizado hubo que recolocar el scroll a
  cada cambio, y eso trajo su propio fallo: `scrollToItem` fuerza una medida en
  el acto con las alturas viejas, el desplazamiento se salía de la página, la
  lista pasaba a la siguiente guardando el resto y ese resto se reinterpretaba
  luego en píxeles más grandes. Nada de eso existe ya; si algún día el alto
  vuelve a depender del zoom, vuelve el problema entero.
- **La barra del lector va en una fila cuando el hueco pasa de 600 dp**
  (`ANCHO_BARRA_EN_UNA_FILA_DP`): el teléfono en horizontal o una tableta. Con
  dos filas se comía un tercio de la pantalla en horizontal, y lo que sobraba
  ahí era ancho, no alto.
- **El zoom de los botones y del doble toque se anima; el del pellizco no.**
  Cada fotograma pasa por `ampliarEn` con el mismo centro, y como cada paso deja
  quieto ese punto, la animación entera también. Cualquier toque la para, como
  para la inercia.
- **El panel de notas es una pantalla, no un diálogo**, con filtro por color
  cuando hay más de uno. En un diálogo de 420 dp una docena de subrayados se
  repasaba por una rendija.
- **8 dp de fondo entre páginas, no 2**: con 2 se confundía con un filete del
  propio documento. Y mientras una página se pinta lleva su número en gris,
  arriba a la izquierda: un blanco a secas no dice si está llegando o está en
  blanco de verdad.
- **Lo leído, en la estantería, es una regla de 2 px en tinta sobre gris, nunca
  en rojo**: una lectura a medias no reclama atención. La descarga en curso,
  que sí, tiene la suya y la tapa.
- **El papel —blanco, sepia, noche— es un filtro de color al dibujar, no al
  rasterizar**: cambiarlo no repinta nada ni invalida la caché. Lo que va
  encima —subrayados, resultados— no pasa por el filtro, o un subrayado
  amarillo dejaría de serlo. Noche invierte y comprime (el negro sube a gris
  claro, no a blanco), y también invierte las fotos: es el precio de que valga
  para cualquier PDF. El fondo de la página va a juego con lo que el filtro hace
  del blanco, para que no parpadee al llegar.
- **El papel se guarda en preferencias propias (`lectura`)**, no con las de
  sincronización: `Ajustes.olvidar()` borra ésas al desemparejar, y el color
  del papel no es de la cuenta.
- **El menú «Vista» es el porcentaje de zoom**: ajustar al ancho y papel. La
  barra no tenía sitio, y es el número que dice cómo se está viendo la página.
- **Subrayar propone, no guarda.** Arrastrar o tocar una palabra deja una
  `SeleccionPendiente` con dos tiradores; se guarda con «Aceptar» o con «Nota»
  —que la guarda con su nota— y se tira con «Descartar», tocando fuera del
  texto, saliendo del modo o buscando. Un toque en falso dejaba antes una marca
  hecha. Mientras el dedo arrastra, la selección vive en la página; sube al
  modelo al soltar, o cada movimiento recompondría la pantalla entera.
- **Un tirador mueve su extremo y deja el otro quieto** (`seleccionEntrePalabras`
  con el índice del otro como ancla). Se arrastra con la corrección del punto
  del texto al que apunta, no con el dedo, que está debajo tapándolo; y el
  arrastre empieza en el primer contacto, no donde se reconoce el gesto, que ya
  puede ser la palabra de al lado.
- **Deshacer y rehacer son dos pilas** (`HistorialSubrayados`, con tests).
  Rehacer crea un subrayado nuevo con otro id: no se le quita la lápida al
  borrado, que puede haber viajado ya al servidor. Las escrituras van de una en
  una y en orden (`cerrojoEscrituras`), o deshacer justo tras rehacer intentaba
  borrar algo que todavía no existía. Lo borrado desde el panel sale de la pila.
- **La caja de una palabra va del ascendente al descendente de la fuente**,
  nunca de `getHeightDir()`: eso es media caja de la fuente, se queda por debajo
  de una mayúscula y dejaba capitales y acentos fuera del subrayado. Además abría
  entre renglones un hueco más alto que el renglón, y el dedo que caía ahí cogía
  la palabra más cercana **por su centro**, a menudo de otra línea. Ahora el
  dedo fuera de todo renglón va a la caja más cercana con la vertical pesando
  cuatro veces más (`palabraEn`), y los renglones de una selección se reparten
  la franja en que se tocan (`sinSolapes`) para no teñirla dos veces.
- **El subrayado va por detrás del texto**: multiplicar sobre blanco y sepia,
  trama (`Screen`) sobre el papel de noche. Encima y con transparencia velaba
  las letras. Lo que se está seleccionando se pinta igual que quedará.
- **Exportar notas y compartir una cita es mandar texto con la hoja del
  sistema**, no escribir un fichero: no hace falta permiso de almacenamiento y
  quien lo recibe decide dónde va. Las notas salen en Markdown por página
  (`notasEnMarkdown`, con tests) y exportan todo, sin el filtro de color.
- **Las miniaturas tienen su propia caché**, pequeña y por número: en la de las
  páginas, una miniatura de 180 px sustituiría a la página nítida.
- **La barra del lector se esconde al bajar y vuelve al subir.** En horizontal
  se comía un tercio de la pantalla y dejaba el documento en una rendija. El
  criterio es el mismo en las dos orientaciones: al leer se baja mucho más de lo
  que se toca un control, y tener dos comportamientos según cómo se sujete el
  teléfono sería una cosa más que explicar.
- **El sentido del desplazamiento sale del sitio de la lista, no de un
  `nestedScroll`.** Con zoom, el movimiento vertical lo mete el detector de
  gestos con `dispatchRawDelta`, que **no pasa por la cadena de scroll
  anidado**: un `NestedScrollConnection` no vería nada en cuanto se amplía. El
  par (página, desplazamiento dentro de ella) sí crece y decrece siempre, y con
  eso se sabe hacia dónde se va sin saber cuánto mide cada página. El umbral se
  divide por el zoom, porque la lista mide sin ampliar y si no haría falta
  arrastrar ocho veces más al octavo aumento.
- **Con zoom, el lanzamiento hay que ponerlo a mano.** Al consumir el gesto, la
  lista deja de verlo y con él se pierde su inercia: el documento se paraba en
  seco al levantar el dedo y recorrer un libro ampliado era repetir el arrastre.
  Se apunta la velocidad con un `VelocityTracker` **sobre un solo dedo y
  siguiéndolo por identificador** —si el que quedaba se levanta y queda otro,
  sus posiciones no son continuación de las del primero— y al soltar se anima
  con `rememberSplineBasedDecay`, el mismo decaimiento que usa cualquier lista
  de Compose: así el documento frena como frena el resto del teléfono. Después
  de un pellizco no se lanza nada, porque con dos dedos lo que se mide es el
  centroide y eso no es la velocidad de ninguno.
- **Los dos ejes se lanzan juntos y cada uno mide en lo suyo.** El vertical lo
  lleva la lista, que mide sin ampliar, así que la velocidad de pantalla se
  divide por el zoom; el horizontal es encuadre en píxeles de pantalla y va tal
  cual. Los dos paran en cuanto dejan de avanzar —final del documento, borde del
  encuadre—, o se gastarían fotogramas para no mover nada. Lanzar en diagonal y
  que se pare sólo la mitad se nota enseguida.
- **Tocar para en seco lo que siguiera rodando**, como en cualquier lista.
- **Con el modo subrayado puesto, la barra no se esconde**, y arriba del todo
  tampoco: el interruptor para salir del modo está en la barra, y el principio
  del documento es donde se llega al abrir el libro. Esconderla en esos dos
  sitios deja sin salida.
- **Girar el teléfono rehace la composición, pero no el modelo.** `MainActivity`
  no declara `configChanges`, así que Android recrea la actividad: la
  composición se tira y nace una `LazyListState` nueva y vacía. El
  `LectorViewModel` sobrevive, porque cuelga de la entrada de navegación. Por
  eso la pantalla se recoloca **en cada nacimiento de la composición**, con un
  guardián `remember` pelado y nunca un `rememberSaveable`: tiene que volver a
  false al girar, que es justo cuando hay que recolocarse.
- **Para recolocarse se mira la posición viva del modelo, nunca
  `progresoInicial`.** Ése se lee una sola vez al abrir el documento y no se
  mueve en toda la sesión; restaurar con él devolvía a la página donde se abrió
  el libro cada vez que se giraba el teléfono. El efecto que lo hacía decía en
  un comentario «sólo la primera vez», pero no tenía guardián: lo único que lo
  sujetaba era que la composición no se rehiciera.
- **El encuadre horizontal se guarda en fracción del documento, no en
  píxeles.** El documento ampliado mide `anchoViewport * zoom` y las dos cosas
  cambian al girar. Lo que se conserva es qué parte queda oculta por la
  izquierda, que va de 0 a `(zoom - 1) / zoom` **independientemente del ancho de
  la pantalla**: por eso al reponerla nunca hay que recortar nada. Va en
  `rememberSaveable` porque es lo único de la pantalla que el modelo no sabe —el
  zoom sí vive en el modelo—, y **no se apunta hasta haberla repuesto**: la
  composición nueva nace con el desplazamiento y el ancho a cero, y ese cero
  borraría lo guardado antes de que el hueco llegue a medirse.
- **La posición se guarda en milésimas de página, no en píxeles, y por eso
  sobrevive al giro.** El alto de una página sale del ancho del hueco, y el de
  horizontal no es el de vertical. Convertirlas exige el alto ya medido, así
  que se espera a la primera medida y se va en dos pasos: al borde de la
  página, que no depende de ninguna escala, y la fracción después.
- **La barra de posición mide en páginas, no en píxeles** (`posicionDe`). Una
  lista perezosa no sabe cuánto mide entera y las páginas no tienen por qué
  medir lo mismo. El final es `paginas - visibles`, no `paginas`: si no, el
  tirador abajo del todo dejaría la última página fuera.
- **De la barra sólo se toca el tirador**, nunca la franja, y va **fuera** de la
  caja de gestos, como hermana: ese detector trabaja en la pasada `Initial` y
  con zoom se queda el arrastre antes de que llegue a ningún hijo. Desaparece en
  modo subrayado, porque el borde derecho es donde acaban los renglones.
- **El salto pedido por la barra es un estado, no una corrutina por evento.**
  El dedo manda decenas de posiciones por segundo; `snapshotFlow` se queda con
  la última mientras termina el salto anterior.
- **Ir a una página es mover la lista y avisar al modelo** (`irA`). El modelo
  sólo apunta por dónde va la lectura: con sólo el aviso, tocar una nota en el
  panel cambiaba el número de página y el documento seguía donde estaba.
- **Editar una nota conserva su color**, no el activo. `editarNota()` estuvo
  escrito con el color activo mientras nadie lo llamaba.
- **El zoom va en `SavedStateHandle`.** Girar no lo necesita, pero Android mata
  el proceso en segundo plano y el modelo nace de cero; la posición se salva
  porque está en la base de datos, el zoom no lo estaba.
- **La pantalla no se apaga en el lector** (`keepScreenOn` en la vista, no
  bandera de ventana: se quita sola al salir).
- **Las cuentas del lector viven en `ui/Encuadre.kt`, sin Compose y con tests**
  (`EncuadreTest`): margen y acotado del encuadre, fracción que sobrevive al
  giro, zoom anclado a un punto, posición en páginas y su inversa, ancho de
  rasterizado. Si una cuenta de éstas hace falta en la pantalla, se llama, no se
  vuelve a escribir en línea: escritas dentro de los `remember` no había forma
  de probarlas, y fueron justo las que se rompieron.
- **Lo que sigue sin verlo ningún test son las restricciones de medida de
  Compose**: que la lista mida lo que se cree que mide, que un gesto llegue a
  quien debe. Hace falta el aparato, y en esta máquina no lo hay. Los tres
  intentos fallidos del zoom compilaron, pasaron R8 y se firmaron igual de bien
  que el bueno.
- **El lector va en cuatro ficheros más las cuentas**: `LectorScreen.kt` (estado
  y montaje), `LectorPaginas.kt` (lista, pintado y lo que se dibuja encima),
  `LectorGestos.kt` (detector de gestos e inercia) y `LectorPiezas.kt` (barras y
  diálogos). Estaba todo en uno de casi mil quinientas líneas.
- **El mapa de bits de una página se recuerda por página, nunca por ancho.** Con
  el ancho en la clave, cada cambio de zoom lo ponía a nulo y la página se
  quedaba en blanco hasta terminar de repintarse. El anterior tiene que seguir
  en pantalla, estirado, hasta que el nuevo esté listo.
- **La caché de páginas guarda una por página, la más ancha.** Con el ancho en
  la clave, cada nivel de zoom dejaba otra copia de la misma página. Si lo que
  hay llega al ancho pedido se usa tal cual —al bajar el zoom no se repinta
  nada—; si no, se enseña estirado mientras se pinta el bueno.
- **Una página sin nada que enseñar espera 60 ms antes de pedir su pintado.**
  Al arrastrar la barra o lanzar el documento las páginas duran un fotograma o
  dos en la lista, y el renderer pinta de una en una: sin la espera, la que se
  quedaba en pantalla esperaba detrás de todas las que pasaron volando.
- **Las proporciones se miden una vez y de fondo** (`medirTodas`), soltando el
  cerrojo entre página y página: el `Mutex` es justo y el pintado nunca espera
  más de una medida.
- **`DocumentoPdf.close()` toma el cerrojo**, y todo lo que entra en él mira si
  ya se cerró. Cerrar el `PdfRenderer` nativo por debajo de un `render()` en
  curso no lanza una excepción: tumba el proceso.
- **Un único detector se ocupa de todos los gestos** (`gestosDeLectura`). Con un
  contenedor de scroll horizontal por fuera y una lista vertical por dentro,
  Compose ata cada gesto a una orientación y **no hay diagonal**: hay que
  repartir a mano las dos componentes del mismo arrastre. Con un dedo sólo actúa
  si hay zoom —sin él conviene dejar que la lista se desplace sola, con su
  inercia—; con dos, siempre, y consumiendo sólo cuando el pellizco ya ha movido
  algo, para que un segundo dedo apoyado no congele la lectura. Va por la pasada
  `Initial`, que baja de fuera adentro; en la principal la lista ya se habría
  quedado el gesto. Se desactiva en modo subrayado.
- **El escáner de códigos de barras es CameraX más ZXing en Java puro**, el
  mismo descodificador que la reserva del lector web. Nada de ML Kit: traería
  los servicios de Google, o un módulo que se descarga a la primera, para leer
  trece cifras. Se descodifica el **plano de luminancia** del YUV, enderezado
  antes según el giro del sensor —ZXing recorre filas y un código girado tiene
  las barras en columnas— y quitándole el relleno del `rowStride`, que casi
  nunca coincide con el ancho. El permiso de cámara se pide al entrar en el
  escáner, no al instalar, y el fotograma se mira y se tira: lo único que sale
  de esa pantalla es el número.
- **La biblioteca en papel también se gestiona desde el teléfono**, con las
  mismas reglas: el alta pasa por `LibraryService`, no por una segunda
  implementación, así que hereda el antiduplicado por ISBN (409, no 400: el
  móvil dice «ya lo tienes» en vez de «revisa los campos»), la descarga de la
  portada a R2 y la auditoría. **La consulta a Open Library la hace el Worker**,
  igual que en la web: la dirección de quien usa la aplicación no llega a un
  tercero. El orden del catálogo también es del Worker, por lista cerrada.
- **El catálogo no se guarda en local.** Se lee de la biblioteca cada vez. La
  estantería de PDF sí se guarda, porque se lee sin red; el catálogo se consulta
  delante de las baldas, se edita poco y son fichas de texto. Guardarlo sería
  otra sincronización que mantener a cambio de casi nada.
- **Las portadas del catálogo se guardan remuestreadas**, nunca a tamaño
  completo: se pintan a 44 dp de ancho y una sola portada entera pasa de tres
  megas, así que en la caché cabían tres o cuatro. Se decodifican con
  `inSampleSize` a 256 px y en `RGB_565`, que es la mitad de bytes y en una uña
  no se distingue; el techo de la caché sale de la memoria concedida, como el
  del rasterizado del lector.
- **«Ya pedida» y «ya guardada» son cosas distintas.** Marcar una portada como
  pedida y no borrar la marca al caerse de la caché la dejaba en blanco para
  siempre: al bajar por el catálogo las de arriba desaparecían y no volvían. El
  conjunto de en curso se vacía al terminar la descarga y sólo se da por perdida
  la que el servidor no ha sabido dar —y hasta eso se reintenta al recargar la
  lista, porque no hay forma de distinguir eso de que se cayera la red—.
- **Los campos de texto opcionales se envían vacíos, nunca nulos.** «Opcional»
  en Zod significa que puede faltar, no que pueda valer `null`: un nulo
  explícito devuelve un 400 sin explicación. La cadena vacía sí la entiende. Los
  numéricos sí admiten nulo, que es como se dice «sin año».
- **Un PDF con contraseña se abre sin dejar copia descifrada a la vista.** En
  Android 15 o más, `PdfRenderer` acepta la contraseña (`LoadParams`) y no hay
  copia. En los anteriores, PdfBox descifra a la caché privada y **el fichero se
  borra en cuanto el renderer tiene su descriptor**: sigue legible para él —es
  Linux— pero no queda ruta que lleve a él. Si el proceso muere en ese
  instante, `borrarDescifrados()` limpia al arrancar. No lo cambies por una
  copia que se borre al cerrar: eso deja el libro en claro en disco todo el rato
  que se lee.
- **La contraseña vive sólo en la memoria del modelo**, mientras el documento
  está abierto: la capa de texto la necesita después, cuando se abre. No se
  guarda, no se sincroniza y no va a ningún log; la siguiente vez se pide.
  `DocumentoProtegido` y `ContrasenaIncorrecta` son excepciones distintas para
  que el diálogo diga «incorrecta» sólo cuando se escribió alguna.
- **Al salir de un documento que no llegó a abrirse no se guarda el progreso.**
  La posición viva es la de partida, la página 1, y guardarla pisaba por dónde
  se iba: entrar en un libro protegido o desaparecido y volver lo dejaba al
  principio.
- **El token se cifra con el Keystore de Android** (AES/GCM) y
  `allowBackup="false"`. La copia de seguridad de Google no puede llevarse una
  credencial de este teléfono a otro.
- **Ningún permiso de almacenamiento.** Los PDF se abren con
  `ACTION_OPEN_DOCUMENT` y permiso persistente sobre esa URI.
- **Lo que llega por `ACTION_VIEW` se copia, no se enlaza.** Esa URI es un
  préstamo de un solo uso que no admite permiso persistente, y además WhatsApp y
  Telegram la sirven desde una caché suya que vacían cuando quieren: el
  documento se abría bien y, al volver del segundo plano un rato después, la
  aplicación decía que ya no estaba. `importarEfimero()` se trae el fichero a
  `filesDir/importados`, escribiendo en un temporal y renombrando al final para
  no dejar medio PDF con pinta de bueno. Cuesta hasta cincuenta megas por
  documento y se paga a propósito: llegó de fuera y nadie más se hace cargo.
- **Con copia, la URI prestada no se guarda**, y **quien tiene fichero propio se
  abre por el fichero** —lector y capa de texto— sin mirar la URI. Un local
  puede ser entonces una URI del sistema o una copia nuestra, y `disponible` lo
  contempla.
- **La copia sí se borra al quitar el documento de la estantería.** La URI de un
  local del selector sólo se olvida —el fichero es de quien lo tiene—, pero los
  megas de lo importado son nuestros.
- **Kotlin admite comentarios de bloque anidados**: un `/*` dentro de un KDoc
  abre otro comentario que nunca se cierra y el fichero entero deja de
  compilar con «Unclosed comment» al final. No escribas rutas con comodín
  dentro de un comentario.
- **La compilación contra staging lleva `applicationId` propio** (sufijo
  `.staging`) y su nombre en el lanzador. Sin eso, instalar el APK de staging
  encima del de producción lo sustituye —misma firma— y hereda su base de
  datos: documentos de un entorno apuntando al otro.
- **El almacén de claves de firma no vive en el repositorio.** Se pasa por
  propiedades de Gradle (`-PtdlKeystore=…`). Sin ellas se compila igual, sin
  firmar.
- **`npm run apk:publish` lee la versión del `build.gradle.kts`**, no de un
  argumento, y sube el manifiesto **después** del binario. Un manifiesto que
  anuncia una versión y entrega otra no se nota hasta que alguien no recibe la
  actualización.

## Reglas de operación y despliegue

La cuenta de Cloudflare está en **plan Free**, y eso decide cosas del código:

- **Nada de `limits.cpu_ms` ni de funciones de pago en `wrangler.jsonc`.** Un
  `cpu_ms` puesto ahí dejó el Worker de producción devolviendo 1101 en toda
  petición que hiciera E/S —sólo respondía `/robots.txt`, el único handler sin
  ella—, y hoy la API lo rechaza al desplegar con el código 100328.
- **Las Transformaciones de imagen no están activas**, así que `IMAGE_RESIZING`
  va en `false` en staging y en producción. Con `true`, cada portada pide
  `/cdn-cgi/image/…` y recibe un 404. Si algún día se activan, se vuelve a
  `true` en los dos.
- **Bot Fight Mode bloquea en el borde a los clientes que se identifican como
  scripts.** Un `User-Agent` de `Python-urllib` recibe un 403 que **no llega al
  Worker**. Por eso `scripts/import-mylibrary.py` manda un agente propio. Para
  distinguir quién rechaza, mira `X-Request-Id`: sólo lo ponemos nosotros —
  `cf-ray` lo lleva todo lo que pasa por Cloudflare, respuestas nuestras
  incluidas.

Sobre los dominios:

- **Un Custom Domain no se puede crear si el nombre ya tiene un registro DNS
  propio.** El apex estuvo devolviendo 522 por eso: había un registro proxied
  del registrador apuntando a un origen muerto. Se borra primero el registro y
  luego se crea el dominio.
- **Recién publicado un subdominio, los resolutores domésticos siguen
  contestando «no existe» un rato.** Es caché negativa, no una caída: se
  compara `dig +short <host>` con `dig @1.1.1.1 +short <host>`. El script de
  importación trae `--ip` para saltárselo.
- **El de staging es `books-staging.` y no `books.staging.`**: el certificado
  universal de Cloudflare cubre un solo nivel de subdominio.

Y una trampa de la que ya se ha salido dos veces:

- **El interruptor de Turnstile del acceso vive detrás del propio acceso.** Si
  deja fuera a quien administra, la salida sin navegador es
  `npm run turnstile:off -- --env production`.

## Tropiezos que ya han pasado y vuelven a pasar

Esto no son reglas de código: son cosas de esta máquina y de este repositorio
que cuestan media hora cada vez que se olvidan.

### Del repositorio

- **Ningún documento dice qué está commiteado; lo dice git.** Hubo un
  `CAMBIOS-PENDIENTES.md` que se quedó tres veces describiendo como pendiente
  algo que ya estaba en `HEAD`. Se borró por eso. Compruébalo antes de escribir
  nada: `git status`, `git cat-file -e HEAD:<fichero>` y
  `git show HEAD:<fichero> | grep …`.
- **El historial antiguo no sirve de guía**: cinco commits seguidos se llaman
  todos `# Cambios pendientes de commitear`. De `9e45c2f` en adelante los
  mensajes sí describen el cambio; para lo anterior, se averigua mirando el
  diff, no leyendo el mensaje.
- **El chequeo «Sin secretos en el repositorio» ya no falla siempre**, y por eso
  vuelve a significar algo. Fallaba por dos motivos ajenos al trabajo: los
  volcados `backup-prod-*.sql` del directorio —ignorados por git, pero el script
  miraba el disco— y un token inventado en `tests/integration/movil.test.ts`.
  Ahora salta lo que git ignora, salvo los `.env`, que se miran precisamente
  porque no deben commitearse; y un hallazgo se silencia escribiendo
  `NO-ES-UN-SECRETO` **en la misma línea**, donde se ve al revisar. Si vuelve a
  ponerse rojo, es de verdad: no lo ignores.
- **Los tests de integración necesitan las islas compiladas.** Hay una prueba
  que pide `/assets/books.js` al subdominio privado para comprobar que los
  estáticos se sirven sin sesión, y ese fichero lo genera `npm run build:client`.
  En local nunca falla porque el bundle ya está ahí; en CI hubo que compilarlo
  antes de los tests, no después.
- **Los tests de integración fallan de vez en cuando sin motivo**, con un
  `Unhandled Rejection: fetch failed / ECONNRESET` al cerrar workerd. Ha pasado
  dos veces en corridas completas y en ninguna se reprodujo al repetir. Antes de
  dar por roto algo, vuelve a correr `npx vitest run --project integration`.
- **No confundas eso con los timeouts, que eran otra cosa y ya están
  arreglados.** El proyecto de integración llevaba los 5 s por omisión de
  Vitest, pensados para un test en proceso, y aquí cada petición cruza workerd:
  los que encadenan diez o quince —el limitador por IP, el bloqueo de cuenta,
  el umbral de reportes— tardan hasta 3,9 s en una máquina descansada. Con el
  portátil a dos tercios de velocidad se pasaban del tope y el preflight salía
  rojo sin nada roto: catorce fallos compilando la release de Android al lado,
  tres con la máquina a medias, ninguno en limpio. El tope está ahora en 20 s
  **en `vitest.integration.config.ts`**, no test a test ni en los unitarios.
  Si vuelves a ver `Test timed out in 20000ms`, eso ya no es la carga.
- **Antes de dar por intermitente un fallo, guarda el log.** La diferencia entre
  un `ECONNRESET` al cerrar y un timeout por carga no se ve en el resumen, y sin
  el log no hay forma de distinguirlos después. Vuelcan a fichero y se miran:
  `npx vitest run --project integration > /tmp/…/integracion.log 2>&1`.

### Del entorno

- **Gradle necesita `ANDROID_HOME`**: `ANDROID_HOME=$HOME/Android/Sdk ./gradlew
  …`. Sin él dice «SDK location not found» y no hay `local.properties` en el
  repositorio.
- **La firma se pasa a Gradle por entorno, nunca por `-P`.** El shell es zsh, que
  no parte una variable sin comillas por los espacios: un `$ARGS` con las cuatro
  propiedades llegó a Gradle como un solo `-PtdlKeystore=…` con las otras tres
  dentro, Gradle respondió que el fichero no existía **citando la ruta entera**,
  y la contraseña del almacén acabó en el log, en el informe de problemas y en
  el log del demonio. Se exporta cada clave como `ORG_GRADLE_PROJECT_<clave>`
  desde `~/.tdl/firma.properties`: no sale en la línea de órdenes ni en ningún
  mensaje de error de argumentos.
- **El directorio de trabajo del shell persiste entre comandos.** Un `cd android`
  para compilar deja los comandos siguientes ahí, y `git ls-files --others`
  empieza a mentir. Vuelve al raíz o usa rutas absolutas.
- **La compilación de release tarda entre 8 y 11 minutos** y se ha comido el
  tiempo máximo de un comando en primer plano más de una vez. Lánzala en segundo
  plano. Ojo: un `clean` que se corta a medias deja el APK borrado y hay que
  rehacerlo entero.
- **No hay teléfono ni emulador.** Todo lo de Android se verifica compilando,
  pasando R8 y comprobando la firma. Nada más. Dilo así al informar.

### De los despliegues

- **El CI despliega con `master`, no con `main`.** Estuvo escrito `main` desde el
  principio y en este repositorio esa rama no existe, así que
  `.github/workflows/ci.yml` **no se ejecutó nunca**: producción se desplegaba a
  mano y el semáforo no significaba nada. Si algún día se renombra la rama, hay
  que tocar los dos workflows.
- **Sin secretos en GitHub, el CI compila pero no despliega.** Hacen falta
  `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `E2E_ADMIN_EMAIL` y
  `E2E_ADMIN_PASSWORD`. **Ahora los jobs que los necesitan se saltan en vez de
  fallar**: un secreto no se puede leer desde un `if:` de job, así que el job
  `secretos` lo mira en un paso y publica por `outputs` si está o no está —nunca
  su valor—, y los demás cuelgan de eso. Fallar era peor que no hacer nada: el
  semáforo llevaba en rojo desde siempre y había dejado de significar algo. El
  resumen del run dice cuáles faltan.
- **Un E2E saltado no bloquea producción; uno que falla, sí.** Si no, poner sólo
  los dos secretos de Cloudflare dejaría producción sin desplegar nunca y sin
  decir por qué.
- **`npm audit` se mira sobre lo que se empaqueta, no sobre el árbol entero.**
  `--omit=dev` deja las tres dependencias de runtime, y eso es lo bloqueante. El
  resto es herramienta —wrangler, `@cloudflare/vitest-pool-workers`— y sus
  avisos son de `undici` y `ws`, que ni se despliegan ni escuchan nada aquí;
  arreglarlos pide un salto de versión mayor de la propia herramienta. Se siguen
  mirando, pero informando (`continue-on-error`). Auditarlo todo junto y en
  bloqueante es la forma segura de que un aviso de verdad pase desapercibido.
- **Que algo esté commiteado no quiere decir que esté desplegado.** Lo que corre
  en producción se comprueba con `npx wrangler deployments list --env
  production`, nunca leyendo el historial de git.

- **Antes de migrar, copia de seguridad de las dos bases**: `npx wrangler d1
  export DB --env production --remote --output backup-prod-<fecha>-antes-<mig>.sql`.
  El patrón `backup-prod-*.sql` ya está en `.gitignore`.
- **Después de migrar, verifica columna a columna**, no te fíes del ✅ de
  wrangler: `SELECT name FROM pragma_table_info('<tabla>')`. Es lo que enseñó
  `0004_movil.sql`, que se aplicó «bien» y se había dejado dos columnas por el
  camino.
- **Antes de publicar un APK, compara su certificado con el del que ya está
  publicado**: descarga `/aplicacion/descargar` y pasa `apksigner verify
  --print-certs` a los dos. Con una firma distinta nadie podría actualizar.
- **Después de publicar, comprueba que lo servido es lo compilado**: `sha256sum`
  del binario local contra el que devuelve la descarga, y que el manifiesto
  anuncia esa misma versión.
- **Staging ya no se usa: todo va directo a producción** (decisión del 27 de
  noviembre de 2026). Sin entorno de ensayo, el preflight completo es la única
  red, y el orden es: preflight → copia de la base → migrar → verificar columna
  a columna → desplegar → probar en producción. Los recursos de staging —Worker,
  D1, R2, KV— siguen existiendo; borrarlos es una decisión aparte e irreversible.
  El workflow de CI todavía tiene sus jobs de staging, que se saltan sin
  secretos.

## Antes de dar algo por terminado

```bash
npm run preflight
```

Encadena secretos, lint, typecheck, tests unitarios y de integración, build,
`deploy --dry-run` en los tres entornos y E2E. Devuelve código distinto de cero
si algo falla. Para iterar rápido: `npm run preflight -- --quick`.

Para probar a mano: `npm run local` deja el entorno completo levantado
(D1 migrada y sembrada, R2, KV, Durable Objects y usuario administrador).

## Estado del proyecto

*Al 27 de noviembre de 2026.*

Esta sección sólo recoge lo que **no se deduce de git**. Lo que está commiteado
se mira con `git log` y `git show`, nunca leyendo un documento: describir aquí el
estado del árbol de trabajo salió mal tres veces —el documento se quedaba
diciendo «pendiente» sobre algo que ya estaba en `HEAD`— y por eso se borró
`CAMBIOS-PENDIENTES.md`, que existía justo para eso.

- Desplegado en **producción**: `https://triangulodelectores.site`, con la
  biblioteca privada en `books.triangulodelectores.site`. Staging
  (`staging.` y `books-staging.`) se dejó de usar el 27 de noviembre de 2026 y
  ya no recibe despliegues; su código se quedó en el de ese día.
- Producción lleva **seis** migraciones aplicadas, hasta
  `0006_periodos_y_episodios`. **`0007_prestamos` está escrita y no aplicada**:
  hay que aplicarla antes de desplegar el código que la usa, o el catálogo y la
  edición de libros fallan al leer columnas que no existen.
- **Lo desplegado y lo commiteado pueden no coincidir**: el despliegue lo hace
  el workflow de CI al empujar a `main`, así que la referencia de qué corre en
  producción es la versión que informa Cloudflare, no la última línea de este
  fichero. Compruébalo con `npx wrangler deployments list --env production`.
- **El sitio público está casi vacío**: 2 reseñas y 137 pendientes en
  producción, 135 de ellos activos y públicos. La biblioteca privada tiene el
  catálogo de 229 libros importado desde MyLibrary. Es el dato que más condiciona
  qué merece la pena hacer: no hay tráfico que optimizar todavía.
- **La aplicación Android existe y compila**, en `android/`. El APK firmado
  **1.8.0** (versionCode 19) está publicado en el bucket de producción y se
  descarga de `triangulodelectores.site/aplicacion`, con la firma de siempre
  —huella `c7ad2857…`, comprobada con `apksigner` antes de cada publicación,
  porque una firma distinta impediría actualizar—. **Nunca se ha
  ejecutado en un teléfono**: no hay dispositivo ni emulador en la máquina de
  desarrollo, así que está verificada de compilación y firma, no de uso.
- **El tamaño del APK no sirve para distinguir versiones**: la 1.2.0 y la 1.2.1
  pesan exactamente lo mismo, 9.212.285 bytes, y son binarios distintos. Lo que
  distingue es el `sha256`, el `versionCode` que declara el propio APK y, si
  hace falta, el hash del `classes.dex`. Comparar tamaños habría dicho que no se
  había compilado nada.
- **El almacén de claves de firma vive fuera del repositorio**, en
  `~/.tdl/tdl-release.jks`, con su contraseña en `~/.tdl/firma.properties`.
  Perderlo significa no poder publicar más actualizaciones de la aplicación:
  cópialo a un sitio seguro. El APK de staging lleva `applicationId` propio
  (`…lector.staging`), así que convive con el de producción en el mismo teléfono.
- **Producción tiene `TMDB_API_KEY`** desde el 2 de diciembre de 2026. Si se
  rota, se pone con `npx wrangler secret put TMDB_API_KEY --env production`
  desde una terminal normal: con `!` llega vacía.
- **Staging no lleva cron**: la cuenta está por encima del tope de cinco del
  plan Free y la API rechaza cualquier escritura en `/schedules`, incluso la
  lista vacía. Se quitó borrando el Worker y volviendo a desplegarlo, lo que se
  llevó sus secretos —hubo que reponerlos—. Mientras la cuenta siga por encima
  del tope, `wrangler deploy --env staging` termina en error aunque el Worker
  quede desplegado.
- `www.triangulodelectores.site` **devuelve 522**: le queda un registro DNS
  apuntando a un origen muerto, el mismo caso que tuvo el apex. Sin resolver.
- `wrangler.jsonc` no tiene marcadores pendientes: dominios, D1, KV, R2 y claves
  públicas de Turnstile son reales en los dos entornos.
- Pendiente en el **panel de Cloudflare**, que ningún script puede hacer: borrar
  el registro DNS de `www` y sustituirlo por una redirección al apex; SSL/TLS en
  Full (Strict) y Always Use HTTPS; las reglas de WAF y Rate Limiting del
  README §12; comprobar que el bucket R2 de producción **no** es público; y una
  comprobación de estado (Health Check) sobre `/health`, porque entre despliegues
  nada vigila producción.
- El plan de mejoras vigente —qué hacer y en qué orden para que el sitio tenga
  audiencia— vive fuera del repositorio, en el fichero de plan de la sesión del
  16 de septiembre de 2026. Lo ya hecho de ese plan: la copia de seguridad del
  sitio público y el panel de dispositivos emparejados.
