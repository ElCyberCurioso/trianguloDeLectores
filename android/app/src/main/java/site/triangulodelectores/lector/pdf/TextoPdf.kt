package site.triangulodelectores.lector.pdf

import android.content.Context
import android.net.Uri
import com.tom_roush.pdfbox.android.PDFBoxResourceLoader
import com.tom_roush.pdfbox.io.MemoryUsageSetting
import com.tom_roush.pdfbox.pdmodel.PDDocument
import com.tom_roush.pdfbox.pdmodel.PDPage
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.outline.PDOutlineNode
import com.tom_roush.pdfbox.pdmodel.interactive.action.PDActionGoTo
import com.tom_roush.pdfbox.pdmodel.interactive.action.PDActionURI
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotation
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationLink
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDNamedDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitWidthDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageFitRectangleDestination
import com.tom_roush.pdfbox.pdmodel.interactive.documentnavigation.destination.PDPageXYZDestination
import com.tom_roush.pdfbox.pdmodel.interactive.annotation.PDAnnotationMarkup
import com.tom_roush.pdfbox.text.PDFTextStripper
import com.tom_roush.pdfbox.text.TextPosition
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import site.triangulodelectores.lector.data.local.Documento
import site.triangulodelectores.lector.data.local.Origen
import site.triangulodelectores.lector.data.local.Rect
import java.io.Closeable
import java.io.File

/**
 * Una palabra de la página, con su sitio.
 *
 * Las coordenadas son las mismas 0..1 que guarda todo lo demás: relativas al
 * ancho y al alto de la página **ya girada**, con el origen arriba a la
 * izquierda, que es como la pinta `PdfRenderer` y como la entiende el lector
 * web. Sin normalizar, un subrayado hecho a un zoom no caería donde debe a
 * otro.
 */
data class Palabra(
    val texto: String,
    val x: Float,
    val y: Float,
    val w: Float,
    val h: Float,
) {
    val derecha: Float get() = x + w
    val abajo: Float get() = y + h

    /** Distancia al cuadrado de un punto al centro. Para «qué palabra es ésta». */
    fun distanciaA(px: Float, py: Float): Float {
        val cx = x + w / 2f
        val cy = y + h / 2f
        return (px - cx) * (px - cx) + (py - cy) * (py - cy)
    }

    fun contiene(px: Float, py: Float): Boolean = px in x..derecha && py in y..abajo
}

/**
 * Una nota que trae el propio PDF, escrita por quien lo hizo o por quien lo
 * anotó antes de que llegara aquí.
 *
 * No son las nuestras y no se mezclan con ellas: no se editan, no se borran y
 * no se sincronizan. Se leen, que es justo lo que no se podía hacer antes.
 */
data class NotaIncrustada(
    val pagina: Int,
    /** «Nota», «Subrayado», «Comentario»… en castellano, no el nombre PDF. */
    val tipo: String,
    val autor: String?,
    val texto: String,
    /** Dónde está en la página, si la lleva. Normalizado 0..1. */
    val rect: Rect?,
)

/**
 * Una entrada del índice del PDF —lo que los visores llaman marcadores o
 * esquema—, con su nivel de anidamiento.
 *
 * [pagina] es nula cuando la entrada no lleva a ningún sitio: pasa con los
 * títulos de parte que sólo agrupan, y con destinos que PDFBox no sabe
 * resolver. Se enseñan igual, porque quitarlos dejaría los capítulos de esa
 * parte colgando sin su título.
 */
data class EntradaIndice(
    val titulo: String,
    /** Desde uno, o nula si no lleva a ninguna página. */
    val pagina: Int?,
    val nivel: Int,
)

