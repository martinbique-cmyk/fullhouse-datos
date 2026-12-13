#!/usr/bin/env node
// Actualizador de data.json (sin IA, sin dependencias). Node 20+.
// Uso: node scripts/update.mjs [--dias N] [--dry-run] [--fixture carpeta] [--hoy YYYY-MM-DD]
// Variables: SHOPIFY_SHOP, SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (o, alternativa, SHOPIFY_TOKEN), META_TOKEN, META_AD_ACCOUNT_ID
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARCHIVO = join(RAIZ, 'data.json');
const SHOPIFY_API = '2025-07';
const META_API = 'v21.0';
const TZ = 'America/Montevideo';

// ---------- argumentos ----------
const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const DRY = args.includes('--dry-run');
const FIXTURE = opt('--fixture') ? resolve(opt('--fixture')) : null;
const DIAS_FORZADOS = opt('--dias') ? parseInt(opt('--dias'), 10) : 0;
const HOY_FORZADO = opt('--hoy');

class Fallo extends Error {}
const fallar = (m) => { throw new Fallo(m); };

// ---------- fechas (Montevideo, UTC-3 fijo) ----------
const ymd = (ms) => new Date(ms).toLocaleDateString('en-CA', { timeZone: TZ }); // YYYY-MM-DD
const sumaDias = (f, n) => new Date(Date.parse(f + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function ahoraISO() {
  const l = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 19);
  return l + '-03:00';
}
const rango = (a, b) => { const o = []; for (let f = a; f <= b; f = sumaDias(f, 1)) o.push(f); return o; };

// ---------- números ----------
const num = (x) => { const n = typeof x === 'number' ? x : parseFloat(x); return Number.isFinite(n) ? n : 0; };
const r2 = (x) => Math.round(num(x) * 100) / 100;
const ent = (x) => Math.round(num(x));

// ---------- acceso a red / fixtures ----------
function leerFixture(nombre) {
  try { return JSON.parse(readFileSync(join(FIXTURE, nombre + '.json'), 'utf8')); }
  catch (e) { fallar(`Fixture ${nombre}.json no se pudo leer en ${FIXTURE}: ${e.message}`); }
}
async function pedir(url, init, etiqueta) {
  let res;
  try { res = await fetch(url, init); } catch (e) { fallar(`${etiqueta}: error de red (${e.message})`); }
  const txt = await res.text();
  if (res.status !== 200) fallar(`${etiqueta}: HTTP ${res.status}. ${txt.slice(0, 400)} (token vencido o sin permisos?)`);
  try { return JSON.parse(txt); } catch { fallar(`${etiqueta}: respuesta no es JSON: ${txt.slice(0, 200)}`); }
}
const env = (n) => process.env[n] || fallar(`Falta la variable de entorno ${n}`);

// ---------- Shopify (ShopifyQL vía Admin GraphQL) ----------
let tokenShopify = null;
// Con SHOPIFY_CLIENT_ID + SHOPIFY_CLIENT_SECRET (apps del Dev Dashboard) se pide un token de 24 h por
// client credentials grant. Si no existen, se usa SHOPIFY_TOKEN (token estático shpat_).
async function obtenerTokenShopify() {
  const id = process.env.SHOPIFY_CLIENT_ID, secreto = process.env.SHOPIFY_CLIENT_SECRET;
  if (!id || !secreto) { tokenShopify = env('SHOPIFY_TOKEN'); return; }
  const etiqueta = 'Shopify token (client credentials)';
  let res;
  try {
    res = await fetch(`https://${env('SHOPIFY_SHOP')}/admin/oauth/access_token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'client_credentials', client_id: id, client_secret: secreto }).toString(),
    });
  } catch (e) { fallar(`${etiqueta}: error de red (${e.message})`); }
  const txt = await res.text();
  if (res.status !== 200) fallar(`${etiqueta}: HTTP ${res.status}. Revisa SHOPIFY_SHOP, SHOPIFY_CLIENT_ID y SHOPIFY_CLIENT_SECRET, y que la app esté instalada en la tienda.`);
  let j;
  try { j = JSON.parse(txt); } catch { fallar(`${etiqueta}: la respuesta no es JSON`); }
  if (!j.access_token) fallar(`${etiqueta}: la respuesta no incluye access_token`);
  tokenShopify = j.access_token;
}
const GQL = `query($q: String!) { shopifyqlQuery(query: $q) { tableData { columns { name dataType displayName } rows } parseErrors } }`;
async function shopifyql(clave, consultas) {
  // consultas: lista de variantes de sintaxis; se usa la primera que no dé parseErrors
  const errores = [];
  for (const q of consultas) {
    let j;
    if (FIXTURE) j = leerFixture(clave);
    else {
      j = await pedir(`https://${env('SHOPIFY_SHOP')}/admin/api/${SHOPIFY_API}/graphql.json`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Shopify-Access-Token': tokenShopify },
        body: JSON.stringify({ query: GQL, variables: { q } }),
      }, `Shopify ${clave}`);
    }
    if (j.errors?.length) fallar(`Shopify ${clave}: ${JSON.stringify(j.errors).slice(0, 400)}`);
    const r = j.data?.shopifyqlQuery;
    if (!r) fallar(`Shopify ${clave}: respuesta sin shopifyqlQuery`);
    if (r.parseErrors && r.parseErrors.length) { errores.push(JSON.stringify(r.parseErrors)); continue; }
    return tabla(r.tableData);
  }
  fallar(`Shopify ${clave}: errores de sintaxis ShopifyQL: ${errores.join(' | ')}`);
}
// rows puede ser lista de objetos {col:valor} o lista de listas (según columns)
function tabla(td) {
  if (!td) return [];
  const cols = (td.columns || []).map((c) => c.name);
  let rows = td.rows;
  if (typeof rows === 'string') rows = JSON.parse(rows);
  return (rows || []).map((r) => {
    if (Array.isArray(r)) { const o = {}; cols.forEach((c, i) => { o[c] = r[i]; }); return o; }
    return r;
  });
}
const dia = (fila) => String(fila.day ?? fila.date ?? '').slice(0, 10);

