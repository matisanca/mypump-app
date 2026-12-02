package com.pumpteam.mypump.datos

import com.pumpteam.mypump.modelos.RutinaActiva
import com.pumpteam.mypump.modelos.ValorJson
import com.pumpteam.mypump.reglas.CatalogoEjercicios
import com.pumpteam.mypump.reglas.ClaveEjercicio
import com.pumpteam.mypump.reglas.ReferenciaEjercicio
import com.pumpteam.mypump.reglas.SustitucionEjercicios
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

// Hotfix 2.3.4 sobre la 2.3.3 (Mati, 01/12). Gemelo de HotfixCargaTests.swift.
// (A) «Elegí la carga» gris: sin historial (primera vez) o en un sustituto sin historial, el + no arrancaba y el OK no se
//     prendía nunca (casos Sofía Ceppi, Javier Dulce, Jorge Valiña y Juan Pagan).
// (B) Cuatro ejercicios tras nuca dejan de ofrecerse al sustituir; quien ya eligió uno lo sigue viendo.

private val catalogoHotfix: CatalogoEjercicios by lazy { CatalogoEjercicios.desde(Compartido.texto("catalogo-ejercicios.json")) }

private const val ESTRUCTURA_HOTFIX = """
{"semanas_total":12,"dias":[{"id":"d1","n":1,"nombre":"TORSO","bloques":[{"titulo":"B1","ejercicios":[
  {"id":"pre-d1-0","nombre":"Press banca con barra","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]},
  {"id":"mil-d1-1","nombre":"Press militar con barra","catalogo_slug":"Standing_Military_Press","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]},
  {"id":"jal-d1-2","nombre":"Jalón al pecho agarre cerrado","catalogo_slug":"Close-Grip_Front_Lat_Pulldown","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]}]}]}]}
"""

private fun rutinaHotfix(): RutinaActiva = RutinaActiva.desde(
    ValorJson.parsear("""{"id":"rut-hotfix","version":1,"semana_actual":1,"tiene_siguiente":false,"estructura":$ESTRUCTURA_HOTFIX}""").aJson(),
)

private fun Banco.modeloHotfix(alcance: CoroutineScope): ModeloEntreno {
    val r = reloj
    return ModeloEntreno(
        cliente = ClienteRpc(transporte = servidor), token = "tok-prueba", outbox = cola, disco = disco, rutinaInicial = rutinaHotfix(),
        catalogoInicial = catalogoHotfix, zona = zonaAR, reloj = { Instant.ofEpochMilli(r.ms.toLong()) }, alcance = alcance,
    )
}

/** Los cuatro, escritos acá (no la constante de la app): si alguien vacía la lista, estas pruebas fallan. */
private val TRAS = setOf("Neck_Press", "Push_Press_-_Behind_the_Neck", "Standing_Barbell_Press_Behind_Neck", "Wide-Grip_Pulldown_Behind_The_Neck")
private val FUERA = SustitucionEjercicios.fueraDelBuscador

private fun filasBanca(kg: Int) = (1..3).joinToString(",", "[", "]") {
    """{"clave":"${ClaveEjercicio.de("Press banca con barra")}","registrado_en":"2026-10-07T18:00:00Z","peso_kg":$kg,"reps_realizadas":10,"rir_real":0,"serie_numero":$it,"notas":null,"ejercicio_nombre":"Press banca con barra"}"""
}

class HotfixCargaTest {
    private val lugar = "pre-d1-0"

    private suspend fun ok(m: ModeloEntreno, l: String = lugar, i: Int = 0) = m.okSerie(l, i, venceEn = null) { true }

    // ── (A) ──

