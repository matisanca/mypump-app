import Foundation
import Testing
import MyPumpModelos
@testable import MyPumpReglas
@testable import MyPumpDatos

// Hotfix 2.3.4 sobre la 2.3.3 (Mati, 01/12). Gemelo de HotfixCargaTest.kt.
// (A) «Elegí la carga» gris: sin historial (primera vez) o en un sustituto sin historial, el + no arrancaba y el OK no se
//     prendía nunca (casos Sofía Ceppi, Javier Dulce, Jorge Valiña y Juan Pagan).
// (B) Cuatro ejercicios tras nuca dejan de ofrecerse al sustituir; quien ya eligió uno lo sigue viendo.

private let raizDelRepo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
private let catalogoReal = try! CatalogoEjercicios(json: Data(contentsOf: raizDelRepo.appendingPathComponent("apps/shared/catalogo-ejercicios.json")))

private let estructuraHotfix = """
{"semanas_total":12,"dias":[{"id":"d1","n":1,"nombre":"TORSO","bloques":[{"titulo":"B1","ejercicios":[
  {"id":"pre-d1-0","nombre":"Press banca con barra","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]},
  {"id":"mil-d1-1","nombre":"Press militar con barra","catalogo_slug":"Standing_Military_Press","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]},
  {"id":"jal-d1-2","nombre":"Jalón al pecho agarre cerrado","catalogo_slug":"Close-Grip_Front_Lat_Pulldown","tipo":"compuesto","descanso_segundos":120,"progresion":[{"semana":1,"series":3,"reps":"10","rir":"0"}]}]}]}]}
"""

private func rutinaHotfix() -> RutinaActiva {
    let fila = #"{"id":"rut-hotfix","version":1,"semana_actual":1,"tiene_siguiente":false,"estructura":\#(estructuraHotfix)}"#
    return try! JSONDecoder().decode(RutinaActiva.self, from: Data(fila.utf8))
}

@MainActor
private func modeloHotfix(_ b: Banco) -> ModeloEntreno {
    let r = b.reloj
    return ModeloEntreno(cliente: ClienteRPC(transporte: b.servidor), token: "tok-prueba", outbox: b.cola, disco: b.disco,
                         rutina: rutinaHotfix(), catalogo: catalogoReal, zona: zonaAR, reloj: { Date(timeIntervalSince1970: r.ms / 1000) })
}

/// Los cuatro, escritos acá (no la constante de la app): si alguien vacía la lista, estas pruebas fallan.
private let tras: Set<String> = ["Neck_Press", "Push_Press_-_Behind_the_Neck", "Standing_Barbell_Press_Behind_Neck",
                                 "Wide-Grip_Pulldown_Behind_The_Neck"]
private let fuera = SustitucionEjercicios.fueraDelBuscador

@Suite("Hotfix 2.3.4: carga sin historial y tras nuca fuera del buscador", .serialized)
@MainActor
struct HotfixCargaTests {
    let lugar = "pre-d1-0"

    func ok(_ m: ModeloEntreno, _ i: Int) async -> ModeloEntreno.ResultadoOK { await m.okSerie(lugar, i, venceEn: nil) { _ in true } }

    // MARK: (A)

    /// Primera vez con el ejercicio: el historial respondió vacío. Antes el + no hacía nada y el OK quedaba en «Elegí la carga».
    @Test func primeraVezElMasArrancaDesdeCeroYElOKRegistra() async throws {
        let b = Banco()
        b.servidor.cuando("get_historico_por_clave", "[]")
        let m = modeloHotfix(b)
        await m.pedirHistorial(lugar)
        #expect(m.dia.historial[lugar] != nil, "el historial respondió (vacío)")
        var s = try #require(m.cargaSimple(lugar))
        #expect(s.carga == nil && s.pideElPeso && s.puedeMoverCarga)
        #expect(!s.puedeConfirmar(0), "sin peso el OK sigue apagado")
        m.cambiarCarga(lugar) { $0.moverCarga(-1) }
        #expect(m.cargaSimple(lugar)?.carga == nil, "el − desde la nada no inventa un 0")
        m.cambiarCarga(lugar) { $0.moverCarga(1) }
        s = try #require(m.cargaSimple(lugar))
        #expect(s.carga == 2.5, "barra: el primer + da 2,5")
        #expect(s.puedeConfirmar(0))
        m.cambiarCarga(lugar) { $0.fijarCarga(45) }
        #expect(await ok(m, 0) == .registrada)
        #expect(m.dia.ejercicios[lugar]?.series[0].kg == "45")
        #expect(m.dia.ejercicios[lugar]?.series[0].confirmada == true)
    }

