package site.triangulodelectores.lector.pdf

import site.triangulodelectores.lector.data.local.Rect
import kotlin.math.abs

/**
 * Un trozo de texto seleccionado: dónde pintarlo, qué pone y de qué palabra a
 * qué palabra va.
 *
 * Un rectángulo **por renglón**, no uno por palabra. Es lo que hace que un
 * subrayado de tres líneas se vea como un subrayado y no como una fila de
 * pegatinas con huecos entre las palabras, y además es lo que guarda el lector
 * web para lo mismo: los dos lados escriben la misma forma.
 *
 * [desde] y [hasta] son índices en la lista de palabras de la página, ya
 * ordenados. Son lo que permite mover un extremo sin rehacer el otro.
 */
data class SeleccionTexto(val rects: List<Rect>, val cita: String, val desde: Int, val hasta: Int)

/**
 * Lo marcado y todavía sin guardar.
 *
 * Subrayar ya no guarda al soltar el dedo: lo seleccionado se queda a la vista,
 * con sus tiradores, hasta que se acepta —con nota o sin ella— o se descarta.
 * Un toque en falso dejaba antes una marca hecha; ahora deja una propuesta.
 *
 * [desde] y [hasta] valen -1 en un recuadro de una página sin texto, que no
 * tiene palabras que mover y se rehace arrastrando otra vez.
 */
data class SeleccionPendiente(
    /** Desde uno, como todo lo que se guarda. */
    val pagina: Int,
    val rects: List<Rect>,
    /** Nula en un recuadro: ahí no hay texto que citar. */
    val cita: String?,
    val desde: Int = -1,
    val hasta: Int = -1,
) {
    val esTexto: Boolean get() = cita != null && desde >= 0 && hasta >= 0
}

fun SeleccionTexto.pendiente(pagina: Int) = SeleccionPendiente(pagina, rects, cita, desde, hasta)

/**
 * Cuánto se tienen que solapar dos palabras en vertical para ser del mismo
 * renglón. La mitad de la altura: con menos, un subíndice o una fórmula abren
 * un renglón por su cuenta; con más, dos líneas apretadas se funden en una.
 */
private const val MISMO_RENGLON = 0.5f

/**
 * Fuera de todo renglón, cuánto más pesa la distancia vertical que la
 * horizontal. El dedo que cae en el hueco entre dos líneas quiere una de esas
 * dos, no una palabra de la columna de al lado que esté algo más cerca en
 * diagonal.
 */
private const val PESO_VERTICAL = 4f

/**
 * De dos puntos a un trozo de texto.
 *
 * El recorrido no es geométrico sino **de lectura**: se busca la palabra que
 * hay bajo cada punto y se coge todo lo que va de una a otra en el orden en que
 * se lee, igual que al arrastrar sobre un texto en cualquier otro sitio. Coger
 * lo que cae dentro del rectángulo que forman los dos puntos daría otra cosa —
 * en dos columnas se llevaría media columna de al lado— y no sería seleccionar
 * texto, sería volver a marcar una zona.
 *
 * Devuelve `null` si en esa página no hay texto, que es el caso de un escaneado
 * sin OCR. Ahí no hay nada que seleccionar y quien llama vuelve al recuadro.
 */
fun seleccionarTexto(
    palabras: List<Palabra>,
    desdeX: Float,
    desdeY: Float,
    hastaX: Float,
    hastaY: Float,
): SeleccionTexto? {
    val inicio = palabraEn(palabras, desdeX, desdeY) ?: return null
    val fin = palabraEn(palabras, hastaX, hastaY) ?: return null
    return seleccionEntrePalabras(palabras, inicio, fin)
}

/**
 * Todo lo que va de una palabra a otra, en orden de lectura y en cualquier
 * sentido. Es lo que usan los tiradores: el extremo que no se mueve es un
 * índice fijo y el que se arrastra, la palabra que haya bajo el dedo.
 */
fun seleccionEntrePalabras(palabras: List<Palabra>, una: Int, otra: Int): SeleccionTexto? {
    if (palabras.isEmpty()) return null
    val primera = minOf(una, otra).coerceIn(0, palabras.lastIndex)
    val ultima = maxOf(una, otra).coerceIn(0, palabras.lastIndex)
    val renglones = agruparPorRenglon(palabras.subList(primera, ultima + 1))

    val rects = renglones.map { renglon ->
        val x = renglon.minOf { it.x }
        val y = renglon.minOf { it.y }
        Rect(
            x = x,
            y = y,
            w = (renglon.maxOf { it.derecha } - x).coerceAtLeast(0f),
            h = (renglon.maxOf { it.abajo } - y).coerceAtLeast(0f),
        )
    }

    return SeleccionTexto(
        rects = sinSolapes(rects),
        // Las palabras van separadas por un espacio y los renglones también: un
        // salto de línea dentro de una cita la parte al pegarla en cualquier
        // otro sitio, y lo que se cita es una frase, no una maqueta.
        cita = renglones.joinToString(" ") { renglon -> renglon.joinToString(" ") { it.texto } },
        desde = primera,
        hasta = ultima,
    )
}

