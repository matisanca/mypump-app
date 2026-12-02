#!/usr/bin/env node
/* =============================================================
   test-tras-nuca.mjs — los ejercicios tras nuca salen del buscador de reemplazos (Mati, 01/12)

   Como las apps 2.3.4 (SustitucionEjercicios.fueraDelBuscador): Neck_Press, Push_Press_-_Behind_the_Neck,
   Standing_Barbell_Press_Behind_Neck y Wide-Grip_Pulldown_Behind_The_Neck dejan de ofrecerse al sustituir.
   Siguen en el catálogo: el plan que trae uno lo muestra y quien ya eligió uno lo sigue viendo, con su «Volver a…».
   «Press» de Chain_Press y de Seated_Triceps_Press sigue apareciendo.

   En la web hay una sola lista de reemplazos (findSubstitutes: mismo gesto y mismo músculo); de ahí salen el botón
   «Sustituir ejercicio», la hoja con su buscador y searchSubstitutes. No hay «otros del mismo músculo».

   Catálogo: recorte real de los cuatro gestos involucrados (scripts/fixtures/catalogo-tras-nuca.json).

   USO:  node scripts/test-tras-nuca.mjs
   ============================================================= */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const FILAS = JSON.parse(fs.readFileSync(new URL('./fixtures/catalogo-tras-nuca.json', import.meta.url))).filas;
globalThis.window = { MyPump: {}, MYPUMP_EJERCICIO_DB: FILAS };
require('../public/js/app.js');
const SW = globalThis.window.MyPump.exerciseSwap;
const HTML = fs.readFileSync(new URL('../public/cliente.html', import.meta.url), 'utf8');

const TRAS_NUCA = ['Neck_Press', 'Push_Press_-_Behind_the_Neck', 'Standing_Barbell_Press_Behind_Neck', 'Wide-Grip_Pulldown_Behind_The_Neck'];
let ok = 0, mal = 0;
function caso(n, f) {
  try { f(); ok++; console.log('  ✓', n); } catch (e) { mal++; console.error('  ✗', n, '\n', e.stack || e); }
}
const slugs = (l) => l.map((s) => s.slug);
const deOrig = (slug) => ({ nombre: slug.replace(/_/g, ' '), catalogo_slug: slug });
const sinTrasNuca = (l, donde) => { for (const t of TRAS_NUCA) assert.ok(!slugs(l).includes(t), `${t} aparece en ${donde}`); };
/** Corre f con la lista vacía (la web de antes) y la devuelve como estaba. */
function sinFiltro(f) {
  const antes = SW.FUERA_DEL_BUSCADOR;
  SW.FUERA_DEL_BUSCADOR = new Set();
  try { return f(); } finally { SW.FUERA_DEL_BUSCADOR = antes; }
}

// Originales de un ejercicio de hombro, de espalda y de pecho (los gestos donde caen los cuatro).
const HOMBRO = deOrig('Seated_Dumbbell_Press');
const ESPALDA = deOrig('Wide-Grip_Lat_Pulldown');
const PECHO = deOrig('Barbell_Bench_Press_-_Medium_Grip');
const TRICEPS = deOrig('Cable_Rope_Overhead_Triceps_Extension');