/**
 * La capa de texto del documento.
 *
 * `PdfRenderer` pinta la página y no dice qué pone en ella: eso es lo que
 * decidía media interfaz del lector y lo que hacía que un subrayado marcara una
 * zona en vez de unas palabras. Aquí se abre el mismo fichero **una segunda
 * vez** con PDFBox, que no pinta nada pero sí sabe dónde cae cada letra y qué
 * anotaciones lleva dentro.
 *
 * Dos cosas que no se negocian:
 *
 * - **Se abre tarde y sólo si hace falta.** Analizar un PDF escaneado de
 *   cincuenta megas cuesta segundos y memoria; abrirlo al entrar en el libro
 *   pagaría ese precio siempre, incluso para quien sólo va a leer. Se abre la
 *   primera vez que alguien subraya o pide ver las notas del documento.
 * - **El fichero se vuelca a disco, no al montón** (`setupTempFileOnly`). Un
 *   libro grande entero en memoria es la forma segura de que el sistema mate el
 *   proceso a media lectura.
 *
 * Que no haya texto es un caso corriente, no un fallo: un escaneado sin OCR es
 * una imagen y no lleva ni una letra. Entonces `palabras()` devuelve la lista
 * vacía y el lector vuelve al recuadro a mano, que para eso sigue estando.
 */
class TextoPdf private constructor(private val documento: PDDocument) : Closeable {

    /** PDFBox no es seguro entre hilos: una página cada vez, como el pintado. */
    private val cerrojo = Mutex()

    /*
     * Las palabras de las páginas ya leídas, **con techo**.
     *
     * Mientras sólo las pedía el subrayado, una por página tocada, no hacía
     * falta. La búsqueda las pide todas: un libro de mil páginas a unas
     * cuatrocientas palabras cada una son decenas de megas en objetos, en un
     * montón que en un teléfono modesto no llega a cien. Se quedan las últimas
     * usadas; buscar otra vez cuesta volver a extraer, no reventar el proceso.
     */
    private val palabrasPorPagina = object : LinkedHashMap<Int, List<Palabra>>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Int, List<Palabra>>) =
            size > PAGINAS_DE_TEXTO_EN_MEMORIA
    }
    private var notasLeidas: List<NotaIncrustada>? = null
    private var indiceLeido: List<EntradaIndice>? = null

    /** Los enlaces de las páginas ya miradas. Pocos por página, pero con techo igual. */
    private val enlacesPorPagina = object : LinkedHashMap<Int, List<Enlace>>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<Int, List<Enlace>>) =
            size > PAGINAS_DE_TEXTO_EN_MEMORIA
    }
    private var cerrado = false

    /**
     * Las palabras de una página, de la primera a la última en orden de
     * lectura. El orden importa: es lo que convierte «de aquí a aquí» en un
     * trozo de texto y no en un conjunto de palabras sueltas.
     */
    suspend fun palabras(indice: Int): List<Palabra> = withContext(Dispatchers.IO) {
        cerrojo.withLock {
            if (cerrado) return@withLock emptyList()
            palabrasPorPagina.getOrPut(indice) {
                runCatching {
                    val extractor = ExtractorDePalabras()
                    // Por el nombre del método, no por la propiedad sintética:
                    // esta clase también sobrescribe `startPage(PDPage)` y
                    // dejarlo a la resolución de Kotlin sería pedir problemas.
                    extractor.setSortByPosition(true)
                    extractor.setStartPage(indice + 1)
                    extractor.setEndPage(indice + 1)
                    // Devuelve el texto en una cadena que no se usa: lo que
                    // interesa se ha ido apuntando por el camino, con su sitio.
                    extractor.getText(documento)
                    extractor.palabras.toList()
                }.getOrDefault(emptyList())
            }
        }
    }

    /** Las notas incrustadas de todo el documento. Se leen una vez. */
    suspend fun notas(): List<NotaIncrustada> = withContext(Dispatchers.IO) {
        cerrojo.withLock {
            if (cerrado) return@withLock emptyList()
            notasLeidas ?: runCatching { leerNotas(documento) }
                .getOrDefault(emptyList())
                .also { notasLeidas = it }
        }
    }

    /**
     * Los enlaces de una página, internos y externos. Los externos llegan ya
     * filtrados por [urlSegura]: lo que no es web ni correo ni siquiera se
     * ofrece.
     */
    suspend fun enlaces(indice: Int): List<Enlace> = withContext(Dispatchers.IO) {
        cerrojo.withLock {
            if (cerrado) return@withLock emptyList()
            enlacesPorPagina.getOrPut(indice) {
                runCatching { leerEnlaces(documento, indice) }.getOrDefault(emptyList())
            }
        }
    }

    /** El índice del documento. Se lee una vez; vacío si no trae. */
    suspend fun indice(): List<EntradaIndice> = withContext(Dispatchers.IO) {
        cerrojo.withLock {
            if (cerrado) return@withLock emptyList()
            indiceLeido ?: runCatching { leerIndice(documento) }
                .getOrDefault(emptyList())
                .also { indiceLeido = it }
        }
    }

    override fun close() {
        cerrado = true
        runCatching { documento.close() }
    }

    companion object {
        /**
         * Abre el documento para leerlo, no para pintarlo.
         *
         * Devuelve `null` si no se puede: cifrado sin la contraseña, roto, o sin
         * fichero al que llegar. No es un error que deba parar nada -- el lector
         * sigue funcionando sin capa de texto, sólo con menos.
         */
        fun abrir(contexto: Context, documento: Documento, contrasena: String? = null): TextoPdf? = runCatching {
            // Las tablas de fuentes y los CMap de PDFBox viven en los `assets`.
            // Sin esto lanza al primer glifo que no sea de una fuente estándar.
            PDFBoxResourceLoader.init(contexto.applicationContext)

            val ajuste = MemoryUsageSetting.setupTempFileOnly().setTempDir(contexto.cacheDir)

            // Mismo criterio que al pintar: si hay fichero nuestro, se abre ése.
            val propio = documento.rutaFichero?.let(::File)
            val abierto = if (propio != null && propio.exists()) {
                PDDocument.load(propio, contrasena.orEmpty(), ajuste)
            } else if (documento.origen == Origen.REMOTO) {
                return@runCatching null
            } else {
                val uri = Uri.parse(documento.uri ?: return@runCatching null)
                contexto.contentResolver.openInputStream(uri).use { entrada ->
                    entrada ?: return@runCatching null
                    PDDocument.load(entrada, contrasena.orEmpty(), ajuste)
                }
            }
            TextoPdf(abierto)
        }.getOrNull()
    }
}

