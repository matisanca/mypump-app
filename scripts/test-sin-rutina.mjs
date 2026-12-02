#!/usr/bin/env node
/* =============================================================
   test-sin-rutina.mjs — demo o cuenta sin rutina (B1, revisión del 01/12)

   POR QUÉ EXISTE
   Un alumno que compró solo suplementación o TRT se publica con la rutina
   sin días (`dias: []`) y sin dieta. La web lo mandaba a «Modo demo»: rutina
   y dieta de ejemplo, sin «Tu inicio con Mati», sin la pestaña
   Suplementación y con el chat en demo. Las apps no: la demo es solo la que
   se pide (?demo=1) y una cuenta sin rutina ve «Todavía no hay rutina» con sus
   tarjetas arriba (EntrenoView .sinRutina).

   Se corre el código de cliente.html cortado por texto (como
   test-normalizar-plan.mjs): la decisión `modoDelPlan`, el armado de DATA y
   de la dieta de init() y el vacío de renderTrain, con dobles mínimos.

   USO:  node scripts/test-sin-rutina.mjs
   ============================================================= */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const HTML = fs.readFileSync(path.join(RAIZ, 'public/cliente.html'), 'utf8');

function funcion(nombre) {
  const i = HTML.indexOf(`function ${nombre}(`);
  if (i < 0) throw new Error(`no encontré function ${nombre}( en cliente.html`);
  let prof = 0;
  for (let k = HTML.indexOf('{', i); k < HTML.length; k++) {
    if (HTML[k] === '{') prof++;
    else if (HTML[k] === '}' && --prof === 0) return HTML.slice(i, k + 1);
  }
  throw new Error(`no pude cerrar ${nombre}`);
}
function tramo(texto, desde, hasta) {
  const i = texto.indexOf(desde), j = texto.indexOf(hasta, i);
  if (i < 0 || j < 0) throw new Error(`no encontré el tramo «${desde}» … «${hasta}»`);
  return texto.slice(i, j);
}

let ok = 0, mal = 0;
function caso(n, f) {
  try { f(); ok++; console.log('  ✓', n); } catch (e) { mal++; console.error('  ✗', n, '\n', e.stack || e); }
}

const INIT = funcion('init');
// El armado de DATA y de la dieta, tal cual está en init().
const ARMADO = tramo(INIT, 'const _nr = normalizarRutina(', '// Restaurar tipo-día seleccionado');

const SAMPLE_RUTINA = { nombre_plan: 'Ejemplo', dias: [{ id: 'd1', nombre: 'Push', bloques: [{ ejercicios: [{ id: 'e1' }] }] }] };
const SAMPLE_DIET = { comidas: [{ id: 'c1' }], ejemplo: true };
const RUTINA_BUENA = { id: 'r1', semana_actual: 2, estructura: { nombre_plan: 'Plan', semanas_total: 12, dias: [
  { id: 'd1', nombre: 'Push', bloques: [{ nombre: 'A', ejercicios: [{ id: 'e1', nombre: 'Press', descanso_segundos: 90, series: 3 }] }] },
] } };
const DIETA_BUENA = { id: 'dt1', estructura: { comidas: [{ id: 'c1' }] } };

/** Corre el armado de init() con un escenario. Devuelve lo que quedó: DATA, DIET, ids y problemas. */
function armar({ demo = false, rutina, dieta, info = { nombre: 'Alumno Prueba', perfil: 'trt' }, dietaSinRed = false }) {
  const ctx = {
    console, DEMO: demo, info, rutina, dieta, _dietaSinRed: dietaSinRed,
    SAMPLE_RUTINA, SAMPLE_DIET,
    getSuggestedDay: (dias) => dias[0],
    persistLastDay: () => { ctx.persistio = true; },
    normalizarDieta: (est) => (est && Array.isArray(est.comidas) && est.comidas.length
      ? { usable: true, est, problemas: [] } : { usable: false, est: est || {}, problemas: ['sin comidas'] }),
  };
  vm.createContext(ctx);
  const codigo = [
    'const DESCANSO_POR_DEFECTO = 90;', funcion('normalizarRutina'), funcion('modoDelPlan'), funcion('normObjetivo'),
    'var DATA = null, DIET = null, RUTINA_ID = null, DIETA_ID = null, _PLAN_PROBLEMAS = [];',
    '(function () {', ARMADO, '})();',
    'this.salida = { DATA, DIET, RUTINA_ID, DIETA_ID, _PLAN_PROBLEMAS };',
  ].join('\n');
  vm.runInContext(codigo, ctx);
  return { ...ctx.salida, persistio: !!ctx.persistio };
}

