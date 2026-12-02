package com.pumpteam.mypump.ui

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Hotfix 2.3.4 sobre la 2.3.3 (Mati, 01/12), gemelo de los testHotfix* de CargaSimpleUITests.swift. Con la cuenta grabada.
 * (A) «Elegí la carga» gris: sin historial (primera vez) o en un sustituto sin historial, el + no arrancaba.
 * (B) Cuatro ejercicios tras nuca dejan de ofrecerse en el buscador de «Sustituir».
 */
@RunWith(AndroidJUnit4::class)
class HotfixCargaUiTest : PruebaUi() {
    private val jalon = "jalon-al-pecho-prono-dorsal-ancho-d1-0"
    private val ok = etiqueta("ok-serie")

    private fun fila(n: Int) = p.descripcion(etiqueta("fila-serie-$n"))

    private fun lanzar(sinHistorial: Boolean, lugar: String = jalon, dia: String? = null) {
        servidor.respuestas["mypump_get_sesion_dia"] = "[]"
        servidor.respuestas["mypump_iniciar_sesion"] = "\"ses-prueba-1\""
        if (sinHistorial) {
            servidor.respuestas["mypump_get_historico_por_clave"] = "[]"
            servidor.respuestas["mypump_get_historico_ejercicio"] = "[]"
        }
        guardarCuenta()
        abrir()
        p.nodo(etiqueta("entreno-cabecera"))
        dia?.let { p.tocar(etiqueta("dia-$it")) }
        abrirPaginaDelEjercicio(lugar)
        p.nodo(etiqueta("fila-serie-1"))
    }

    /** Sin historial: «Escribí el peso», el + arranca desde 0 y lo escrito se registra. */
    @Test
    fun sinHistorialElMasArrancaYSeGuarda() {
        lanzar(sinHistorial = true)
        p.nodo(texto("Escribí el peso"))
        assertFalse("sin peso el OK sigue apagado", p.habilitado(ok))
        Telefono.captura("hotfix-and-1-sin-historial")
        assertTrue("sin historial el + tiene que andar", p.habilitado(etiqueta("carga-mas")))
        p.tocar(etiqueta("carga-menos"))
        p.quieto(400)
        assertTrue("el − desde la nada no inventa un 0", p.textoDe(etiqueta("carga-valor")).isEmpty())
        p.tocar(etiqueta("carga-mas"))
        val primero = p.esperar("el primer +") { p.textoDe(etiqueta("carga-valor")).takeIf { it.isNotEmpty() } }
        assertTrue("el primer + da el paso del equipo: $primero", primero in setOf("1", "2,5", "5"))
        p.esperar("el OK prendido") { p.habilitado(ok).takeIf { it } }
        Telefono.captura("hotfix-and-2-primer-mas")
        fijarCarga("40")
        p.esperar("el OK con 40") { p.descripcion(ok).contains("40").takeIf { it } }
        darOK()
        esperarHecha(1)
        assertTrue(fila(1), fila(1).contains("40 kilos"))
        Telefono.captura("hotfix-and-3-guardada")
        p.esperar("la serie en el servidor") { servidor.a("mypump_registrar_carga").firstOrNull() }
    }

    /** Pregunta del 01/12: tocar donde va el peso (en la 2.3.3, la raya) y escribir deja cargar la serie. */
    @Test
    fun tocarElPesoYEscribirloLoGuarda() {
        lanzar(sinHistorial = true)
        p.quieto(1_500)
        Telefono.captura("raya-and-1-antes")
        // Con el dedo y el teclado de verdad: un toque en el campo (la raya en la 2.3.3) y el número tecleado.
        p.tocarDeVerdad(etiqueta("carga-valor"))
        p.esperar("el campo enfocado") { p.enfocado(etiqueta("carga-valor")).takeIf { it } }
        Telefono.shell("input text 40")
        p.esperar("el campo dice 40") { p.textoDe(etiqueta("carga-valor")).takeIf { it == "40" } }
        Telefono.captura("raya-and-2-escrito")
        p.atras()   // baja el teclado: con el teclado arriba el panel del OK se esconde
        p.esperar("el OK prendido") { p.habilitado(ok).takeIf { it } }
        darOK()
        esperarHecha(1)
        assertTrue(fila(1), fila(1).contains("40 kilos"))
        Telefono.captura("raya-and-3-guardada")
    }