/**
 * Cuánto se pueden separar dos letras y seguir siendo la misma palabra.
 *
 * Es una fracción del ancho de la letra, no una medida fija: en un titular de
 * cuarenta puntos las letras están mucho más separadas que en una nota al pie y
 * un umbral en puntos partiría el titular en sílabas.
 */
private const val HUECO_ENTRE_PALABRAS = 0.28f

/** Páginas cuyas palabras se guardan a la vez. */
private const val PAGINAS_DE_TEXTO_EN_MEMORIA = 120

/*
 * Topes del índice. Un PDF es un fichero de fuera y su índice es una lista
 * enlazada que puede estar rota o dar la vuelta sobre sí misma; sin techo, un
 * índice circular dejaba el recorrido dando vueltas para siempre.
 */
private const val MAX_ENTRADAS_INDICE = 3000
private const val MAX_NIVEL_INDICE = 12

/**
 * Recorre el índice del PDF en orden y en profundidad.
 *
 * Cada entrada se mira una sola vez —por identidad del objeto, no por
 * igualdad—: es lo que corta un índice que apunta a sí mismo. El destino se
 * resuelve con `findDestinationPage`, que entiende tanto el destino directo
 * como la acción «ir a» y los destinos con nombre; lo que no sabe resolver se
 * queda sin página, no se tira.
 */