console.log('modoDelPlan');
{
  const ctx = vm.createContext({});
  vm.runInContext(funcion('modoDelPlan'), ctx);
  caso('?demo=1 es demo, con o sin rutina', () => {
    assert.equal(ctx.modoDelPlan(true, false), 'demo');
    assert.equal(ctx.modoDelPlan(true, true), 'demo');
  });
  caso('cuenta real con rutina usable: rutina', () => assert.equal(ctx.modoDelPlan(false, true), 'rutina'));
  caso('cuenta real sin rutina usable: sin-rutina (nunca demo)', () => assert.equal(ctx.modoDelPlan(false, false), 'sin-rutina'));
}

console.log('init(): el armado de DATA');
caso('dias: [] y sin dieta (solo suplementación): nada de demo ni de ejemplo', () => {
  const r = armar({ rutina: { id: 'r9', estructura: { dias: [] } }, dieta: null });
  assert.equal(r.DATA._isDemo, false);
  assert.equal(r.DATA._sinRutina, true);
  assert.equal(r.DATA._dias.length, 0);
  assert.equal(r.DATA.dia.bloques.length, 0);
  assert.notEqual(r.DATA.rutina.nombre_plan, SAMPLE_RUTINA.nombre_plan, 'rutina de ejemplo');
  assert.equal(r.RUTINA_ID, null, 'sin RUTINA_ID no sale ninguna escritura de entreno');
  assert.equal(r.persistio, false);
  assert.equal(r.DATA._dietaOculta, 'sin-dieta', 'la dieta de ejemplo no se muestra');
  assert.equal(r.DATA._dietaEjemplo, true, 'y no se escribe contra ella');
  assert.equal(r.DATA.cliente.nombre, 'Alumno Prueba');
  // «El plan no tiene días cargados» no es un plan roto: no va el aviso de Revisión.
  // Ni «no tenés dieta»: como avisoPlanIncompleto de las apps, Revisión no muestra ningún aviso de plan roto.
  assert.equal(r._PLAN_PROBLEMAS.length, 0, r._PLAN_PROBLEMAS.join(' | '));
});
caso('ninguna rutina publicada (null) y sin dieta: igual, sin-rutina', () => {
  const r = armar({ rutina: null, dieta: null });
  assert.equal(r.DATA._isDemo, false);
  assert.equal(r.DATA._sinRutina, true);
  assert.equal(r.DATA._dietaOculta, 'sin-dieta');
  assert.equal(r._PLAN_PROBLEMAS.length, 0, r._PLAN_PROBLEMAS.join(" | "));
});
caso('dias: [] con dieta publicada: su dieta, Entreno vacío', () => {
  const r = armar({ rutina: { id: 'r9', estructura: { dias: [] } }, dieta: DIETA_BUENA });
  assert.equal(r.DATA._sinRutina, true);
  assert.equal(r.DATA._isDemo, false);
  assert.equal(r.DIET, DIETA_BUENA.estructura);
  assert.equal(r.DIETA_ID, 'dt1');
  assert.equal(r.DATA._dietaOculta, undefined);
  assert.equal(r.DATA._dietaEjemplo, undefined);
  assert.equal(r._PLAN_PROBLEMAS.length, 0);
});
caso('rutina con días y sin dieta: su rutina, la dieta oculta y Revisión sin aviso (como las apps)', () => {
  const r = armar({ rutina: RUTINA_BUENA, dieta: null });
  assert.equal(r.DATA._sinRutina, undefined);
  assert.equal(r.DATA._isDemo, false);
  assert.equal(r.RUTINA_ID, 'r1');
  assert.equal(r.DATA.dia.id, 'd1', 'Entreno con su rutina');
  assert.equal(r.DATA._dietaOculta, 'sin-dieta');
  assert.equal(r.DATA._dietaEjemplo, true, 'y no se escribe contra la dieta de ejemplo');
  // avisoPlanIncompleto (ModeloApp.swift / ModeloApp.kt) nunca suma el «no tenés dieta»: la pestaña Dieta ya lo dice.
  assert.equal(r._PLAN_PROBLEMAS.length, 0, r._PLAN_PROBLEMAS.join(' | '));
});
caso('rutina con días y dieta publicada que no sirve: el aviso «incompleta» sigue', () => {
  const r = armar({ rutina: RUTINA_BUENA, dieta: { id: 'dt9', estructura: { comidas: [] } } });
  assert.equal(r.DATA._dietaOculta, 'incompleta');
  assert.deepEqual([...r._PLAN_PROBLEMAS], ['Tu dieta está publicada pero incompleta.']);
});
caso('sin rutina y dieta publicada que no sirve: el aviso «incompleta» sigue', () => {
  const r = armar({ rutina: { id: 'r9', estructura: { dias: [] } }, dieta: { id: 'dt9', estructura: { comidas: [] } } });
  assert.equal(r.DATA._sinRutina, true);
  assert.deepEqual([...r._PLAN_PROBLEMAS], ['Tu dieta está publicada pero incompleta.']);
});
caso('rutina con días y la dieta no llegó (sin red): sin aviso de plan, el de conexión lo da Dieta', () => {
  const r = armar({ rutina: RUTINA_BUENA, dieta: null, dietaSinRed: true });
  assert.equal(r.DATA._dietaOculta, 'sin-red');
  assert.equal(r._PLAN_PROBLEMAS.length, 0);
});
caso('alumno normal (días y dieta): idéntico a antes', () => {
  const r = armar({ rutina: RUTINA_BUENA, dieta: DIETA_BUENA });
  assert.equal(r.DATA._isDemo, false);
  assert.equal(r.DATA._sinRutina, undefined);
  assert.equal(r.RUTINA_ID, 'r1');
  assert.equal(r.DATA.dia.id, 'd1');
  assert.equal(r.DATA.rutina.semana_actual, 2);
  assert.equal(r.DATA.rutina.semanas_total, 12);
  assert.equal(r.persistio, true);
  assert.equal(r.DIETA_ID, 'dt1');
  assert.equal(r.DATA._dietaOculta, undefined);
});
caso('?demo=1: la demo de siempre (rutina y dieta de ejemplo, sin aviso)', () => {
  const r = armar({ demo: true, rutina: undefined, dieta: undefined, info: { nombre: 'Demo Pump Team', perfil: 'natural' } });
  assert.equal(r.DATA._isDemo, true);
  assert.equal(r.DATA._sinRutina, undefined);
  assert.equal(r.DATA._dias, SAMPLE_RUTINA.dias);
  assert.equal(r.DIET, SAMPLE_DIET);
  assert.equal(r.DATA._dietaOculta, undefined, 'la demo sí muestra la dieta de ejemplo');
});
caso('sin token / token inválido: init() corta antes de armar (pantalla de error, no demo)', () => {
  const corte = INIT.indexOf('const _nr = normalizarRutina(');
  const antes = INIT.slice(0, corte);
  assert.match(antes, /if \(!TOKEN && !DEMO\) \{ showError\('no-token'\); return; \}/);
  assert.match(antes, /showError\('invalid'[^\n]*\n\s*return;/);
});

console.log('Entreno sin rutina');
{
  const el = () => ({ hidden: false, innerHTML: '', textContent: '', style: {} });
  const nodos = { '#scene-train': el(), '#hdrProgress': el(), '#hdrEyebrow': el(), '#hdrTitle': el() };
  const ctx = vm.createContext({ $: (s) => nodos[s] || el(), $$: () => [], _ICO_PESA: '<svg></svg>', DATA: { _sinRutina: true, _isDemo: false, dia: { bloques: [] } } });
  vm.runInContext(funcion('renderTrain') + '\n' + funcion('updateDayHeader'), ctx);
  caso('renderTrain: «Todavía no hay rutina», sin banner de demo ni barra de progreso', () => {
    ctx.renderTrain();
    const h = nodos['#scene-train'].innerHTML;
    assert.match(h, /Todavía no hay rutina/);
    assert.match(h, /Cuando Mati publique tu rutina, la vas a ver acá\./);
    assert.doesNotMatch(h, /Modo demo/);
    assert.equal(nodos['#hdrProgress'].hidden, true);
  });
  caso('encabezado sin «DÍA 1»', () => {
    ctx.updateDayHeader();
    assert.equal(nodos['#hdrTitle'].textContent, 'Entreno');
  });
}

console.log('Lo que la demo apagaba, prendido para la cuenta sin rutina');
{
  const DATA = { _sinRutina: true, _isDemo: false };
  const ctx = vm.createContext({ TOKEN: 'tok_de_prueba_1234567', DEMO: false, DATA, window: { mypumpDB: { getChat: () => {} } } });
  vm.runInContext(funcion('chatEsDemo'), ctx);
  caso('el chat es el real', () => assert.equal(ctx.chatEsDemo(), false));
  caso('la guía y la suplementación miran _isDemo (que ya no es true)', () => {
    assert.match(funcion('arrancarGuia'), /DEMO \|\| \(DATA && DATA\._isDemo\)/);
    assert.match(funcion('loadSuplementacion'), /!TOKEN \|\| \(DATA && DATA\._isDemo\)/);
  });
  caso('el banner «Modo demo» queda solo para _isDemo', () => {
    assert.match(funcion('renderTrain'), /if \(DATA\._isDemo\) \{\s*html \+= `<div class="demo-banner">/);
  });
}

console.log('La cola de entreno de una rutina despublicada (revisión 01/12, menor 1)');
{
  // El IIFE real del Outbox, con dobles (como test-outbox.mjs).
  const ini = HTML.indexOf('const Outbox = (() => {');
  const FUENTE_OUTBOX = HTML.slice(ini, HTML.indexOf('})();', ini) + 5);
  const dormir = (ms) => new Promise(r => setTimeout(r, ms));
  const COLA_VIEJA = [
    { _id: 'a1', kind: 'carga', payload: { diaId: 'dia_viejo', semana: 3, datos: { ejercicioId: 'e1', serie: 1, reps: 8 } }, dedupeKey: 'carga|e1|1', tries: 0, ts: 1 },
    { _id: 'a2', kind: 'estado', payload: { diaId: 'dia_viejo', semana: 3, exId: 'e1', status: 'completo' }, dedupeKey: 'estado|e1', tries: 0, ts: 2 },
    { _id: 'a3', kind: 'chat', payload: { contenido: 'hola' }, dedupeKey: 'chat_1', tries: 0, ts: 3 },
  ];
  // `timers`: si viene, setTimeout no corre solo; anota { fn, ms } para que el caso lo dispare a mano.
  function montarCola({ sinRutina, online = true, chatOk = true, timers = null }) {
    const store = { mypump_outbox_tok: JSON.stringify(COLA_VIEJA) };
    const llamadas = [], toasts = [];
    const DATA = { _sinRutina: sinRutina, _isDemo: false, dia: { id: 'relleno', bloques: [] }, rutina: { semana_actual: 1 } };
    const ctx = {
      OUTBOX_ENABLED: true, TOKEN: 'tok', DATA, _sesionId: null,
      ensureSesionIniciada: async () => { llamadas.push('ensureSesionIniciada'); return null; },
      navigator: { onLine: online },
      localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
      showSaveState: (e) => toasts.push(e), hideSaveToast() {}, console: { warn() {}, log() {}, error() {} },
      setTimeout: timers ? (fn, ms) => timers.push({ fn, ms }) : setTimeout, clearTimeout: timers ? () => {} : clearTimeout,
      Date, chatPollTick: async () => {}, marcarChatFallido() {}, hoyLocal: () => '2026-12-01',
      window: { mypumpDB: {
        _lastError: null,
        getSesionDia: async () => { llamadas.push('getSesionDia'); return { id: 'ses_server' }; },
        iniciarSesion: async () => { llamadas.push('iniciarSesion'); return { success: true, data: 'ses_server' }; },
        registrarCarga: async () => { llamadas.push('carga'); return { success: true, data: 'id' }; },
        marcarEjercicioEstado: async () => { llamadas.push('estado'); return { success: true, data: 'id' }; },
        enviarChat: async () => { llamadas.push('chat'); return chatOk ? { success: true, data: 'id' } : { success: false }; },
      } },
    };
    const Outbox = new Function(...Object.keys(ctx), `${FUENTE_OUTBOX}; return Outbox;`)(...Object.values(ctx));
    return { Outbox, store, llamadas, toasts, DATA, cola: () => JSON.parse(store.mypump_outbox_tok || '[]') };
  }
  const pendientes = [];
  const casoAsync = (n, f) => pendientes.push(Promise.resolve().then(f).then(
    () => { ok++; console.log('  ✓', n); }, (e) => { mal++; console.error('  ✗', n, '\n', e.stack || e); }));

  casoAsync('sin rutina: carga y estado no se mandan ni se pierden; el chat sale', async () => {
    const { Outbox, llamadas, cola } = montarCola({ sinRutina: true });
    Outbox.load();
    assert.equal(Outbox.pending(), 1, 'solo el chat cuenta como pendiente');
    await Outbox.flush();
    await dormir(60);   // si el re-drenado se metiera en un bucle, el chat saldría más de una vez
    assert.deepEqual(llamadas, ['chat'], 'ni sesión ni series ni estados contra el servidor');
    assert.deepEqual(cola(), COLA_VIEJA.slice(0, 2), 'carga y estado quedan en localStorage tal cual (tries 0)');
    assert.equal(Outbox.pending(), 0);
  });
  casoAsync('sin rutina y sin red, con solo entreno en cola: ni cartel de «sin conexión» ni reintentos', async () => {
    const { Outbox, toasts, llamadas, cola, store } = montarCola({ sinRutina: true, online: false });
    store.mypump_outbox_tok = JSON.stringify(COLA_VIEJA.slice(0, 2));
    Outbox.load();
    await Outbox.flush();
    assert.deepEqual(toasts, []);
    assert.deepEqual(llamadas, []);
    assert.equal(cola().length, 2);
  });
  casoAsync('alumno normal: la misma cola se drena entera, como siempre', async () => {
    const { Outbox, llamadas, cola } = montarCola({ sinRutina: false });
    Outbox.load();
    assert.equal(Outbox.pending(), 3);
    await Outbox.flush();
    assert.deepEqual(llamadas.filter(l => ['carga', 'estado', 'chat'].includes(l)), ['carga', 'estado', 'chat']);
    assert.deepEqual(cola(), []);
  });
  casoAsync('si vuelve a tener rutina, lo retenido sale en la próxima pasada', async () => {
    const { Outbox, llamadas, cola, DATA } = montarCola({ sinRutina: true });
    Outbox.load();
    await Outbox.flush();
    DATA._sinRutina = false;
    assert.equal(Outbox.pending(), 2);
    await Outbox.flush();
    assert.deepEqual(llamadas.filter(l => ['carga', 'estado'].includes(l)), ['carga', 'estado']);
    assert.deepEqual(cola(), []);
  });

  // El backoff del reintento se mide con la primera op que se manda, no con queue[0]: sin rutina, queue[0] es
  // una carga retenida con 0 intentos, y un chat rechazado por el servidor se reintentaba cada 2 s fijos y se
  // abandonaba a los ~14 s en vez de ~1 min (revisión 01/12).
  async function esperasHastaAbandonar(sinRutina) {
    const timers = [];
    const { Outbox, llamadas, toasts } = montarCola({ sinRutina, chatOk: false, timers });
    Outbox.load();
    await Outbox.flush();
    const esperas = [];
    for (let i = 0; i < 20; i++) {
      const t = timers.filter(x => x.ms !== 900).pop();   // 900 = el «Guardando…» lento, no un reintento
      if (!t || toasts.includes('perdido')) break;
      timers.length = 0;
      esperas.push(t.ms);
      t.fn();
      await Outbox.flush();
    }
    return { esperas, llamadas, toasts };
  }
  casoAsync('sin rutina: un chat rechazado reintenta con backoff creciente (no 2 s fijos) y se abandona a los 8', async () => {
    const { esperas, llamadas, toasts } = await esperasHastaAbandonar(true);
    assert.deepEqual(esperas, [2000, 4000, 6000, 8000, 10000, 12000, 14000]);
    assert.equal(llamadas.filter(l => l === 'chat').length, 8);
    assert.ok(toasts.includes('perdido'));
  });
  casoAsync('alumno normal con el chat rechazado: el mismo backoff de siempre', async () => {
    const { esperas, llamadas } = await esperasHastaAbandonar(false);
    assert.deepEqual(esperas, [2000, 4000, 6000, 8000, 10000, 12000, 14000]);
    assert.equal(llamadas.filter(l => l === 'chat').length, 8);
  });

  // El OK demorado que quedó guardado al morir la pestaña.
  function recuperar(sinRutina) {
    const store = { mypump_ok_demorado_tok: JSON.stringify({ ops: [COLA_VIEJA[0]] }) };
    const encoladas = [];
    const ctx = vm.createContext({
      TOKEN: 'tok', DATA: { _sinRutina: sinRutina },
      localStorage: { getItem: k => (k in store ? store[k] : null), removeItem: k => { delete store[k]; } },
      Outbox: { enqueue: (kind) => encoladas.push(kind) },
    });
    vm.runInContext("const _csKeyOK = () => `mypump_ok_demorado_${TOKEN || 'anon'}`;\n" + funcion('_csRecuperarDemorado'), ctx);
    ctx._csRecuperarDemorado();
    return { store, encoladas };
  }
  caso('_csRecuperarDemorado sin rutina: no encola nada y el OK guardado sigue ahí', () => {
    const { store, encoladas } = recuperar(true);
    assert.deepEqual(encoladas, []);
    assert.ok(store.mypump_ok_demorado_tok);
  });
  caso('_csRecuperarDemorado alumno normal: encola y limpia, como siempre', () => {
    const { store, encoladas } = recuperar(false);
    assert.deepEqual(encoladas, ['carga']);
    assert.equal(store.mypump_ok_demorado_tok, undefined);
  });
  await Promise.all(pendientes);
}

console.log(`\n${ok} OK · ${mal} fallas`);
if (mal) process.exit(1);