async function traerShopify(desde, hasta) {
  const P = `SINCE ${desde} UNTIL ${hasta}`;
  const ts = (campos, grupo) => grupo
    ? [`FROM ${grupo.from} SHOW ${campos} GROUP BY ${grupo.by} TIMESERIES day ${P} LIMIT 1000`,
       `FROM ${grupo.from} SHOW ${campos} TIMESERIES day GROUP BY ${grupo.by} ${P} LIMIT 1000`]
    : null;
  const ventas = await shopifyql('shopify_sales', [`FROM sales SHOW total_sales, orders, net_items_sold TIMESERIES day ${P}`]);
  const sesiones = await shopifyql('shopify_sessions', [`FROM sessions SHOW sessions, sessions_with_cart_additions, sessions_that_reached_checkout, sessions_that_completed_checkout TIMESERIES day ${P}`]);
  const disp = await shopifyql('shopify_devices', ts('sessions', { from: 'sessions', by: 'session_device_type' }));
  const refs = await shopifyql('shopify_referrers', ts('total_sales, orders', { from: 'sales', by: 'order_referrer_source' }));
  const prods = await shopifyql('shopify_products', ts('net_items_sold, total_sales', { from: 'sales', by: 'product_title' }));
  return { ventas, sesiones, disp, refs, prods };
}