private fun leerIndice(documento: PDDocument): List<EntradaIndice> {
    val raiz = documento.documentCatalog?.documentOutline ?: return emptyList()
    val paginas = documento.pages
    val entradas = mutableListOf<EntradaIndice>()
    val vistas = java.util.Collections.newSetFromMap(java.util.IdentityHashMap<Any, Boolean>())

    fun recorrer(nodo: PDOutlineNode, nivel: Int) {
        if (nivel > MAX_NIVEL_INDICE) return
        for (hijo in nodo.children()) {
            if (entradas.size >= MAX_ENTRADAS_INDICE) return
            if (!vistas.add(hijo.cosObject)) return
            val pagina = runCatching {
                hijo.findDestinationPage(documento)?.let { paginas.indexOf(it) }?.takeIf { it >= 0 }?.plus(1)
            }.getOrNull()
            val titulo = hijo.title?.replace(Regex("\\s+"), " ")?.trim().orEmpty()
            entradas += EntradaIndice(titulo.ifEmpty { "Sin título" }, pagina, nivel)
            recorrer(hijo, nivel + 1)
        }
    }
    recorrer(raiz, 0)
    return entradas
}

/**
 * Extrae las palabras con su sitio.
 *
 * PDFBox da una llamada por línea con la lista de letras que la componen, cada
 * una con su caja. Aquí se agrupan en palabras: se corta en los espacios y allí
 * donde dos letras estén más separadas de lo que caben en una palabra, que es
 * como se separan las palabras en un PDF que no escribe espacios.
 */
private class ExtractorDePalabras : PDFTextStripper() {

    val palabras = mutableListOf<Palabra>()

    /** Tamaño de la página **ya girada**, que es como se ve y como se pinta. */
    private var anchoPagina = 1f
    private var altoPagina = 1f

    private val enCurso = mutableListOf<TextPosition>()

    override fun startPage(pagina: PDPage) {
        val caja = pagina.cropBox
        val giro = ((pagina.rotation % 360) + 360) % 360
        val decostado = giro == 90 || giro == 270
        anchoPagina = (if (decostado) caja.height else caja.width).coerceAtLeast(1f)
        altoPagina = (if (decostado) caja.width else caja.height).coerceAtLeast(1f)
        super.startPage(pagina)
    }

    override fun writeString(texto: String, posiciones: List<TextPosition>) {
        posiciones.forEach { letra ->
            if (letra.unicode.isNullOrBlank()) {
                cerrarPalabra()
                return@forEach
            }
            if (enCurso.isNotEmpty() && separadas(enCurso.last(), letra)) cerrarPalabra()
            enCurso += letra
        }
        // Cada llamada es una línea. Una palabra no cruza de una línea a la
        // siguiente: la partida por guión se queda en dos, que es como se ve.
        cerrarPalabra()
    }

    private fun separadas(anterior: TextPosition, actual: TextPosition): Boolean {
        // Cambio de renglón dentro de la misma llamada: pasa en las tablas.
        val saltoVertical = kotlin.math.abs(actual.yDirAdj - anterior.yDirAdj) > anterior.heightDir * 0.5f
        if (saltoVertical) return true

        val hueco = actual.xDirAdj - (anterior.xDirAdj + anterior.widthDirAdj)
        val referencia = maxOf(anterior.widthDirAdj, actual.widthDirAdj, 1f)
        // El hueco negativo es texto justificado o una ligadura, no una palabra
        // nueva: sólo separa el hueco que sobra.
        return hueco > referencia * HUECO_ENTRE_PALABRAS
    }