    /** Primera vez con el ejercicio: el historial respondió vacío. Antes el + no hacía nada y el OK quedaba en «Elegí la carga». */
    @Test
    fun primeraVezElMasArrancaDesdeCeroYElOKRegistra() = enUnHilo { a ->
        val b = Banco(a)
        b.servidor.cuando("get_historico_por_clave", "[]")
        val m = b.modeloHotfix(a)
        m.pedirHistorial(lugar)
        assertNotNull(m.dia.value.historial[lugar], "el historial respondió (vacío)")
        var s = m.cargaSimple(lugar)!!
        assertTrue(s.carga == null && s.pideElPeso && s.puedeMoverCarga)
        assertFalse(s.puedeConfirmar(0), "sin peso el OK sigue apagado")
        m.cambiarCarga(lugar) { it.moverCarga(-1) }
        assertNull(m.cargaSimple(lugar)!!.carga, "el − desde la nada no inventa un 0")
        m.cambiarCarga(lugar) { it.moverCarga(1) }
        s = m.cargaSimple(lugar)!!
        assertEquals(2.5, s.carga, "barra: el primer + da 2,5")
        assertTrue(s.puedeConfirmar(0))
        m.cambiarCarga(lugar) { it.fijarCarga(45.0) }
        assertEquals(ModeloEntreno.ResultadoOK.REGISTRADA, ok(m))
        val serie = m.dia.value.ejercicios.getValue(lugar).series[0]
        assertTrue(serie.confirmada && serie.kg == "45", "${serie.kg}")
    }

    /** Con el historial en camino el + no arranca: si arrancara, taparía la carga de la vez pasada cuando llega. */
    @Test
    fun conElHistorialEnCaminoElMasNoTapaLaVezPasada() = enUnHilo { a ->
        val b = Banco(a)
        val m = b.modeloHotfix(a)
        m.dia.value.historial = m.dia.value.historial - lugar
        val s = m.cargaSimple(lugar)!!
        assertTrue(!s.historialListo && !s.puedeMoverCarga && !s.pideElPeso)
        m.cambiarCarga(lugar) { it.moverCarga(1) }
        assertNull(m.cargaSimple(lugar)!!.carga)
        b.servidor.cuando("get_historico_por_clave", filasBanca(60))
        m.pedirHistorial(lugar)
        assertEquals(60.0, m.cargaSimple(lugar)!!.carga, "llega la vez pasada y queda")
    }

    /** Peso por serie («Mismo peso» destildado), sin historial: el + de cada fila también arranca. */
    @Test
    fun pesoPorSerieSinHistorialTambienArranca() = enUnHilo { a ->
        val m = Banco(a).modeloHotfix(a)
        m.pedirHistorial(lugar)
        m.cambiarCarga(lugar) { it.usarMismoPeso(false) }
        m.cambiarCarga(lugar) { it.moverKg(1, 1) }
        val s = m.cargaSimple(lugar)!!
        assertEquals(2.5, s.series[1].kg)
        assertNull(s.series[0].kg)
        assertTrue(s.puedeMoverKg(0))
    }

    /** Un sustituto sin historial (mancuernas por barra): lo mismo que la primera vez. */
    @Test
    fun sustitutoSinHistorialDejaElegirLaCargaYGuardarla() = enUnHilo { a ->
        val b = Banco(a)
        b.servidor.cuando("get_historico_por_clave", filasBanca(60))
        val m = b.modeloHotfix(a)
        m.pedirHistorial(lugar)
        assertEquals(60.0, m.cargaSimple(lugar)!!.carga)
        val sub = m.sustitutos(lugar).first { it.equipoCrudo == "dumbbell" }
        m.sustituir(lugar, sub, fijar = false)
        m.pedirHistorial(lugar)
        var s = m.cargaSimple(lugar)!!
        assertTrue(s.carga == null && s.historialListo, "el sustituto no tiene historial (sus filas son de otra clave)")
        m.cambiarCarga(lugar) { it.moverCarga(1) }
        s = m.cargaSimple(lugar)!!
        assertEquals(1.0, s.carga, "mancuerna: el primer + da 1")
        assertEquals(ModeloEntreno.ResultadoOK.REGISTRADA, ok(m))
        assertEquals("1", m.dia.value.ejercicios.getValue(lugar).series[0].kg)
    }

    // ── (B) ──