/**
 * Qué palabra hay en un punto, o la más cercana.
 *
 * Primero se mira el renglón. Las cajas van de ascendente a descendente, así
 * que en un texto apretado dos renglones pueden tocarse: entonces gana aquél
 * cuyo centro está más cerca del dedo. Dentro del renglón manda la horizontal,
 * y el dedo que se pasa del final de la línea coge la última palabra en vez de
 * no coger ninguna.
 *
 * Fuera de todo renglón —el margen, el hueco entre párrafos, más abajo de la
 * última línea— se coge la más cercana a su caja, pesando más la vertical.
 * Arrastrar hasta el borde de la página tiene que seleccionar hasta el final,
 * no perder la selección. Por el centro no: una palabra larga tiene el centro
 * lejos de sus bordes, y salía ganando una corta del renglón de al lado.
 */
fun palabraEn(palabras: List<Palabra>, x: Float, y: Float): Int? {
    if (palabras.isEmpty()) return null

    val enElRenglon = palabras.indices.filter { y >= palabras[it].y && y <= palabras[it].abajo }
    if (enElRenglon.isNotEmpty()) {
        val guia = palabras[enElRenglon.minBy { abs(palabras[it].centroY - y) }]
        val delRenglon = enElRenglon.filter { mismoRenglon(guia, palabras[it]) }.ifEmpty { enElRenglon }
        return delRenglon.firstOrNull { palabras[it].contiene(x, y) }
            ?: delRenglon.minBy { distanciaHorizontal(palabras[it], x) }
    }

    return palabras.indices.minBy { i ->
        val p = palabras[i]
        val dx = distanciaHorizontal(p, x)
        val dy = when {
            y < p.y -> p.y - y
            y > p.abajo -> y - p.abajo
            else -> 0f
        } * PESO_VERTICAL
        dx * dx + dy * dy
    }
}

/**
 * La palabra que hay **justo** debajo de un toque, con un pequeño margen para
 * la yema, o ninguna.
 *
 * Para los toques y no para los arrastres: tocar en el margen o entre dos
 * párrafos no es querer la palabra más cercana, es querer quitar lo
 * seleccionado.
 */
fun palabraBajo(palabras: List<Palabra>, x: Float, y: Float, margen: Float): Int? {
    val tocadas = palabras.indices.filter { i ->
        val p = palabras[i]
        x >= p.x - margen && x <= p.derecha + margen && y >= p.y - margen && y <= p.abajo + margen
    }
    if (tocadas.isEmpty()) return null
    return tocadas.firstOrNull { palabras[it].contiene(x, y) }
        ?: tocadas.minBy { palabras[it].distanciaA(x, y) }
}

/**
 * Los renglones de una misma selección, sin pisarse.
 *
 * Con las cajas de ascendente a descendente, en un texto de interlineado justo
 * el renglón de abajo empieza un poco antes de que acabe el de arriba. Pintados
 * los dos, la franja común se tiñe dos veces y sale una raya más oscura en
 * medio de la selección. Se reparte la franja a medias.
 */
internal fun sinSolapes(rects: List<Rect>): List<Rect> {
    if (rects.size < 2) return rects
    val salida = rects.toMutableList()
    for (i in 0 until salida.lastIndex) {
        val arriba = salida[i]
        val abajo = salida[i + 1]
        val finArriba = arriba.y + arriba.h
        // Sólo si el siguiente es de verdad el renglón de debajo: en dos
        // columnas, después del último de una viene el primero de la otra,
        // que está más arriba y no pisa nada.
        if (abajo.y > arriba.y && abajo.y < finArriba) {
            val medio = (abajo.y + finArriba) / 2f
            salida[i] = arriba.copy(h = medio - arriba.y)
            salida[i + 1] = abajo.copy(y = medio, h = (abajo.y + abajo.h - medio).coerceAtLeast(0f))
        }
    }
    return salida
}

private val Palabra.centroY: Float get() = y + h / 2f

private fun distanciaHorizontal(palabra: Palabra, x: Float): Float = when {
    x < palabra.x -> palabra.x - x
    x > palabra.derecha -> x - palabra.derecha
    else -> 0f
}

/** Parte la lista en renglones, aprovechando que ya viene en orden de lectura. */
private fun agruparPorRenglon(palabras: List<Palabra>): List<List<Palabra>> {
    val renglones = mutableListOf<MutableList<Palabra>>()

    palabras.forEach { palabra ->
        val actual = renglones.lastOrNull()
        if (actual != null && mismoRenglon(actual.last(), palabra)) {
            actual += palabra
        } else {
            renglones += mutableListOf(palabra)
        }
    }

    return renglones
}

private fun mismoRenglon(anterior: Palabra, actual: Palabra): Boolean {
    val solape = minOf(anterior.abajo, actual.abajo) - maxOf(anterior.y, actual.y)
    val referencia = minOf(anterior.h, actual.h)
    if (referencia <= 0f) return false
    return solape >= referencia * MISMO_RENGLON
}