    private fun cerrarPalabra() {
        if (enCurso.isEmpty()) return

        val texto = enCurso.joinToString("") { it.unicode }
        if (texto.isBlank()) {
            enCurso.clear()
            return
        }

        val izquierda = enCurso.minOf { it.xDirAdj }
        val derecha = enCurso.maxOf { it.xDirAdj + it.widthDirAdj }
        /*
         * `getYDirAdj()` mide desde arriba y cae en la **base** de la letra. La
         * caja va del ascendente al descendente de la fuente, no de
         * `getHeightDir()`: ése es media caja de la fuente, se queda por debajo
         * de la altura de una mayúscula y dejaba las capitales y los acentos
         * asomando por encima del subrayado. Además abría entre renglón y
         * renglón un hueco más alto que el propio renglón, y el dedo que caía
         * ahí cogía la palabra más cercana, que a menudo era de otra línea.
         */
        val arriba = enCurso.minOf { it.yDirAdj - alturas(it).first }
        val abajo = enCurso.maxOf { it.yDirAdj + alturas(it).second }

        palabras += Palabra(
            texto = texto,
            x = (izquierda / anchoPagina).coerceIn(0f, 1f),
            y = (arriba / altoPagina).coerceIn(0f, 1f),
            w = ((derecha - izquierda) / anchoPagina).coerceIn(0f, 1f),
            h = ((abajo - arriba) / altoPagina).coerceIn(0f, 1f),
        )
        enCurso.clear()
    }

    /**
     * Cuánto sube la letra sobre su base y cuánto baja por debajo, en puntos de
     * la página.
     *
     * Sale del descriptor de la fuente —ascendente y descendente, en milésimas
     * del cuerpo— y, si no lo trae o trae ceros, de su caja. El cuerpo es la
     * escala vertical de la matriz de pintado, que ya lleva dentro el tamaño de
     * letra, la matriz de texto y la de la página. Lo que no tiene sentido —una
     * Type3 con su propia matriz, un descriptor roto— cae a las proporciones
     * de una fuente corriente. Nunca por debajo de lo que dice PDFBox.
     */
    private fun alturas(letra: TextPosition): Pair<Float, Float> {
        val cuerpo = kotlin.math.abs(letra.yScale).takeIf { it > 0f } ?: (letra.heightDir * 2f)
        val fuente = letra.font
        val descriptor = runCatching { fuente?.fontDescriptor }.getOrNull()
        var ascendente = descriptor?.ascent ?: 0f
        var descendente = descriptor?.descent ?: 0f
        if (ascendente <= 0f) {
            val caja = runCatching { fuente?.boundingBox }.getOrNull()
            ascendente = caja?.upperRightY ?: 0f
            if (descendente >= 0f) descendente = caja?.lowerLeftY ?: 0f
        }
        if (ascendente <= 0f || ascendente > 1300f) ascendente = ASCENDENTE_POR_OMISION
        if (descendente >= 0f || descendente < -600f) descendente = DESCENDENTE_POR_OMISION

        val sube = maxOf(cuerpo * ascendente / 1000f, letra.heightDir)
        val baja = cuerpo * -descendente / 1000f
        return sube to baja
    }
}

/*
 * Proporciones de una fuente de texto corriente, en milésimas del cuerpo, para
 * cuando la fuente no dice las suyas.
 */
private const val ASCENDENTE_POR_OMISION = 800f
private const val DESCENDENTE_POR_OMISION = -200f

/**
 * Nombre en castellano de los subtipos que se saben nombrar.
 *
 * **No es una lista blanca.** Lo que no está aquí no se descarta: se nombra
 * «Anotación» y se lee igual. La lista cerrada estaba antes y era el fallo --
 * un `Polygon`, una `Line` o un `Redact` con su comentario dentro
 * desaparecían sin decir nada, y el documento parecía no traer notas. Lo que se
 * descarta es sólo lo que de verdad no es una nota, y va en [NO_SON_NOTAS].
 */
private val TIPOS_LEGIBLES = mapOf(
    "Text" to "Nota",
    "FreeText" to "Texto",
    "Highlight" to "Subrayado",
    "Underline" to "Subrayado",
    "Squiggly" to "Subrayado",
    "StrikeOut" to "Tachado",
    "Square" to "Recuadro",
    "Circle" to "Círculo",
    "Line" to "Línea",
    "Polygon" to "Polígono",
    "PolyLine" to "Línea",
    "Ink" to "Trazo",
    "Caret" to "Inserción",
    "Stamp" to "Sello",
    "FileAttachment" to "Adjunto",
    "Sound" to "Sonido",
    "Redact" to "Tachadura",
)