console.log('la lista');
caso('una sola constante con los cuatro ids exactos', () => {
  assert.deepEqual([...SW.FUERA_DEL_BUSCADOR].sort(), [...TRAS_NUCA].sort());
  for (const t of TRAS_NUCA) assert.ok(FILAS.some((f) => f.slug_en === t), `${t} está en el catálogo (la base no se toca)`);
  assert.equal((fs.readFileSync(new URL('../public/js/app.js', import.meta.url), 'utf8').match(/Behind_Neck'/g) || []).length, 1,
    'la lista no está copiada en otro lado de app.js');
  assert.doesNotMatch(HTML, /Behind_(the|The)_Neck|Neck_Press/, 'cliente.html no lleva una copia de la lista');
});
caso('el test mira algo: sin el filtro, tres de los cuatro aparecían en la lista', () => {
  const antes = sinFiltro(() => [...SW.findSubstitutes(HOMBRO), ...SW.findSubstitutes(ESPALDA), ...SW.findSubstitutes(PECHO)]);
  // Push_Press_-_Behind_the_Neck se llama igual que Push_Press («Press sobre la cabeza», Barra) y el dedup ya lo tapaba.
  for (const t of TRAS_NUCA.filter((x) => x !== 'Push_Press_-_Behind_the_Neck')) {
    assert.ok(slugs(antes).includes(t), `${t} no aparecía ni antes: el caso no prueba nada`);
  }
});
caso('sale ANTES del dedup (como las apps): la fila de siempre con el mismo nombre ocupa su lugar', () => {
  // Un catálogo donde el tras nuca queda primero entre los de mismo nombre y equipo: sin filtro gana él; con filtro, el otro.
  const db = globalThis.window.MYPUMP_EJERCICIO_DB;
  const pp = db.find((f) => f.slug_en === 'Push_Press');
  const ppNuca = db.find((f) => f.slug_en === 'Push_Press_-_Behind_the_Neck');
  globalThis.window.MYPUMP_EJERCICIO_DB = [db.find((f) => f.slug_en === 'Seated_Dumbbell_Press'), ppNuca, pp];
  try {
    assert.deepEqual(slugs(sinFiltro(() => SW.findSubstitutes(HOMBRO))), ['Push_Press_-_Behind_the_Neck']);
    assert.deepEqual(slugs(SW.findSubstitutes(HOMBRO)), ['Push_Press']);
  } finally { globalThis.window.MYPUMP_EJERCICIO_DB = db; }
});

console.log('sugerencias (la lista de la hoja «Sustituir ejercicio»)');
caso('hombro, espalda y pecho: ninguno de los cuatro', () => {
  sinTrasNuca(SW.findSubstitutes(HOMBRO), 'hombro');
  sinTrasNuca(SW.findSubstitutes(ESPALDA), 'espalda');
  sinTrasNuca(SW.findSubstitutes(PECHO), 'pecho');
});
caso('las listas no quedan vacías (el resto del gesto sigue)', () => {
  assert.ok(SW.findSubstitutes(HOMBRO).length >= 5);
  assert.ok(SW.findSubstitutes(ESPALDA).length >= 3);
});
caso('Chain_Press y Seated_Triceps_Press («Press») siguen', () => {
  assert.ok(slugs(SW.findSubstitutes(PECHO)).includes('Chain_Press'));
  assert.ok(slugs(SW.findSubstitutes(TRICEPS)).includes('Seated_Triceps_Press'));
});

console.log('búsqueda («press», «nuca», «neck»)');
caso('searchSubstitutes: ninguno de los cuatro con ninguna búsqueda', () => {
  for (const o of [HOMBRO, ESPALDA, PECHO]) for (const q of ['press', 'nuca', 'neck', 'behind', 'tras', 'jalon', 'jalón']) {
    sinTrasNuca(SW.searchSubstitutes(o, q), `búsqueda «${q}»`);
  }
  assert.equal(SW.searchSubstitutes(HOMBRO, 'neck').length, 0);
  assert.equal(SW.searchSubstitutes(ESPALDA, 'behind').length, 0);
});
caso('el buscador de la hoja filtra sobre exGetSubs (que sale de findSubstitutes), sin otra fuente', () => {
  assert.match(HTML, /window\.MyPump\.exerciseSwap\.findSubstitutes\(orig\)/);
  assert.equal((HTML.match(/const all = exGetSubs\(ex\);/g) || []).length, 3, 'la hoja, el refresco y el confirmar');
});
caso('«press» sigue trayendo Chain_Press y Seated_Triceps_Press', () => {
  assert.ok(slugs(SW.searchSubstitutes(PECHO, 'chain')).includes('Chain_Press'));
  const t = SW.findSubstitutes(TRICEPS).find((s) => s.slug === 'Seated_Triceps_Press');
  assert.ok(t && slugs(SW.searchSubstitutes(TRICEPS, t.name.split(' ')[0])).includes('Seated_Triceps_Press'));
});

console.log('el plan que trae uno de los cuatro');
caso('se resuelve igual (foto y nombre) y ofrece los otros del gesto, sin los tras nuca', () => {
  for (const t of TRAS_NUCA) {
    assert.equal(SW._resolve(deOrig(t)).slug_en, t, `${t} se resuelve`);
    const l = SW.findSubstitutes(deOrig(t));
    sinTrasNuca(l, `sustitutos de ${t}`);
    assert.ok(l.length > 0, `${t} sigue pudiendo sustituirse`);
  }
});

console.log('quien ya eligió uno');
{
  const ctx = { STATE: { exerciseSwaps: {} }, window: globalThis.window };
  vm.createContext(ctx);
  const i = HTML.indexOf('function getEffectiveEx(');
  let p = 0, k = HTML.indexOf('{', i);
  for (; k < HTML.length; k++) { if (HTML[k] === '{') p++; else if (HTML[k] === '}' && --p === 0) break; }
  vm.runInContext(HTML.slice(i, k + 1), ctx);
  caso('lo sigue viendo en su rutina, con su «Volver a…»', () => {
    ctx.STATE.exerciseSwaps.e1 = { original: { slug: null, nombre: 'Press militar' },
      current: { slug: 'Standing_Barbell_Press_Behind_Neck', nombre: 'Press tras nuca con barra', equipment: 'barbell', images: null }, fijado: true };
    const ef = ctx.getEffectiveEx({ id: 'e1', nombre: 'Press militar', catalogo_slug: 'Seated_Dumbbell_Press' });
    assert.equal(ef._isSwapped, true);
    assert.equal(ef._swapSlug, 'Standing_Barbell_Press_Behind_Neck');
    assert.equal(ef.nombre, 'Press tras nuca con barra');
    assert.equal(ef._origNombre, 'Press militar');
    // El botón «Volver a…» depende de _isSwapped, no de que haya sustitutos.
    assert.match(HTML, /if \(!canSwap && !ex\._isSwapped\) return/);
    assert.match(HTML, /\$\{ex\._isSwapped \? `<button class="ex-swap-revert"[^`]*Volver a “\$\{ex\._origNombre\}”/);
  });
}

console.log(`\n${ok} OK · ${mal} fallas`);
if (mal) process.exit(1);