    @Test
    fun losCuatroTrasNucaNoSeOfrecenYElPressDeChainPressSi() {
        val cat = catalogoHotfix
        assertEquals(TRAS, FUERA, "la lista de la app son exactamente los cuatro")
        val banca = ReferenciaEjercicio(catalogoSlug = "Barbell_Bench_Press_-_Medium_Grip")
        assertTrue(cat.sustitutos(banca).any { it.slug == "Neck_Press" }, "sin excluir la web lo ofrece (control)")
        val pecho = cat.sustitutos(banca, FUERA)
        assertTrue(pecho.none { it.slug in TRAS })
        assertTrue(pecho.any { it.slug == "Chain_Press" && it.nombre == "Press" }, "${pecho.map { it.nombre }}")
        val hombros = cat.sustitutos(ReferenciaEjercicio(catalogoSlug = "Standing_Military_Press"), FUERA)
        assertTrue(hombros.none { it.slug in TRAS })
        if (cat.sustitutos(ReferenciaEjercicio(catalogoSlug = "Standing_Military_Press")).any { it.nombre == "Press sobre la cabeza" && it.equipo == "Barra" }) {
            assertTrue(hombros.any { it.nombre == "Press sobre la cabeza" && it.equipo == "Barra" && it.slug == "Push_Press" })
        }
        val dorsales = cat.sustitutos(ReferenciaEjercicio(catalogoSlug = "Close-Grip_Front_Lat_Pulldown"), FUERA)
        assertTrue(dorsales.none { it.slug in TRAS })
        assertTrue(dorsales.any { it.slug == "Wide-Grip_Lat_Pulldown" }, "${dorsales.map { "${it.nombre} ${it.slug}" }}")
        var iguales = 0
        for (e in cat.entradas) {
            val r = ReferenciaEjercicio(catalogoSlug = e.slugEn)
            val web = cat.sustitutos(r)
            val web2 = cat.otrosDelMismoMusculo(r)
            val todos = cat.sustitutos(r, FUERA) + cat.otrosDelMismoMusculo(r, FUERA)
            assertTrue(todos.none { it.slug in TRAS }, "${e.slugEn}")
            // Nada más cambia: las listas sin ninguno de los cuatro quedan idénticas («Press» de Chain_Press y de
            // Seated_Triceps_Press siguen donde estaban).
            if ((web + web2).none { it.slug in TRAS }) {
                assertEquals(web.map { it.slug }, cat.sustitutos(r, FUERA).map { it.slug }, "${e.slugEn}")
                assertEquals(web2.map { it.slug }, cat.otrosDelMismoMusculo(r, FUERA).map { it.slug }, "${e.slugEn}")
                iguales++
            }
        }
        assertTrue(iguales > 700, "$iguales")
    }

    /** El buscador de la hoja «Sustituir» (el modelo) no los ofrece, ni buscándolos. */
    @Test
    fun elBuscadorDeLaHojaNoLosOfrece() = enUnHilo { a ->
        val m = Banco(a).modeloHotfix(a)
        for (l in listOf("pre-d1-0", "mil-d1-1", "jal-d1-2")) {
            for (q in listOf("", "press", "nuca", "jalón", "tras")) {
                val todos = m.sustitutos(l, q) + m.otrosDelMismoMusculo(l, q)
                assertTrue(todos.none { it.slug in TRAS }, "$l «$q»")
            }
        }
        assertTrue(m.sustitutos("pre-d1-0", "press").any { it.slug == "Chain_Press" }, "«Press» de Chain_Press sí aparece")
    }

    /** Quien ya eligió uno (antes del hotfix) lo sigue viendo: nombre, equipo, carga y OK, y «Volver a…». */
    @Test
    fun quienYaEligioUnoLoSigueViendo() = enUnHilo { a ->
        val m = Banco(a).modeloHotfix(a)
        val viejo = catalogoHotfix.sustitutos(ReferenciaEjercicio(catalogoSlug = "Standing_Military_Press"))
            .first { it.slug == "Standing_Barbell_Press_Behind_Neck" }
        val militar = "mil-d1-1"
        m.sustituir(militar, viejo, fijar = true)
        val ef = m.efectivo(m.dia.value.ejercicio(militar)!!)
        assertTrue(ef.sustituido && ef.slugSustituto == "Standing_Barbell_Press_Behind_Neck")
        assertEquals(viejo.nombre, ef.ejercicio.nombre)
        assertEquals(viejo.equipoCrudo, ef.ejercicio.equipo)
        assertTrue(m.tarjeta(militar)!!.puedeSustituir, "puede volver o cambiar")
        m.pedirHistorial(militar)
        m.cambiarCarga(militar) { it.moverCarga(1) }
        assertEquals(2.5, m.cargaSimple(militar)!!.carga)
        assertEquals(ModeloEntreno.ResultadoOK.REGISTRADA, ok(m, militar))
        assertNotNull(m.dia.value.sustituciones[militar], "el reemplazo no se borra")
        assertTrue(m.sustitutos(militar).none { it.slug == "Standing_Barbell_Press_Behind_Neck" }, "pero ya no se ofrece")
    }
}