/**
 * Lo que lleva texto pero no es una nota.
 *
 * El `Popup` no es una anotación sino la ventanita de otra, y repetiría su
 * texto. El `Link` y el `Widget` son un enlace y un campo de formulario.
 */
private val NO_SON_NOTAS = setOf("Popup", "Link", "Widget")

/**
 * Lee las anotaciones que el PDF trae dentro.
 *
 * Se descarta lo que no es una nota ([NO_SON_NOTAS]) y lo que no tiene nada
 * escrito: un subrayado sin comentario no es algo que leer, y llenar la lista
 * con ellos taparía las notas que sí dicen algo.
 *
 * El texto puede venir por dos sitios. `Contents` es el llano y es el normal;
 * `RC` es el mismo comentario en XHTML y lo escriben unos cuantos anotadores
 * **dejando `Contents` vacío**. Mirando sólo el primero, esos documentos salían
 * sin una sola nota aunque las tuvieran todas.
 */
private fun leerNotas(documento: PDDocument): List<NotaIncrustada> {
    val notas = mutableListOf<NotaIncrustada>()

    for (indice in 0 until documento.numberOfPages) {
        val pagina = documento.getPage(indice)
        val anotaciones: List<PDAnnotation> = runCatching { pagina.annotations }.getOrDefault(emptyList())

        anotaciones.forEach { anotacion ->
            val subtipo = anotacion.subtype.orEmpty()
            if (subtipo in NO_SON_NOTAS) return@forEach

            val marcado = anotacion as? PDAnnotationMarkup
            val texto = anotacion.contents?.trim()?.takeIf { it.isNotEmpty() }
                ?: marcado?.richContents?.let(::textoDeRico)?.takeIf { it.isNotEmpty() }
                ?: return@forEach

            notas += NotaIncrustada(
                pagina = indice + 1,
                tipo = TIPOS_LEGIBLES[subtipo] ?: "Anotación",
                autor = marcado?.titlePopup?.trim()?.takeIf { it.isNotEmpty() },
                texto = texto,
                rect = rectDe(anotacion, pagina),
            )
        }
    }

    return notas
}

/**
 * El texto de un comentario escrito en XHTML (`RC`).
 *
 * No hace falta un analizador: lo que llega es un párrafo con algo de formato y
 * lo único que interesa es lo que pone. Se quitan las etiquetas, se traducen
 * las cuatro entidades que salen y se juntan los espacios.
 */
private fun textoDeRico(rico: String): String = rico
    .replace(Regex("<[^>]*>"), " ")
    .replace("&lt;", "<")
    .replace("&gt;", ">")
    .replace("&quot;", "\"")
    .replace("&apos;", "'")
    .replace("&amp;", "&")
    .replace(Regex("\\s+"), " ")
    .trim()

/**
 * Pasa el rectángulo de una anotación al mismo 0..1 con origen arriba a la
 * izquierda que usa todo lo demás.
 *
 * Son dos cambios de sistema seguidos y hay que hacer los dos. El PDF mide
 * desde abajo y desde el origen del `CropBox`, que no siempre es el cero; y la
 * página puede llevar un giro que `PdfRenderer` aplica al pintarla, así que sin
 * aplicarlo aquí la nota de un documento apaisado saldría en el margen
 * equivocado.
 */
