package site.triangulodelectores.lector.ui

import site.triangulodelectores.lector.data.local.ColorAnotacion
import site.triangulodelectores.lector.data.local.Rect

/** Un subrayado tal y como se guardó: lo que hace falta para volver a hacerlo. */
data class SubrayadoHecho(
    val id: String,
    val pagina: Int,
    val rects: List<Rect>,
    val cita: String?,
    val texto: String?,
    val color: ColorAnotacion,
)

/**
 * Deshacer y rehacer de los subrayados de esta lectura.
 *
 * Antes sólo se podía deshacer el último y mientras duraba el aviso. Ahora hay
 * dos pilas, como en cualquier editor: deshacer borra el último hecho y lo pasa
 * a la de rehacer; rehacer lo vuelve a crear; y hacer algo nuevo vacía la de
 * rehacer, porque lo deshecho ya no es el futuro de nada.
 *
 * **Rehacer crea un subrayado nuevo, con otro id**, en vez de quitarle la lápida
 * al borrado. El borrado ya puede haber viajado al servidor, y resucitar una
 * fila borrada es pedirle a la sincronización algo que no está pensado para
 * hacer. Quien llama pone el id nuevo y lo apunta con [rehecho].
 *
 * Sólo vive lo que dura el modelo: al cerrar el libro se olvida. Y tiene techo,
 * que una tarde subrayando no tiene por qué ir llenando la memoria.
 */
class HistorialSubrayados(private val techo: Int = 100) {
    private val hechos = ArrayDeque<SubrayadoHecho>()
    private val deshechos = ArrayDeque<SubrayadoHecho>()

    val puedeDeshacer: Boolean get() = hechos.isNotEmpty()
    val puedeRehacer: Boolean get() = deshechos.isNotEmpty()

    fun hecho(subrayado: SubrayadoHecho) {
        apuntar(subrayado)
        deshechos.clear()
    }

    /** El que hay que borrar, o nulo si no queda nada. */
    fun deshacer(): SubrayadoHecho? = hechos.removeLastOrNull()?.also { deshechos.addLast(it) }

    /** El que hay que volver a crear, o nulo. Créalo con otro id y llama a [rehecho]. */
    fun rehacer(): SubrayadoHecho? = deshechos.removeLastOrNull()

    fun rehecho(subrayado: SubrayadoHecho) = apuntar(subrayado)

    /**
     * Se ha borrado por otro camino —el panel de notas—: deshacer ya no tiene
     * nada que borrar ahí, y un botón que no hace nada parece roto.
     */
    fun olvidar(id: String) {
        hechos.removeAll { it.id == id }
    }

    private fun apuntar(subrayado: SubrayadoHecho) {
        hechos.addLast(subrayado)
        while (hechos.size > techo) hechos.removeFirst()
    }
}