    /// Con el historial en camino el + no arranca: si arrancara, taparía la carga de la vez pasada cuando llega (solo se
    /// rescata una carga vacía).
    @Test func conElHistorialEnCaminoElMasNoTapaLaVezPasada() async throws {
        let b = Banco()
        let m = modeloHotfix(b)
        m.dia.historial[lugar] = nil
        let s = try #require(m.cargaSimple(lugar))
        #expect(!s.historialListo && !s.puedeMoverCarga && !s.pideElPeso)
        m.cambiarCarga(lugar) { $0.moverCarga(1) }
        #expect(m.cargaSimple(lugar)?.carga == nil)
        let filas = (1...3).map { #"{"clave":"\#(ClaveEjercicio.de("Press banca con barra"))","registrado_en":"2026-10-07T18:00:00Z","peso_kg":60,"reps_realizadas":10,"rir_real":0,"serie_numero":\#($0),"notas":null,"ejercicio_nombre":"Press banca con barra"}"# }
        b.servidor.cuando("get_historico_por_clave", "[\(filas.joined(separator: ","))]")
        await m.pedirHistorial(lugar)
        #expect(m.cargaSimple(lugar)?.carga == 60, "llega la vez pasada y queda")
    }

    /// Peso por serie («Mismo peso» destildado), sin historial: el + de cada fila también arranca.
    @Test func pesoPorSerieSinHistorialTambienArranca() async throws {
        let b = Banco()
        let m = modeloHotfix(b)
        await m.pedirHistorial(lugar)
        m.cambiarCarga(lugar) { $0.usarMismoPeso(false) }
        m.cambiarCarga(lugar) { $0.moverKg(1, pasos: 1) }
        let s = try #require(m.cargaSimple(lugar))
        #expect(s.series[1].kg == 2.5 && s.series[0].kg == nil)
        #expect(s.puedeMoverKg(0))
    }

    /// Un sustituto sin historial (mancuernas por barra): lo mismo que la primera vez.
    @Test func sustitutoSinHistorialDejaElegirLaCargaYGuardarla() async throws {
        let b = Banco()
        let filas = (1...3).map { #"{"clave":"\#(ClaveEjercicio.de("Press banca con barra"))","registrado_en":"2026-10-07T18:00:00Z","peso_kg":60,"reps_realizadas":10,"rir_real":0,"serie_numero":\#($0),"notas":null,"ejercicio_nombre":"Press banca con barra"}"# }
        b.servidor.cuando("get_historico_por_clave", "[\(filas.joined(separator: ","))]")
        let m = modeloHotfix(b)
        await m.pedirHistorial(lugar)
        #expect(m.cargaSimple(lugar)?.carga == 60)
        let sub = try #require(m.sustitutos(lugar).first { $0.equipoCrudo == "dumbbell" }, "sin variante con mancuernas")
        await m.sustituir(lugar, por: sub, fijar: false)
        await m.pedirHistorial(lugar)
        var s = try #require(m.cargaSimple(lugar))
        #expect(s.carga == nil && s.historialListo, "el sustituto no tiene historial (sus filas son de otra clave)")
        m.cambiarCarga(lugar) { $0.moverCarga(1) }
        s = try #require(m.cargaSimple(lugar))
        #expect(s.carga == 1, "mancuerna: el primer + da 1")
        #expect(await ok(m, 0) == .registrada)
        #expect(m.dia.ejercicios[lugar]?.series[0].kg == "1")
    }

    // MARK: (B)

    @Test func losCuatroTrasNucaNoSeOfrecenYElPressDeChainPressSi() throws {
        #expect(fuera == tras, "la lista de la app son exactamente los cuatro")
        // Pecho, empuje horizontal: «Press · Barra» de Neck_Press fuera, «Press · Otro» de Chain_Press adentro.
        let banca = ReferenciaEjercicio(catalogoSlug: "Barbell_Bench_Press_-_Medium_Grip")
        let antes = catalogoReal.sustitutos(banca)
        #expect(antes.contains { $0.slug == "Neck_Press" }, "sin excluir la web lo ofrece (control)")
        let pecho = catalogoReal.sustitutos(banca, excluir: fuera)
        #expect(!pecho.contains { tras.contains($0.slug ?? "") })
        #expect(pecho.contains { $0.slug == "Chain_Press" && $0.nombre == "Press" }, "\(pecho.map(\.nombre))")
        // Hombros: los dos press tras nuca fuera; «Press sobre la cabeza · Barra» sigue, ahora con el push press de siempre.
        let militar = ReferenciaEjercicio(catalogoSlug: "Standing_Military_Press")
        let hombros = catalogoReal.sustitutos(militar, excluir: fuera)
        #expect(!hombros.contains { tras.contains($0.slug ?? "") })
        if catalogoReal.sustitutos(militar).contains(where: { $0.nombre == "Press sobre la cabeza" && $0.equipo == "Barra" }) {
            #expect(hombros.contains { $0.nombre == "Press sobre la cabeza" && $0.equipo == "Barra" && $0.slug == "Push_Press" })
        }
        // Dorsales: el jalón tras nuca fuera; «Jalón al pecho agarre ancho · Polea» sigue con Wide-Grip_Lat_Pulldown.
        let cerrado = ReferenciaEjercicio(catalogoSlug: "Close-Grip_Front_Lat_Pulldown")
        let dorsales = catalogoReal.sustitutos(cerrado, excluir: fuera)
        #expect(!dorsales.contains { tras.contains($0.slug ?? "") })
        #expect(dorsales.contains { $0.slug == "Wide-Grip_Lat_Pulldown" }, "\(dorsales.map { "\($0.nombre) \($0.slug ?? "")" })")
        // Los otros del mismo músculo, tampoco (en ningún ejercicio del catálogo).
        for e in catalogoReal.entradas {
            let r = ReferenciaEjercicio(catalogoSlug: e.slugEn)
            let todos = catalogoReal.sustitutos(r, excluir: fuera) + catalogoReal.otrosDelMismoMusculo(r, excluir: fuera)
            #expect(!todos.contains { tras.contains($0.slug ?? "") }, "\(e.slugEn ?? "")")
        }
        // Nada más cambia: las listas sin ninguno de los cuatro quedan idénticas (así «Press» de Chain_Press y de
        // Seated_Triceps_Press siguen donde estaban).
        var iguales = 0
        for e in catalogoReal.entradas {
            let r = ReferenciaEjercicio(catalogoSlug: e.slugEn)
            let web = catalogoReal.sustitutos(r), web2 = catalogoReal.otrosDelMismoMusculo(r)
            guard !(web + web2).contains(where: { tras.contains($0.slug ?? "") }) else { continue }
            #expect(catalogoReal.sustitutos(r, excluir: fuera).map(\.slug) == web.map(\.slug), "\(e.slugEn ?? "")")
            #expect(catalogoReal.otrosDelMismoMusculo(r, excluir: fuera).map(\.slug) == web2.map(\.slug), "\(e.slugEn ?? "")")
            iguales += 1
        }
        #expect(iguales > 700)
        let triceps = catalogoReal.sustitutos(ReferenciaEjercicio(catalogoSlug: "Standing_Dumbbell_Triceps_Extension"), excluir: fuera)
        #expect(triceps.contains { $0.nombre == "Press" } == catalogoReal.sustitutos(ReferenciaEjercicio(catalogoSlug: "Standing_Dumbbell_Triceps_Extension")).contains { $0.nombre == "Press" })
    }

    /// El buscador de la hoja «Sustituir» (el modelo) no los ofrece, ni buscándolos.
    @Test func elBuscadorDeLaHojaNoLosOfrece() {
        let m = modeloHotfix(Banco())
        for lugar in ["pre-d1-0", "mil-d1-1", "jal-d1-2"] {
            for q in ["", "press", "nuca", "jalón", "tras"] {
                let todos = m.sustitutos(lugar, busqueda: q) + m.otrosDelMismoMusculo(lugar, busqueda: q)
                #expect(!todos.contains { tras.contains($0.slug ?? "") }, "\(lugar) «\(q)»")
            }
        }
        #expect(m.sustitutos("pre-d1-0", busqueda: "press").contains { $0.slug == "Chain_Press" }, "«Press» de Chain_Press sí aparece")
    }

    /// Quien ya eligió uno (antes del hotfix) lo sigue viendo: nombre, equipo, carga y OK, y «Volver a…».
    @Test func quienYaEligioUnoLoSigueViendo() async throws {
        let b = Banco()
        let m = modeloHotfix(b)
        let viejo = try #require(catalogoReal.sustitutos(ReferenciaEjercicio(catalogoSlug: "Standing_Military_Press"))
            .first { $0.slug == "Standing_Barbell_Press_Behind_Neck" })
        let militar = "mil-d1-1"
        await m.sustituir(militar, por: viejo, fijar: true)
        let ef = m.efectivo(try #require(m.dia.ejercicio(militar)))
        #expect(ef.sustituido && ef.slugSustituto == "Standing_Barbell_Press_Behind_Neck")
        #expect(ef.ejercicio.nombre == viejo.nombre && ef.ejercicio.equipo == viejo.equipoCrudo)
        let t = try #require(m.tarjeta(militar))
        #expect(t.puedeSustituir, "puede volver o cambiar")
        await m.pedirHistorial(militar)
        m.cambiarCarga(militar) { $0.moverCarga(1) }
        #expect(m.cargaSimple(militar)?.carga == 2.5)
        #expect(await m.okSerie(militar, 0, venceEn: nil) { _ in true } == .registrada)
        #expect(m.dia.sustituciones[militar] != nil, "el reemplazo no se borra")
        #expect(!m.sustitutos(militar).contains { $0.slug == "Standing_Barbell_Press_Behind_Neck" }, "pero ya no se ofrece")
    }
}