private fun rectDe(anotacion: PDAnnotation, pagina: PDPage): Rect? {
    val r = anotacion.rectangle ?: return null
    val caja = pagina.cropBox
    val ancho = caja.width.coerceAtLeast(1f)
    val alto = caja.height.coerceAtLeast(1f)

    // Sin girar, con el origen arriba a la izquierda.
    val u = r.lowerLeftX - caja.lowerLeftX
    val v = alto - (r.lowerLeftY - caja.lowerLeftY + r.height)
    val w = r.width
    val h = r.height

    val giro = ((pagina.rotation % 360) + 360) % 360
    val (x, y, ax, ay) = when (giro) {
        90 -> Cuatro(alto - (v + h), u, h, w)
        180 -> Cuatro(ancho - (u + w), alto - (v + h), w, h)
        270 -> Cuatro(v, ancho - (u + w), h, w)
        else -> Cuatro(u, v, w, h)
    }

    val anchoFinal = if (giro == 90 || giro == 270) alto else ancho
    val altoFinal = if (giro == 90 || giro == 270) ancho else alto

    return Rect(
        (x / anchoFinal).coerceIn(0f, 1f),
        (y / altoFinal).coerceIn(0f, 1f),
        (ax / anchoFinal).coerceIn(0f, 1f),
        (ay / altoFinal).coerceIn(0f, 1f),
    )
}

/** Cuatro números que van juntos y no merecen una clase con nombre. */
/**
 * Los enlaces de una página.
 *
 * Un enlace interno puede venir de tres maneras y las tres se aceptan: un
 * destino directo en el propio enlace, una acción «ir a» con el destino
 * dentro, o un destino con nombre que hay que buscar en el catálogo. Lo que no
 * se sabe resolver se descarta en silencio: un toque que no hace nada es mejor
 * que uno que lleva a la página equivocada.
 */
private fun leerEnlaces(documento: PDDocument, indice: Int): List<Enlace> {
    val pagina = documento.getPage(indice)
    val anotaciones: List<PDAnnotation> = runCatching { pagina.annotations }.getOrDefault(emptyList())

    return anotaciones.filterIsInstance<PDAnnotationLink>().mapNotNull { enlace ->
        runCatching {
            val rect = rectDe(enlace, pagina) ?: return@runCatching null
            if (rect.w <= 0f || rect.h <= 0f) return@runCatching null

            when (val accion = enlace.action) {
                is PDActionURI -> accion.uri?.let(::urlSegura)?.let { EnlaceExterno(rect, it) }
                is PDActionGoTo -> enlaceInterno(documento, rect, accion.destination)
                null -> enlaceInterno(documento, rect, enlace.destination)
                // Otras acciones —lanzar un programa, enviar un formulario,
                // JavaScript— no se siguen. A propósito.
                else -> null
            }
        }.getOrNull()
    }
}

private fun enlaceInterno(documento: PDDocument, rect: Rect, destino: PDDestination?): EnlaceInterno? {
    val pagina = when (destino) {
        is PDPageDestination -> destino
        is PDNamedDestination -> documento.documentCatalog.findNamedDestinationPage(destino)
        else -> null
    } ?: return null

    val indice = pagina.page?.let { documento.pages.indexOf(it) }?.takeIf { it >= 0 }
        ?: pagina.retrievePageNumber().takeIf { it >= 0 }
        ?: return null
    if (indice >= documento.numberOfPages) return null

    return EnlaceInterno(rect, indice + 1, alturaDe(documento.getPage(indice), pagina))
}

/**
 * Dónde cae el destino en su página, de 0 arriba a 1 abajo, si el destino lo
 * dice.
 *
 * El PDF mide desde abajo y en puntos, y sólo tres clases de destino llevan
 * altura. Con la página girada se renuncia a ella y se va al principio de la
 * página: hacer bien la cuenta en los cuatro giros para el caso raro no
 * compensa equivocarse en el normal.
 */
private fun alturaDe(pagina: PDPage, destino: PDPageDestination): Float? {
    val arriba = when (destino) {
        is PDPageXYZDestination -> destino.top
        is PDPageFitWidthDestination -> destino.top
        is PDPageFitRectangleDestination -> destino.top
        else -> -1
    }
    if (arriba < 0) return null
    if (((pagina.rotation % 360) + 360) % 360 != 0) return null
    val caja = pagina.cropBox
    if (caja.height <= 0f) return null
    return ((caja.upperRightY - arriba) / caja.height).coerceIn(0f, 1f)
}

private data class Cuatro(val a: Float, val b: Float, val c: Float, val d: Float)
