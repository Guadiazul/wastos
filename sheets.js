/**
 * Mis finanzas — conexión directa con Google Sheets.
 * Hace lo mismo que hacía Code.gs en Apps Script, pero desde el navegador con tu cuenta de Google.
 *
 * Planilla:
 *  - "Gastos": registro (A marca temporal, B categoría, C monto, D descripción, E fecha, F mes, G NO SUMAR)
 *  - "Ingresos": otros ingresos (A fecha, B concepto, C monto, D mes)
 *  - Una hoja por año ("2026", "2027"…): visor (A:O) + mes a mes (P:AD) + pagos (AF:AQ)
 */
(function () {
  const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio',
    'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  const HOJA_GASTOS = 'Gastos', HOJA_INGRESOS = 'Ingresos';
  const COL_CAT = 16, COL_CONCEPTO = 17, COL_ENERO = 18, COL_ANIO = 30, COL_PAGO_ENERO = 32;
  const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
  const BASE = 'https://sheets.googleapis.com/v4/spreadsheets/';

  /* ================= LOGIN ================= */
  let token = null, tokenExp = 0, tokenClient = null, esperando = null;
  function leerToken() {
    try {
      const t = JSON.parse(localStorage.getItem('mf_token') || 'null');
      if (t && t.exp > Date.now() + 60000) { token = t.token; tokenExp = t.exp; return true; }
    } catch (e) {}
    return false;
  }
  function guardarToken(t, segs) {
    token = t; tokenExp = Date.now() + (Number(segs) || 3600) * 1000;
    try { localStorage.setItem('mf_token', JSON.stringify({ token: token, exp: tokenExp })); } catch (e) {}
  }
  // Vuelta del login sin ventana: el token llega en la dirección (#access_token=…).
  // Requiere https://guadiazul.github.io/wastos/ en "URI de redireccionamiento autorizados" del cliente OAuth.
  let errorRedir = '';
  (function () {
    const h = location.hash.slice(1);
    if (!h) return;
    const p = new URLSearchParams(h);
    if (p.get('state') !== 'wastos') return;
    if (p.get('access_token')) guardarToken(p.get('access_token'), p.get('expires_in'));
    else if (p.get('error')) errorRedir = p.get('error') === 'access_denied' ? 'No diste permiso a Google' : 'No se pudo iniciar sesión';
    history.replaceState(null, '', location.pathname + location.search);
  })();
  leerToken();
  // Login sin ventana: va a Google en la misma pestaña y vuelve con la sesión abierta.
  function redireccion() {
    location.href = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
      client_id: CONFIG.CLIENT_ID, redirect_uri: location.origin + location.pathname, response_type: 'token',
      scope: SCOPE, include_granted_scopes: 'true', state: 'wastos', prompt: 'select_account',
    });
  }

  function initAuth() {
    if (tokenClient || !window.google || !google.accounts) return !!tokenClient;
    tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.CLIENT_ID,
      scope: SCOPE,
      callback: function (r) {
        const p = esperando; esperando = null;
        if (r.error) { if (p) p.rej(new Error(r.error)); return; }
        guardarToken(r.access_token, r.expires_in);
        if (p) p.res(token);
      },
      error_callback: function (err) {
        const p = esperando; esperando = null;
        const t = err && err.type;
        if (t === 'popup_failed_to_open') { redireccion(); return; }   // sin ventana: entra por redirección
        if (p) p.rej(new Error(t === 'popup_closed' ? 'Cerraste la ventana de Google' : 'No se pudo iniciar sesión'));
      },
    });
    return true;
  }

  // Se llama desde un toque (abre la ventana de Google; si no se puede, entra sin ventana)
  function login(forzar) {
    if (!initAuth()) { redireccion(); return new Promise(function () {}); }
    return new Promise(function (res, rej) {
      esperando = { res: res, rej: rej };
      tokenClient.requestAccessToken({ prompt: forzar ? 'consent' : '' });
    });
  }
  function logueado() { if (!token || tokenExp <= Date.now() + 30000) leerToken(); return !!token && tokenExp > Date.now() + 30000; }
  function logout() {
    try { if (token && google.accounts) google.accounts.oauth2.revoke(token, function () {}); } catch (e) {}
    token = null; tokenExp = 0; try { localStorage.removeItem('mf_token'); } catch (e) {}
  }

  /* ================= HTTP ================= */
  class AuthError extends Error { constructor() { super('Tenés que volver a entrar con Google'); this.auth = true; } }

  async function req(method, url, body) {
    if (!logueado()) throw new AuthError();
    const r = await fetch(url, {
      method: method,
      headers: Object.assign({ Authorization: 'Bearer ' + token }, body ? { 'Content-Type': 'application/json' } : {}),
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.status === 401) { token = null; throw new AuthError(); }
    if (!r.ok) {
      let msg = 'Error ' + r.status;
      try { const j = await r.json(); msg = (j.error && j.error.message) || msg; } catch (e) {}
      if (r.status === 403) msg = 'Tu cuenta no tiene permiso sobre la planilla (' + msg + ')';
      throw new Error(msg);
    }
    return r.status === 204 ? {} : r.json();
  }
  const sid = () => CONFIG.SPREADSHEET_ID;
  const enc = (r) => encodeURIComponent(r);
  async function getValues(range) {
    const j = await req('GET', BASE + sid() + '/values/' + enc(range) + '?valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
    return j.values || [];
  }
  async function batchGet(ranges) {
    const q = ranges.map(r => 'ranges=' + enc(r)).join('&');
    const j = await req('GET', BASE + sid() + '/values:batchGet?' + q + '&valueRenderOption=UNFORMATTED_VALUE&dateTimeRenderOption=SERIAL_NUMBER');
    return (j.valueRanges || []).map(v => v.values || []);
  }
  function setValues(range, values, userEntered) {
    return req('PUT', BASE + sid() + '/values/' + enc(range) + '?valueInputOption=' + (userEntered ? 'USER_ENTERED' : 'RAW'), { values: values });
  }
  function setMany(data) { // data: [{range, values}]
    return req('POST', BASE + sid() + '/values:batchUpdate', { valueInputOption: 'RAW', data: data });
  }
  function clearRange(range) { return req('POST', BASE + sid() + '/values/' + enc(range) + ':clear', {}); }
  function batchUpdate(requests) { return req('POST', BASE + sid() + ':batchUpdate', { requests: requests }); }

  let _meta = null;
  async function hojas(forzar) {
    if (_meta && !forzar) return _meta;
    const j = await req('GET', BASE + sid() + '?fields=sheets.properties(sheetId,title,index)');
    _meta = {};
    (j.sheets || []).forEach(s => { _meta[s.properties.title] = s.properties.sheetId; });
    return _meta;
  }
  async function sheetId(nombre) {
    let m = await hojas();
    if (m[nombre] === undefined) m = await hojas(true);
    if (m[nombre] === undefined) throw new Error('No encuentro la hoja "' + nombre + '"');
    return m[nombre];
  }

  /* ================= UTILIDADES ================= */
  const EPOCH = Date.UTC(1899, 11, 30);
  function serialDe(y, m, d) { return (Date.UTC(y, m, d) - EPOCH) / 86400000; }
  function serialISO(iso) { const p = iso.split('-').map(Number); return serialDe(p[0], p[1] - 1, p[2]); }
  function serialAhora() {
    const d = new Date();
    return serialDe(d.getFullYear(), d.getMonth(), d.getDate()) + (d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds()) / 86400;
  }
  function pad(n) { return ('0' + n).slice(-2); }
  function fechaISO(v) {
    if (typeof v === 'number' && v > 0) {
      const d = new Date(EPOCH + Math.floor(v) * 86400000);
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    const m = String(v || '').match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? m[3] + '-' + pad(m[2]) + '-' + pad(m[1]) : null;
  }
  function num(v) {
    if (typeof v === 'number') return v;
    if (v === '' || v === null || v === undefined || typeof v === 'boolean') return 0;
    let s = String(v).replace(/[^\d,.\-]/g, '');
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
    const n = parseFloat(s); return isNaN(n) ? 0 : n;
  }
  function norm(s) { return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '); }
  function col(n) { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; }
  const celda = (v, f, c) => (v[f - 1] || [])[c - 1];
  function q(h) { return "'" + h + "'!"; }

  /** Ubica las filas de la tabla "mes a mes" por las etiquetas de las columnas P y Q */
  function estructura(v, nombre) {
    const e = { fijos: [], vars: {}, cats: [], ultima: v.length };
    let sec = '';
    for (let i = 0; i < v.length; i++) {
      const a = String(celda(v, i + 1, COL_CAT) || '').trim(), fila = i + 1;
      if (a === 'INGRESOS') e.sueldo = fila;
      else if (a === 'OTROS INGRESOS') e.otros = fila;
      else if (a === 'GASTOS FIJOS') sec = 'F';
      else if (a === 'TOTAL FIJOS') { e.totalFijos = fila; sec = ''; }
      else if (a === 'GASTOS VARIABLES') sec = 'V';
      else if (a === 'TOTAL VARIABLES') { e.totalVar = fila; sec = ''; }
      else if (a === 'GASTADO') e.gastado = fila;
      else if (a === 'RESTANTE') e.restante = fila;
      else if (a === 'DISPONIBLE HOY') e.disponible = fila;
      else if (a === 'SALDO REAL') e.saldo = fila;
      else if (a === 'DIFERENCIA') e.diferencia = fila;
      else if (sec === 'F') e.fijos.push(fila);
      else if (sec === 'V' && a) { e.vars[a] = fila; e.cats.push(a); }
    }
    e.separador = e.totalFijos - 1;
    e.fijos = e.fijos.filter(f => f !== e.separador);
    if (!e.sueldo || !e.totalFijos || !e.totalVar || !e.gastado || !e.saldo) throw new Error('La hoja ' + nombre + ' no tiene el formato esperado');
    return e;
  }
  async function leerAnio(anio) {
    const v = await getValues(q(anio) + 'A1:AQ250');
    return { v: v, e: estructura(v, String(anio)) };
  }

  /* ================= LECTURA ================= */
  async function getInit() {
    const m = await hojas(true);
    const anios = Object.keys(m).filter(n => /^\d{4}$/.test(n)).map(Number).sort();
    const hoy = new Date();
    let anio = hoy.getFullYear(), mes = hoy.getMonth();
    if (anios.indexOf(anio) < 0) { anio = anios[anios.length - 1]; mes = 0; }
    return { anios: anios, anio: anio, mes: mes, meses: MESES };
  }

  async function getResumen(anio) {
    anio = Number(anio);
    const [v, g, ing] = await batchGet([q(anio) + 'A1:AQ250', q(HOJA_GASTOS) + 'A2:G', q(HOJA_INGRESOS) + 'A2:D']);
    const e = estructura(v, String(anio));
    const val = (f, m) => num(celda(v, f, COL_ENERO + m));

    const movs = [];
    g.forEach(function (r, i) {
      const cat = String(r[1] || '').trim(); if (!cat) return;
      const f = fechaISO(r[4]); if (!f || Number(f.slice(0, 4)) !== anio) return;
      movs.push({ fila: i + 2, cat: cat, monto: num(r[2]), desc: String(r[3] || ''), fecha: f, mes: Number(f.slice(5, 7)) - 1, noSuma: r[6] === true });
    });
    const ingresos = [];
    ing.forEach(function (r, i) {
      const f = fechaISO(r[0]); if (!f || Number(f.slice(0, 4)) !== anio) return;
      ingresos.push({ fila: i + 2, fecha: f, mes: Number(f.slice(5, 7)) - 1, concepto: String(r[1] || ''), monto: num(r[2]) });
    });

    const meses = [];
    for (let m = 0; m < 12; m++) {
      const fijos = [], porCat = {};
      e.cats.forEach(c => { porCat[c] = { fijo: 0, var: val(e.vars[c], m) }; });
      e.fijos.forEach(function (fila) {
        const cat = String(celda(v, fila, COL_CAT) || '').trim(), nombre = String(celda(v, fila, COL_CONCEPTO) || '').trim();
        const monto = val(fila, m);
        if ((!cat && !nombre) || !monto) return;
        fijos.push({ cat: cat, nombre: nombre, monto: monto, fila: fila, pagado: celda(v, fila, COL_PAGO_ENERO + m) === true, anterior: m > 0 ? val(fila, m - 1) : 0 });
        if (porCat[cat]) porCat[cat].fijo += monto;
      });
      const info = { mes: m, sueldo: val(e.sueldo, m), otros: e.otros ? val(e.otros, m) : 0, gastado: val(e.gastado, m),
        restanteReal: val(e.saldo, m), fijosTotal: val(e.totalFijos, m), variablesTotal: val(e.totalVar, m), porCat: porCat, fijos: fijos };
      const hay = movs.some(x => x.mes === m);
      meses.push(info.sueldo || info.otros || info.gastado || hay ? info : null);
    }
    return { anio: anio, categorias: e.cats, meses: meses, movs: movs, ingresos: ingresos };
  }

  /* ================= TARJETAS ================= */
  // Todas las filas TARJETAS del registro (todos los años), para la pantalla Tarjetas
  async function getTarjetas() {
    const g = await getValues(q(HOJA_GASTOS) + 'A2:G');
    const out = [];
    g.forEach(function (r, i) {
      if (String(r[1] || '').trim().toUpperCase() !== 'TARJETAS') return;
      const f = fechaISO(r[4]); if (!f) return;
      out.push({ fila: i + 2, monto: num(r[2]), desc: String(r[3] || ''), fecha: f, noSuma: r[6] === true, ts: typeof r[0] === 'number' ? r[0] : 0 });
    });
    return out;
  }

  /* ================= GASTOS ================= */
  // Agrega filas arriba de todo en "Gastos" (lo más nuevo primero), dentro de la tabla
  async function agregarFilas(filas) {
    filas = filas.slice().sort((a, b) => b[4] - a[4]);
    const n = filas.length, id = await sheetId(HOJA_GASTOS);
    await batchUpdate([{ insertDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: 1, endIndex: 1 + n }, inheritFromBefore: false } }]);
    await setValues(q(HOJA_GASTOS) + 'A2:G' + (1 + n), filas.map(function (f) {
      const mes = MESES[Number(fechaISO(f[4]).slice(5, 7)) - 1].toLowerCase();
      return [f[0], f[1], f[2], f[3], f[4], mes, !!f[5]];
    }));
  }

  async function addGasto(p) {
    const monto = num(p.monto);
    if (!p.cat || !monto) throw new Error('Falta categoría o monto');
    await agregarFilas([[serialAhora(), p.cat, monto, String(p.desc || '').trim(), serialISO(p.fecha), !!p.noSuma]]);
    return { ok: true };
  }

  function planCuotas(monto, modo, n, desde, anio, mes, dia) {
    const valor = modo === 'total' ? Math.round(monto / n * 100) / 100 : monto;
    const out = [];
    for (let k = 0; k <= n - desde; k++) {
      const d = new Date(anio, mes + k, 1);
      const ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
      let m = valor;
      if (modo === 'total' && desde + k === n) m = Math.round((monto - valor * (n - 1)) * 100) / 100;
      out.push({ numero: desde + k, monto: m, anio: d.getFullYear(), serial: serialDe(d.getFullYear(), d.getMonth(), Math.min(dia, ult)) });
    }
    return out;
  }
  async function addCuotas(p) {
    const n = Math.max(1, Math.floor(Number(p.n)));
    const desde = Math.min(n, Math.max(1, Math.floor(Number(p.desde) || 1)));
    const monto = num(p.monto);
    if (!monto) throw new Error('Falta el monto');
    const plan = planCuotas(monto, p.modo, n, desde, Number(p.anio), Number(p.mes), Number(p.dia) || 1);
    const pref = [p.tarjeta, p.desc].map(s => String(s || '').trim()).filter(String).join(' - ');
    const ts = serialAhora();
    await agregarFilas(plan.map(c => [ts, p.cat || 'TARJETAS', c.monto, (pref ? pref + ' - ' : '') + 'Cuota ' + c.numero + '/' + n, c.serial]));
    const anios = {}; plan.forEach(c => { anios[c.anio] = 1; });
    return { ok: true, cantidad: plan.length, anios: Object.keys(anios).map(Number) };
  }

  async function deleteMov(p) {
    const r = (await getValues(q(HOJA_GASTOS) + 'A' + p.fila + ':E' + p.fila))[0] || [];
    if (String(r[1]).trim() !== p.cat || Math.abs(num(r[2]) - p.monto) > 0.009 || String(r[3]) !== p.desc) {
      throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    }
    const id = await sheetId(HOJA_GASTOS);
    await batchUpdate([{ deleteDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: p.fila - 1, endIndex: p.fila } } }]);
    return { ok: true };
  }

  async function updateMov(p) {
    const r = (await getValues(q(HOJA_GASTOS) + 'A' + p.fila + ':E' + p.fila))[0] || [];
    if (String(r[1]).trim() !== p.cat || Math.abs(num(r[2]) - p.monto) > 0.009 || String(r[3]) !== p.desc) {
      throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    }
    const monto = num(p.nuevo.monto);
    if (!p.nuevo.cat || !monto) throw new Error('Falta categoría o monto');
    const mes = MESES[Number(p.nuevo.fecha.slice(5, 7)) - 1].toLowerCase();
    await setValues(q(HOJA_GASTOS) + 'B' + p.fila + ':F' + p.fila,
      [[p.nuevo.cat, monto, String(p.nuevo.desc || '').trim(), serialISO(p.nuevo.fecha), mes]]);
    return { ok: true };
  }

  /* ================= METAS DE AHORRO ================= */
  // Hoja "Metas": A nombre · B objetivo · C moneda (ARS/USD) · D fecha meta · E aporte mensual previsto · F creada
  // Hoja "Aportes": A fecha · B meta · C pesos · D dólares · E cotización
  // Cada aporte también se registra en "Gastos" como AHORRO (la plata apartada no queda disponible).
  const HOJA_METAS = 'Metas', HOJA_APORTES = 'Aportes';
  async function asegurarHojasMetas() {
    const m = await hojas(true), req = [];
    if (m[HOJA_METAS] === undefined) req.push({ addSheet: { properties: { title: HOJA_METAS } } });
    if (m[HOJA_APORTES] === undefined) req.push({ addSheet: { properties: { title: HOJA_APORTES } } });
    if (!req.length) return;
    await batchUpdate(req); _meta = null;
    const data = [];
    if (m[HOJA_METAS] === undefined) data.push({ range: q(HOJA_METAS) + 'A1:F1', values: [['META', 'OBJETIVO', 'MONEDA', 'FECHA META', 'APORTE MENSUAL', 'CREADA']] });
    if (m[HOJA_APORTES] === undefined) data.push({ range: q(HOJA_APORTES) + 'A1:E1', values: [['FECHA', 'META', 'PESOS', 'DÓLARES', 'COTIZACIÓN']] });
    await setMany(data);
  }
  async function getMetas() {
    const m = await hojas();
    if (m[HOJA_METAS] === undefined) return { metas: [], aportes: [] };
    const [mv, av] = await batchGet([q(HOJA_METAS) + 'A2:F', q(HOJA_APORTES) + 'A2:E']);
    const metas = [], aportes = [];
    mv.forEach(function (r, i) {
      const nombre = String(r[0] || '').trim(); if (!nombre) return;
      metas.push({ fila: i + 2, nombre: nombre, objetivo: num(r[1]), moneda: String(r[2] || 'ARS').toUpperCase() === 'USD' ? 'USD' : 'ARS',
        fecha: fechaISO(r[3]) || '', mensual: num(r[4]) });
    });
    av.forEach(function (r, i) {
      const f = fechaISO(r[0]); if (!f || !r[1]) return;
      aportes.push({ fila: i + 2, fecha: f, meta: String(r[1]).trim(), pesos: num(r[2]), usd: num(r[3]) });
    });
    return { metas: metas, aportes: aportes };
  }
  async function guardarMeta(p) {
    await asegurarHojasMetas();
    const fila = [String(p.nombre || '').trim(), num(p.objetivo), p.moneda === 'USD' ? 'USD' : 'ARS', p.fecha ? serialISO(p.fecha) : '', num(p.mensual) || '', serialAhora()];
    if (!fila[0] || !fila[1]) throw new Error('Falta el nombre o el objetivo');
    if (p.fila) {
      const r = (await getValues(q(HOJA_METAS) + 'A' + p.fila + ':A' + p.fila))[0] || [];
      if (String(r[0] || '').trim() !== p.nombreOriginal) throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
      await setValues(q(HOJA_METAS) + 'A' + p.fila + ':E' + p.fila, [fila.slice(0, 5)]);
      if (p.nombreOriginal !== fila[0]) { // renombrar también en los aportes
        const av = await getValues(q(HOJA_APORTES) + 'B2:B');
        const data = [];
        av.forEach((r, i) => { if (String(r[0] || '').trim() === p.nombreOriginal) data.push({ range: q(HOJA_APORTES) + 'B' + (i + 2), values: [[fila[0]]] }); });
        if (data.length) await setMany(data);
      }
    } else {
      await req('POST', BASE + sid() + '/values/' + enc(q(HOJA_METAS) + 'A1:F1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: [fila] });
    }
    return { ok: true };
  }
  async function borrarMeta(p) {
    const r = (await getValues(q(HOJA_METAS) + 'A' + p.fila + ':A' + p.fila))[0] || [];
    if (String(r[0] || '').trim() !== p.nombre) throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    const id = await sheetId(HOJA_METAS);
    await batchUpdate([{ deleteDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: p.fila - 1, endIndex: p.fila } } }]);
    return { ok: true };
  }
  async function addAporte(p) {
    await asegurarHojasMetas();
    const signo = p.retiro ? -1 : 1, pesos = num(p.pesos) * signo, usd = num(p.usd) * signo;
    if (!pesos && !usd) throw new Error('Falta el monto');
    const s = serialISO(p.fecha), cot = usd && pesos ? Math.abs(pesos / usd) : '';
    await req('POST', BASE + sid() + '/values/' + enc(q(HOJA_APORTES) + 'A1:E1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
      { values: [[s, p.meta, pesos || '', usd || '', cot]] });
    if (pesos) await agregarFilas([[serialAhora(), 'AHORRO', pesos, (p.retiro ? 'Retiro de ahorro: ' : 'Ahorro: ') + p.meta, s]]);
    return { ok: true };
  }

  /* ================= DÍA A DÍA: plan y configuración ================= */
  // Hoja "Plan": A fecha · B concepto · C monto (+ entra / − sale) · D hecho
  // Hoja "Config": A clave · B valor (dia_cobro, super_mensual)
  async function asegurarHoja(nombre, encabezado) {
    const m = await hojas(true);
    if (m[nombre] !== undefined) return;
    await batchUpdate([{ addSheet: { properties: { title: nombre } } }]); _meta = null;
    await setValues(q(nombre) + 'A1:' + col(encabezado.length) + '1', [encabezado]);
  }
  async function getPlan() {
    const m = await hojas();
    const out = { config: {}, plan: [] };
    const rangos = [];
    if (m['Config'] !== undefined) rangos.push(q('Config') + 'A2:B');
    if (m['Plan'] !== undefined) rangos.push(q('Plan') + 'A2:D');
    if (!rangos.length) return out;
    const res = await batchGet(rangos); let k = 0;
    if (m['Config'] !== undefined) { res[k++].forEach(r => { if (r[0]) out.config[String(r[0]).trim()] = r[1]; }); }
    if (m['Plan'] !== undefined) {
      res[k++].forEach(function (r, i) {
        const f = fechaISO(r[0]); if (!f || !r[1]) return;
        out.plan.push({ fila: i + 2, fecha: f, concepto: String(r[1]), monto: num(r[2]), hecho: r[3] === true });
      });
    }
    return out;
  }
  async function guardarConfig(p) {
    await asegurarHoja('Config', ['CLAVE', 'VALOR']);
    const v = await getValues(q('Config') + 'A2:B');
    const filas = v.map(r => [r[0], r[1]]);
    Object.keys(p).forEach(k => {
      const i = filas.findIndex(r => String(r[0]).trim() === k);
      if (i >= 0) filas[i][1] = p[k]; else filas.push([k, p[k]]);
    });
    await setValues(q('Config') + 'A2:B' + (filas.length + 1), filas);
    return { ok: true };
  }
  async function guardarPlan(p) {
    await asegurarHoja('Plan', ['FECHA', 'CONCEPTO', 'MONTO (+ entra / − sale)', 'HECHO']);
    const fila = [serialISO(p.fecha), String(p.concepto || '').trim(), num(p.monto), !!p.hecho];
    if (!fila[1] || !fila[2]) throw new Error('Falta concepto o monto');
    if (p.fila) {
      const r = (await getValues(q('Plan') + 'B' + p.fila + ':B' + p.fila))[0] || [];
      if (String(r[0] || '') !== p.conceptoOriginal) throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
      await setValues(q('Plan') + 'A' + p.fila + ':D' + p.fila, [fila]);
    } else {
      await req('POST', BASE + sid() + '/values/' + enc(q('Plan') + 'A1:D1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS', { values: [fila] });
    }
    return { ok: true };
  }
  async function borrarPlan(p) {
    const r = (await getValues(q('Plan') + 'B' + p.fila + ':B' + p.fila))[0] || [];
    if (String(r[0] || '') !== p.concepto) throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    const id = await sheetId('Plan');
    await batchUpdate([{ deleteDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: p.fila - 1, endIndex: p.fila } } }]);
    return { ok: true };
  }

  /* ================= EFECTIVO ================= */
  // Hoja "Efectivo": A fecha · B concepto · C monto (+ entra al bolsillo / − sale del bolsillo)
  // Los gastos pagados en efectivo van a Gastos con "[Efectivo]" al principio del detalle.
  async function getEfectivo() {
    const m = await hojas();
    if (m['Efectivo'] === undefined) return { movs: [] };
    const v = await getValues(q('Efectivo') + 'A2:C');
    const movs = [];
    v.forEach(function (r, i) { const f = fechaISO(r[0]); if (!f || !r[1]) return; movs.push({ fila: i + 2, fecha: f, concepto: String(r[1]), monto: num(r[2]) }); });
    return { movs: movs };
  }
  async function addEfectivo(p) {
    await asegurarHoja('Efectivo', ['FECHA', 'CONCEPTO', 'MONTO (+ entra / − sale)']);
    const monto = num(p.monto); if (!monto) throw new Error('Falta el monto');
    await req('POST', BASE + sid() + '/values/' + enc(q('Efectivo') + 'A1:C1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
      { values: [[serialISO(p.fecha), String(p.concepto || '').trim(), monto]] });
    return { ok: true };
  }

  /* ================= INGRESOS ================= */
  async function addIngreso(p) {
    const monto = num(p.monto);
    if (!monto) throw new Error('Falta el monto');
    const s = serialISO(p.fecha), mm = Number(p.fecha.slice(5, 7)) - 1;
    await req('POST', BASE + sid() + '/values/' + enc(q(HOJA_INGRESOS) + 'A1:D1') + ':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',
      { values: [[s, String(p.concepto || 'Otro').trim(), monto, MESES[mm].toLowerCase() + ' ' + p.fecha.slice(0, 4)]] });
    return { ok: true };
  }
  async function deleteIngreso(p) {
    const r = (await getValues(q(HOJA_INGRESOS) + 'A' + p.fila + ':C' + p.fila))[0] || [];
    if (String(r[1]) !== p.concepto || Math.abs(num(r[2]) - p.monto) > 0.009) throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    const id = await sheetId(HOJA_INGRESOS);
    await batchUpdate([{ deleteDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: p.fila - 1, endIndex: p.fila } } }]);
    return { ok: true };
  }

  /* ================= FIJOS, PAGOS Y SUELDO ================= */
  async function aplicarFijo(anio, p, desdeMes, nombre, monto, usarFila) {
    let { v, e } = await leerAnio(anio);
    const hoja = String(anio);
    let fila = -1;
    const buscado = norm(p.nombreOriginal || nombre);
    if (usarFila && p.fila && e.fijos.indexOf(Number(p.fila)) >= 0 &&
      String(celda(v, p.fila, COL_CAT) || '').trim() === p.cat && norm(celda(v, p.fila, COL_CONCEPTO)) === norm(p.nombreOriginal)) fila = Number(p.fila);
    if (fila < 0 && buscado) e.fijos.forEach(f => { if (fila < 0 && String(celda(v, f, COL_CAT) || '').trim() === p.cat && norm(celda(v, f, COL_CONCEPTO)) === buscado) fila = f; });
    const nMeses = p.soloMes ? 1 : 12 - desdeMes;   // solo este mes, o desde este mes hasta diciembre
    const rangoMeses = f => q(hoja) + col(COL_ENERO + desdeMes) + f + ':' + col(COL_ENERO + desdeMes + nMeses - 1) + f;
    if (p.accion === 'remove') { if (fila > 0) await clearRange(rangoMeses(fila)); return; }
    if (fila < 0) {
      const deCat = e.fijos.filter(f => String(celda(v, f, COL_CAT) || '').trim() === p.cat);
      fila = deCat.length ? deCat[deCat.length - 1] + 1 : e.separador;
      const id = await sheetId(hoja);
      await batchUpdate([
        { insertDimension: { range: { sheetId: id, dimension: 'ROWS', startIndex: fila - 1, endIndex: fila }, inheritFromBefore: true } },
        { setDataValidation: { range: { sheetId: id, startRowIndex: fila - 1, endRowIndex: fila, startColumnIndex: COL_PAGO_ENERO - 1, endColumnIndex: COL_PAGO_ENERO + 11 }, rule: { condition: { type: 'BOOLEAN' }, strict: true } } },
      ]);
      await setValues(q(hoja) + 'P' + fila + ':AD' + fila,
        [[p.cat, nombre, '', '', '', '', '', '', '', '', '', '', '', '', '=SUM(R' + fila + ':AC' + fila + ')']], true);
      await setValues(q(hoja) + 'AF' + fila + ':AQ' + fila, [Array(12).fill(false)]);
    } else if (nombre) {
      await setValues(q(hoja) + 'Q' + fila, [[nombre]]);
    }
    await setValues(rangoMeses(fila), [Array(nMeses).fill(monto)]);
  }
  async function guardarFijo(p) {
    const anio = Number(p.anio), nombre = String(p.nombre || '').trim(), monto = num(p.monto);
    await aplicarFijo(anio, p, Number(p.mes), nombre, monto, true);
    let cambiados = p.soloMes ? 1 : 12 - Number(p.mes);
    if (!p.soloMes && p.seguirAnioSiguiente && (await hojas(true))[String(anio + 1)] !== undefined) { await aplicarFijo(anio + 1, p, 0, nombre, monto, false); cambiados += 12; }
    return { ok: true, cambiados: cambiados, sinLugar: [] };
  }

  async function marcarPago(p) {
    const hoja = String(p.anio), m = Number(p.mes), fila = Number(p.fila);
    const { v, e } = await leerAnio(p.anio);
    if (e.fijos.indexOf(fila) < 0 || String(celda(v, fila, COL_CAT) || '').trim() !== p.cat || norm(celda(v, fila, COL_CONCEPTO)) !== norm(p.nombre)) {
      throw new Error('La planilla cambió. Actualizá y probá de nuevo.');
    }
    const data = [];
    if (p.pagado && p.montoPagado !== undefined && p.montoPagado !== null && p.montoPagado !== '') {
      const nuevo = num(p.montoPagado), previsto = num(celda(v, fila, COL_ENERO + m));
      if (Math.abs(nuevo - previsto) > 0.009) {
        const n = p.aplicar === 'desde' ? 12 - m : 1;
        data.push({ range: q(hoja) + col(COL_ENERO + m) + fila + ':' + col(COL_ENERO + m + n - 1) + fila, values: [Array(n).fill(nuevo)] });
      }
    }
    data.push({ range: q(hoja) + col(COL_PAGO_ENERO + m) + fila, values: [[!!p.pagado]] });
    await setMany(data);
    return { ok: true };
  }

  async function guardarSueldo(p) {
    const { e } = await leerAnio(p.anio);
    const m = Number(p.mes), n = p.siguientes ? 12 - m : 1;
    await setValues(q(p.anio) + col(COL_ENERO + m) + e.sueldo + ':' + col(COL_ENERO + m + n - 1) + e.sueldo, [Array(n).fill(num(p.monto))]);
    return { ok: true };
  }
  async function guardarRestanteReal(p) {
    const { e } = await leerAnio(p.anio);
    const rango = q(p.anio) + col(COL_ENERO + Number(p.mes)) + e.saldo;
    const v = num(p.monto);
    if (v === 0) await clearRange(rango); else await setValues(rango, [[v]]);
    return { ok: true };
  }

  /* ================= AÑO NUEVO ================= */
  async function prepararAnio(anio) {
    anio = Number(anio);
    const m = await hojas(true);
    if (m[String(anio)] !== undefined) throw new Error('El año ' + anio + ' ya existe');
    if (m[String(anio - 1)] === undefined) throw new Error('No encuentro la hoja ' + (anio - 1));
    const r = await batchUpdate([{ duplicateSheet: { sourceSheetId: m[String(anio - 1)], insertSheetIndex: 0, newSheetName: String(anio) } }]);
    const nuevoId = r.replies[0].duplicateSheet.properties.sheetId;
    _meta = null;
    const hoja = String(anio);
    let { v, e } = await leerAnio(anio);
    const dic = COL_ENERO + 11;
    // quitar fijos que en diciembre ya no estaban (de abajo hacia arriba)
    const borrar = e.fijos.filter(f => !num(celda(v, f, dic))).sort((a, b) => b - a);
    if (borrar.length && borrar.length < e.fijos.length) {
      await batchUpdate(borrar.map(f => ({ deleteDimension: { range: { sheetId: nuevoId, dimension: 'ROWS', startIndex: f - 1, endIndex: f } } })));
      ({ v, e } = await leerAnio(anio));
    }
    const data = [
      { range: q(hoja) + 'E2', values: [[anio]] },
      { range: q(hoja) + 'B2', values: [['Mes actual']] },
      { range: q(hoja) + 'P3', values: [['MES A MES ' + anio]] },
      { range: q(hoja) + 'R' + e.sueldo + ':AC' + e.sueldo, values: [Array(12).fill(num(celda(v, e.sueldo, dic)) || '')] },
      { range: q(hoja) + 'R' + e.saldo + ':AC' + e.saldo, values: [Array(12).fill('')] },
    ];
    e.fijos.forEach(f => {
      const vd = num(celda(v, f, dic));
      if (!vd) return;
      data.push({ range: q(hoja) + 'R' + f + ':AC' + f, values: [Array(12).fill(vd)] });
      data.push({ range: q(hoja) + 'AF' + f + ':AQ' + f, values: [Array(12).fill(false)] });
    });
    await setMany(data);
    await clearRange(q(hoja) + 'R' + e.saldo + ':AC' + e.saldo);
    return { ok: true, anio: anio };
  }

  window.Finanzas = {
    login, redireccion, errorRedir: () => errorRedir, logout, logueado, initAuth,
    api: { getInit, getResumen, getTarjetas, addGasto, addCuotas, deleteMov, updateMov, addIngreso, deleteIngreso, getMetas, guardarMeta, borrarMeta, addAporte, getPlan, guardarConfig, guardarPlan, borrarPlan, getEfectivo, addEfectivo, guardarFijo, marcarPago, guardarSueldo, guardarRestanteReal, prepararAnio },
    _internos: { estructura, fechaISO, serialISO, serialDe, num, planCuotas, col },
  };
})();