// ---------- Meta ----------
async function meta(clave, ruta, params) {
  if (FIXTURE) { const j = leerFixture(clave); return j.data || []; }
  const u = new URL(`https://graph.facebook.com/${META_API}/${ruta}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  u.searchParams.set('access_token', env('META_TOKEN'));
  const out = [];
  let url = u.toString();
  for (let pag = 0; url && pag < 200; pag++) {
    const j = await pedir(url, {}, `Meta ${ruta}`);
    if (j.error) fallar(`Meta ${ruta}: ${j.error.message}`);
    out.push(...(j.data || []));
    url = j.paging?.next || null;
  }
  return out;
}
// Tipos de acción: el feed existente usa los totales de Ads Manager (pixel + servidor), que la API
// expone como "add_to_cart", "initiate_checkout" y "purchase". Se toma el primero que exista de la
// lista (NO se suman variantes: son el mismo evento contado con distinto nombre).
const ACCIONES = {
  carrito: ['add_to_cart', 'offsite_conversion.fb_pixel_add_to_cart', 'omni_add_to_cart'],
  checkout: ['initiate_checkout', 'offsite_conversion.fb_pixel_initiate_checkout', 'omni_initiate_checkout'],
  compras: ['purchase', 'offsite_conversion.fb_pixel_purchase', 'omni_purchase'],
};
function accion(lista, tipos) {
  if (!Array.isArray(lista)) return 0;
  for (const t of tipos) { const x = lista.find((a) => a.action_type === t); if (x) return num(x.value); }
  return 0;
}
async function traerMeta(desde, hasta) {
  const id = FIXTURE ? 'fixture' : env('META_AD_ACCOUNT_ID').replace(/^act_/, '');
  const base = { time_increment: '1', time_range: { since: desde, until: hasta }, limit: '500' };
  const ins = await meta('meta_insights', `act_${id}/insights`, {
    ...base, level: 'ad',
    fields: 'ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,spend,impressions,reach,outbound_clicks,actions,action_values',
  });
  const alc = await meta('meta_account_reach', `act_${id}/insights`, { ...base, level: 'account', fields: 'reach' });
  const camps = await meta('meta_campaigns', `act_${id}/campaigns`, { fields: 'id,name,effective_status', limit: '500' });
  return { ins, alc, camps };
}

// ---------- construcción de días ----------
function construirDias(fechas, S, M) {
  const por = (filas) => { const m = {}; for (const f of filas) (m[dia(f)] ||= []).push(f); return m; };
  const vent = por(S.ventas), ses = por(S.sesiones), dsp = por(S.disp), rf = por(S.refs), pd = por(S.prods);
  const ins = {}; for (const f of M.ins) (ins[f.date_start] ||= []).push(f);
  const alc = {}; for (const f of M.alc) alc[f.date_start] = num(f.reach);
  const out = {};
  for (const f of fechas) {
    const v = vent[f]?.[0] || {}, s = ses[f]?.[0] || {};
    const d = { mobile: 0, desktop: 0, otros: 0 };
    for (const x of dsp[f] || []) {
      const t = String(x.session_device_type || '').toLowerCase();
      d[t === 'mobile' ? 'mobile' : t === 'desktop' ? 'desktop' : 'otros'] += ent(x.sessions);
    }
    const r = {};
    for (const x of rf[f] || []) {
      const t = String(x.order_referrer_source || '').toLowerCase();
      const k = t === 'social' ? 'social' : t === 'search' ? 'search' : 'dir';
      const tot = num(x.total_sales), ord = ent(x.orders);
      if (!tot && !ord) continue;
      r[k] ||= [0, 0]; r[k][0] = r2(r[k][0] + tot); r[k][1] += ord;
    }
    const pr = {};
    for (const x of pd[f] || []) {
      const t = String(x.product_title || '').trim();
      const u = ent(x.net_items_sold), tot = num(x.total_sales);
      if (!t || (!u && !tot)) continue;
      pr[t] ||= [0, 0]; pr[t][0] += u; pr[t][1] = r2(pr[t][1] + tot);
    }
    // Meta
    const ad = {}, cm = {};
    const a = [0, 0, 0, alc[f] || 0, 0, 0, 0, 0];
    for (const x of ins[f] || []) {
      const gasto = num(x.spend), imp = ent(x.impressions);
      const clics = Array.isArray(x.outbound_clicks) ? ent(x.outbound_clicks.find((o) => o.action_type === 'outbound_click')?.value ?? x.outbound_clicks[0]?.value) : 0;
      const car = ent(accion(x.actions, ACCIONES.carrito)), chk = ent(accion(x.actions, ACCIONES.checkout));
      const com = ent(accion(x.actions, ACCIONES.compras)), val = accion(x.action_values, ACCIONES.compras);
      const e = ad[x.ad_id] ||= [0, 0, 0, 0, 0, 0, 0];
      [gasto, imp, clics, car, chk, com, val].forEach((n, i) => { e[i] += n; });
      const c = cm[x.campaign_id] ||= [0, 0, 0, 0];
      c[0] += gasto; c[1] += com; c[2] += val; c[3] += clics;
      [gasto, imp, clics, null, car, chk, com, val].forEach((n, i) => { if (n !== null) a[i] += n; });
    }
    for (const k in ad) { const e = ad[k]; ad[k] = [r2(e[0]), e[1], e[2], e[3], e[4], e[5], r2(e[6])]; }
    for (const k in cm) { const c = cm[k]; cm[k] = [r2(c[0]), c[1], r2(c[2]), c[3]]; }
    const A = [r2(a[0]), a[1], a[2], ent(a[3]), a[4], a[5], a[6], r2(a[7])];
    const o = { v: r2(v.total_sales), p: ent(v.orders), u: ent(v.net_items_sold),
      s: ent(s.sessions), c: ent(s.sessions_with_cart_additions),
      k: ent(s.sessions_that_reached_checkout), b: ent(s.sessions_that_completed_checkout), a: A, d };
    if (Object.keys(pr).length) o.pr = pr;
    if (Object.keys(r).length) o.r = r;
    o.ad = ad; o.cm = cm;
    out[f] = o;
  }
  return out;
}

function validar(dias) {
  const avisos = [];
  const buscaNaN = (x, ruta) => {
    if (typeof x === 'number') { if (!Number.isFinite(x)) fallar(`Valor no numérico en ${ruta}`); }
    else if (x && typeof x === 'object') for (const k in x) buscaNaN(x[k], `${ruta}.${k}`);
  };
  for (const [f, o] of Object.entries(dias)) {
    buscaNaN(o, f);
    const sCm = Object.values(o.cm).reduce((t, c) => t + c[0], 0);
    const sAd = Object.values(o.ad).reduce((t, c) => t + c[0], 0);
    for (const [n, s] of [['cm', sCm], ['ad', sAd]]) {
      const dif = Math.abs(s - o.a[0]);
      if (dif > 1) avisos.push(`AVISO ${f}: suma de ${n} (${r2(s)}) difiere de a[0] (${o.a[0]}) en ${r2(dif)}`);
      if (dif > Math.max(10, o.a[0] * 0.02)) fallar(`Validación: ${f}: diferencia grande entre ${n} y gasto total (${r2(s)} vs ${o.a[0]})`);
    }
  }
  avisos.forEach((m) => console.warn(m));
}

// ---------- principal ----------
async function main() {
  const datos = JSON.parse(readFileSync(ARCHIVO, 'utf8'));
  if (datos.v !== 3) fallar(`data.json tiene v=${datos.v}; este script solo entiende v:3`);
  const hoy = HOY_FORZADO || ymd(Date.now());
  const existentes = Object.keys(datos.dias).sort();
  const aRefrescar = new Set([hoy, sumaDias(hoy, -1), sumaDias(hoy, -2)]);
  if (existentes.length) for (const f of rango(existentes[0], hoy)) if (!(f in datos.dias)) aRefrescar.add(f); // huecos
  if (DIAS_FORZADOS > 0) for (let i = 0; i < DIAS_FORZADOS; i++) aRefrescar.add(sumaDias(hoy, -i));
  const fechas = [...aRefrescar].filter((f) => f <= hoy).sort();
  const desde = fechas[0];
  console.error(`Refrescando ${fechas.length} día(s): ${desde} .. ${hoy}${FIXTURE ? ' [fixture]' : ''}${DRY ? ' [dry-run]' : ''}`);

  if (!FIXTURE) await obtenerTokenShopify();
  const S = await traerShopify(desde, hoy);
  const M = await traerMeta(desde, hoy);
  const nuevos = construirDias(fechas, S, M);
  validar(nuevos);

  // estados y nombres (agrega nuevos, nunca borra)
  for (const c of M.camps) datos.campanias[c.id] = [c.name, c.effective_status === 'ACTIVE' ? 'ACTIVE' : (c.effective_status || 'PAUSED').includes('PAUSED') ? 'PAUSED' : c.effective_status];
  for (const x of M.ins) {
    if (!datos.campanias[x.campaign_id]) datos.campanias[x.campaign_id] = [x.campaign_name, 'PAUSED'];
    datos.conjuntos[x.adset_id] = [x.adset_name, x.campaign_id];
    datos.anuncios[x.ad_id] = [x.ad_name, x.adset_id];
  }

  const dias = { ...datos.dias, ...nuevos };
  datos.dias = Object.fromEntries(Object.keys(dias).sort().map((k) => [k, dias[k]]));
  datos.generado = ahoraISO();
  datos.hasta = hoy;
  const salida = JSON.stringify(datos);

  if (DRY) {
    console.log(JSON.stringify(nuevos, null, 1));
    console.error('dry-run: data.json NO se escribió.');
  } else {
    writeFileSync(ARCHIVO, salida, 'utf8');
    console.error(`data.json actualizado (${fechas.length} días refrescados).`);
  }
}

main().catch((e) => {
  console.error(e instanceof Fallo ? `ERROR: ${e.message}` : `ERROR inesperado: ${e.stack || e}`);
  console.error('data.json NO fue modificado.');
  process.exit(1);
});