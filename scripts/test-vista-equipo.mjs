#!/usr/bin/env node
/* test-vista-equipo.mjs — «Ver app» del panel (&vista=panel) no se registra como apertura del alumno.
 * USO: node scripts/test-vista-equipo.mjs */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = dirname(dirname(fileURLToPath(import.meta.url)));
const leer = (f) => fs.readFileSync(join(raiz, f), 'utf8');
const HTML = leer('public/cliente.html'), INDEX = leer('public/index.html'), CLIENTE = leer('public/js/supabase-client.js');
let ok = 0;
async function caso(n, f) { try { await f(); ok++; } catch (e) { console.error('MAL', n, '\n', e.stack || e); process.exitCode = 1; } }

// ── La marca ──
const bloque = /const VISTA_EQUIPO = \(function\(\) \{[\s\S]*?\n\}\)\(\);/.exec(HTML)[0];
function almacen(inicial = {}, lleno = false) {
  const m = { ...inicial };
  return { m, getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { if (lleno) throw new Error('QuotaExceededError'); m[k] = String(v); } };
}
const vista = (search, localStorage) => vm.runInNewContext(`${bloque}; VISTA_EQUIPO`, { window: { location: { search } }, URLSearchParams, localStorage });
const T = 'a'.repeat(32);

await caso('el link del alumno no lleva marca', () => { const a = almacen(); assert.equal(vista(`?t=${T}`, a), false); assert.deepEqual(a.m, {}); });
await caso('con la marca: vista del equipo, y queda en el navegador', () => {
  const a = almacen(); assert.equal(vista(`?t=${T}&vista=panel`, a), true);
  assert.equal(vista('', a), true, 'recarga sin parámetros'); assert.equal(vista('?t=' + 'b'.repeat(32), a), true, 'otro alumno en el mismo navegador');
});
await caso('almacenamiento lleno o bloqueado: vale el parámetro', () => {
  assert.equal(vista(`?t=${T}&vista=panel`, almacen({}, true)), true);
  assert.equal(vista(`?t=${T}&vista=panel`, undefined), true); assert.equal(vista(`?t=${T}`, undefined), false);
});
await caso('otro valor no marca', () => assert.equal(vista(`?t=${T}&vista=1`, almacen()), false));
await caso('se lee antes de sacar el link de la dirección y llega a la llamada', () => {
  assert.ok(HTML.indexOf('const VISTA_EQUIPO') < HTML.indexOf('const TOKEN = (function'));
  assert.ok(HTML.includes('getClienteInfo(TOKEN, VISTA_EQUIPO)')); assert.equal(HTML.split('getClienteInfo(').length, 2, 'una sola llamada');
});
await caso('la dirección queda sin la marca, salvo que no se haya podido guardar', () => {
  const fn = /function sacarDeLaDireccion\(t\) \{[\s\S]*?\n  \}/.exec(HTML)[0];
  const queda = (marca) => {
    let r; const a = almacen({ mypump_token: T, ...(marca ? { mypump_vista_equipo: '1' } : {}) });
    vm.runInNewContext(`const TOKEN_KEY='mypump_token'; ${fn}; sacarDeLaDireccion('${T}')`, { window: { location: { href: `https://app.test/cliente?t=${T}&vista=panel` } }, URL, localStorage: a, history: { state: null, replaceState: (_s, _t, u) => { r = u; } } });
    return r;
  };
  assert.equal(queda(true), '/cliente'); assert.equal(queda(false), '/cliente?vista=panel');
});
await caso('index.html pasa la marca', () => {
  const js = [...INDEX.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).filter((s) => s.includes("location.replace('/cliente.html?t=")).pop();
  let g; const ir = (search) => { let a; g = almacen(); vm.runInNewContext(js, { window: { location: { search, replace: (u) => { a = u; } } }, URLSearchParams, localStorage: g }); return a; };
  assert.equal(ir(`?t=${T}`), `/cliente.html?t=${T}`); assert.ok(!('mypump_vista_equipo' in g.m)); assert.equal(ir(`?t=${T}&vista=panel`), `/cliente.html?t=${T}&vista=panel`); assert.equal(g.m.mypump_vista_equipo, '1');
});

// ── La llamada ──
const FILA = [{ cliente_id: 'c1', nombre: 'Ana', perfil: 'natural' }];
function cliente(respuestas) {
  const pedidos = [];
  const w = { MYPUMP_CONFIG: { SUPABASE_URL: 'https://x.test', SUPABASE_ANON_KEY: 'k' } };
  w.supabase = { createClient: () => ({ rpc: async (fn) => { pedidos.push(fn); return respuestas[fn]; } }) };
  const ctx = { window: w, console: { log() {}, warn() {}, error() {} }, setTimeout, clearTimeout, AbortController, localStorage: almacen(), location: { hostname: 'app.mypumpteam.com', search: '' }, navigator: {}, URLSearchParams };
  ctx.supabase = w.supabase; ctx.globalThis = ctx; vm.runInNewContext(CLIENTE, ctx); return { db: w.mypumpDB, pedidos };
}
const bien = (data) => ({ data, error: null, status: 200 }), mal = (code, status) => ({ data: null, error: { code, message: 'x' }, status });
const VER = 'mypump_ver_cliente_info', GET = 'mypump_get_cliente_info';

await caso('alumno: solo la de siempre', async () => { const c = cliente({ [GET]: bien(FILA) }); assert.equal((await c.db.getClienteInfo(T, false)).cliente_id, 'c1'); assert.deepEqual(c.pedidos, [GET]); });
await caso('equipo: solo la que no escribe', async () => { const c = cliente({ [VER]: bien(FILA) }); assert.equal((await c.db.getClienteInfo(T, true)).cliente_id, 'c1'); assert.deepEqual(c.pedidos, [VER]); });
await caso('equipo con la base vieja: cae en la de siempre', async () => { const c = cliente({ [VER]: mal('PGRST202', 404), [GET]: bien(FILA) }); assert.equal((await c.db.getClienteInfo(T, true)).cliente_id, 'c1'); assert.deepEqual(c.pedidos, [VER, GET]); assert.equal(c.db._lastError, null); });
await caso('equipo sin servicio: no cae en la que escribe', async () => { const c = cliente({ [VER]: mal('', 503) }); assert.equal(await c.db.getClienteInfo(T, true), null); assert.deepEqual(c.pedidos, [VER]); assert.ok(c.db._lastError); });
await caso('equipo con link inválido: vacío, sin error', async () => { const c = cliente({ [VER]: bien([]) }); assert.equal(await c.db.getClienteInfo(T, true), null); assert.deepEqual(c.pedidos, [VER]); assert.equal(c.db._lastError, null); });

// ── iPhone: el link del panel se queda en el navegador ──
await caso('iPhone: la exclusión va primera y el link del alumno sigue abriendo la app', () => {
  const c = JSON.parse(leer('public/.well-known/apple-app-site-association')).applinks.details[0].components;
  assert.equal(c[0].exclude, true); assert.deepEqual(c[0]['?'], { vista: '?*' });
  assert.ok(c.slice(1).some((x) => x['/'] === '/' && x['?'].t === '?*' && !x.exclude));
});
console.log(`test-vista-equipo: ${ok} bien${process.exitCode ? ', CON FALLAS' : ''}`);