    /** Un sustituto sin historial: lo mismo que la primera vez. */
    @Test
    fun sustitutoSinHistorialDejaElegirLaCarga() {
        lanzar(sinHistorial = false)
        p.esperar("la carga de la vez pasada") { p.textoDe(etiqueta("carga-valor")).takeIf { it.isNotEmpty() } }
        p.tocar(etiqueta("sustituir"))
        p.nodo(etiqueta("hoja-sustituir"))
        p.tocar(etiqueta("variante"))
        p.esperar("la elegida") { p.seleccionado(etiqueta("variante")) }
        Telefono.captura("hotfix-and-4-sustituto-elegido")
        p.tocar(etiqueta("confirmar-sustitucion"))
        p.esperarQueNoEste(etiqueta("hoja-sustituir"))
        p.nodo(texto("Escribí el peso"))
        Telefono.captura("hotfix-and-5-sustituto-sin-historial")
        assertTrue("el + del sustituto sin historial tiene que andar", p.habilitado(etiqueta("carga-mas")))
        p.tocar(etiqueta("carga-mas"))
        p.esperar("el OK prendido") { p.habilitado(ok).takeIf { it } }
        fijarCarga("30")
        p.esperar("el OK con 30") { p.descripcion(ok).contains("30").takeIf { it } }
        darOK()
        esperarHecha(1)
        assertTrue(fila(1), fila(1).contains("30 kilos"))
        Telefono.captura("hotfix-and-6-sustituto-guardado")
    }

    /**
     * El buscador de «Sustituir» en el press plano en máquina (pecho): «Press · Barra» (Neck_Press, el único con ese nombre en
     * el pecho) ya no está y «Press · Otro» (Chain_Press) sí.
     */
    @Test
    fun buscadorSinTrasNuca() {
        lanzar(sinHistorial = true, lugar = "press-plano-en-maquina-pectoral-medio-d2-1", dia = "d2")
        p.tocar(etiqueta("sustituir"))
        p.nodo(etiqueta("hoja-sustituir"))
        p.escribir(etiqueta("buscar-variante"), "press")
        p.quieto(1_000)
        val textos = p.textosBajo(etiqueta("hoja-sustituir"))
        Telefono.captura("hotfix-and-7-buscador-press")
        val pares = textos.zipWithNext()
        println("HOTFIX buscador: $textos")
        assertFalse("Neck_Press sigue: $textos", pares.contains("Press" to "Barra"))
        assertTrue("Falta «Press» de Chain_Press: $textos", pares.contains("Press" to "Otro"))
    }

    /**
     * El jalón al pecho prono (Wide-Grip_Lat_Pulldown): antes ofrecía el jalón tras nuca con su mismo nombre, «Jalón al pecho
     * agarre ancho · Polea». Ya no.
     */
    @Test
    fun buscadorDelJalonSinElTrasNuca() {
        lanzar(sinHistorial = true)
        p.tocar(etiqueta("sustituir"))
        p.nodo(etiqueta("hoja-sustituir"))
        p.escribir(etiqueta("buscar-variante"), "ancho")
        p.quieto(1_000)
        val textos = p.textosBajo(etiqueta("hoja-sustituir"))
        Telefono.captura("hotfix-and-8-buscador-jalon")
        println("HOTFIX jalón: $textos")
        assertFalse("el jalón tras nuca sigue: $textos", textos.zipWithNext().contains("Jalón al pecho agarre ancho" to "Polea"))
    }
}
