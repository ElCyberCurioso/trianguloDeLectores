package site.triangulodelectores.lector.ui

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import site.triangulodelectores.lector.data.local.ColorAnotacion

class HistorialSubrayadosTest {

    private fun hecho(id: String) = SubrayadoHecho(id, 1, emptyList(), "cita $id", null, ColorAnotacion.YELLOW)

    @Test
    fun `deshacer y rehacer van en orden inverso`() {
        val h = HistorialSubrayados()
        h.hecho(hecho("a"))
        h.hecho(hecho("b"))

        assertEquals("b", h.deshacer()!!.id)
        assertEquals("a", h.deshacer()!!.id)
        assertNull(h.deshacer())
        assertFalse(h.puedeDeshacer)

        val primero = h.rehacer()!!
        assertEquals("a", primero.id)
        h.rehecho(primero.copy(id = "a2"))
        assertTrue(h.puedeRehacer)
        // Lo rehecho se deshace por su id nuevo, que es el que existe.
        assertEquals("a2", h.deshacer()!!.id)
    }

    @Test
    fun `hacer algo nuevo vacia lo que se podia rehacer`() {
        val h = HistorialSubrayados()
        h.hecho(hecho("a"))
        h.deshacer()
        assertTrue(h.puedeRehacer)
        h.hecho(hecho("b"))
        assertFalse(h.puedeRehacer)
    }

    @Test
    fun `lo borrado desde el panel ya no se deshace`() {
        val h = HistorialSubrayados()
        h.hecho(hecho("a"))
        h.hecho(hecho("b"))
        h.olvidar("b")
        assertEquals("a", h.deshacer()!!.id)
    }

    @Test
    fun `tiene techo`() {
        val h = HistorialSubrayados(techo = 2)
        listOf("a", "b", "c").forEach { h.hecho(hecho(it)) }
        assertEquals("c", h.deshacer()!!.id)
        assertEquals("b", h.deshacer()!!.id)
        assertNull(h.deshacer())
    }
}
