/* ubicaciones.js — memoria de ubicaciones de clientes y orden de la ruta para Portal Entregas (GestiEntrega). 2026-12-31.
   Pedido: «que queden automáticamente grabadas las localizaciones de las entregas … para hacer una hoja de ruta automáticamente».
   Va después de comun.js. Expone window.GEU. Lo usan chofer.html y admin.html (hoja-ruta.js).

   DATOS: Firestore del TMS (sesión de la Torre), hojaruta/datos/ubic_clientes/preventa = { porCliente: { "<clientId>": "<JSON>" }, at }
     JSON = { c: código, ev: [{a: lat, o: lng, p: precisión m, f: "AAAA-MM-DD"}], m: {a, o, por, en} }   (m = marcada a mano, manda)
     Va como texto para no superar el límite de índices por documento. Con ?prueba=1 se usa el documento preventa_prueba.
   Mismas reglas que Ecommerce: GPS peor que 60 m no enseña; marcar a otro cliente hace menos de 2 min (en tanda) no enseña;
   dos días a menos de 150 m = confirmada («verde»); uno solo = probable («amarillo»). */
(function (raiz) {
  "use strict";
  var PRECISION_MAX_M = 60, TANDA_SEG = 120, ACUERDO_M = 150, LEJOS_M = 300, MAX_EVIDENCIAS = 6;
  var ETA_KMH = 20.5, ETA_PARADA_MIN = 3;                       // calibrado en Ecommerce con 30 días de LoJack
  var DEPOSITO_DEF = { lat: -26.8107373, lng: -65.1655042 };    // el mismo de Ecommerce (meta/deposito)

  // ---------- Cálculo (sin red, con pruebas en ubicaciones.test.js) ----------
  function esNum(v) { return typeof v === "number" && isFinite(v); }
  function metros(a, b) {
    var r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
    var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.pow(Math.sin(dLng / 2), 2);
    return 12742000 * Math.asin(Math.sqrt(h));
  }
  function mediana(xs) { var s = xs.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }
  function punto(e) { return { lat: e.a, lng: e.o }; }
  function fechaLocal(iso) { var d = new Date(new Date(iso).getTime() - 3 * 3600e3); return isNaN(d) ? "" : d.toISOString().slice(0, 10); }   // Argentina UTC-3

  /** Ficha guardada → { lat, lng, estado: "manual"|"verde"|"amarillo", dias } o null si no se sabe. */
  function resolver(ficha) {
    if (!ficha) return null;
    if (ficha.m && esNum(ficha.m.a) && esNum(ficha.m.o)) return { lat: ficha.m.a, lng: ficha.m.o, estado: "manual", dias: 0 };
    var ev = (ficha.ev || []).filter(function (e) { return esNum(e.a) && esNum(e.o); });
    if (!ev.length) return null;
    var mejor = [];
    ev.forEach(function (e) {
      var g = ev.filter(function (x) { return metros(punto(e), punto(x)) <= ACUERDO_M; });
      // a igual cantidad de días gana el grupo más nuevo (el cliente se pudo mudar)
      if (g.length > mejor.length || (g.length === mejor.length && ultima(g) > ultima(mejor))) mejor = g;
    });
    return { lat: mediana(mejor.map(function (e) { return e.a; })), lng: mediana(mejor.map(function (e) { return e.o; })), estado: mejor.length >= 2 ? "verde" : "amarillo", dias: mejor.length };
  }
  function ultima(g) { return g.reduce(function (m, e) { return e.f > m ? e.f : m; }, ""); }

  /** Suma evidencia (una por día: la primera de ese día queda) y devuelve una ficha NUEVA. */
  function sumarEvidencia(ficha, nuevas, codigo) {
    var ev = ((ficha && ficha.ev) || []).slice();
    nuevas.forEach(function (n) { if (!ev.some(function (e) { return e.f === n.f; })) ev.push(n); });
    ev.sort(function (x, y) { return x.f < y.f ? -1 : 1; });
    return Object.assign({}, ficha || {}, { ev: ev.slice(-MAX_EVIDENCIAS) }, codigo ? { c: codigo } : {});
  }
  function quitarEvidencia(ficha, fecha) { return Object.assign({}, ficha, { ev: ((ficha && ficha.ev) || []).filter(function (e) { return e.f !== fecha; }) }); }
  function evidencia(lat, lng, prec, fecha) { return { a: +Number(lat).toFixed(6), o: +Number(lng).toFixed(6), p: prec == null ? null : Math.round(prec), f: fecha }; }
  function sirve(loc) { return !!loc && esNum(loc.latitude) && esNum(loc.longitude) && (loc.accuracyMeters == null || loc.accuracyMeters <= PRECISION_MAX_M); }

  /** Historial de facturas entregadas → { clientId: [evidencias] }. Una visita por cliente y día, sin las marcadas en tanda. */
  function aprenderDeFacturas(facturas) {
    var vis = {};
    facturas.forEach(function (f) {
      if (f.status !== "delivered" || !f.deliveredAt || f.clientId == null) return;
      var dia = fechaLocal(f.deliveredAt), k = f.clientId + "|" + dia, t = new Date(f.deliveredAt).getTime();
      if (!dia || !isFinite(t)) return;
      if (!vis[k] || t < vis[k].t) vis[k] = { c: f.clientId, dr: f.driverId, dia: dia, t: t, loc: { latitude: f.deliveredLatitude, longitude: f.deliveredLongitude, accuracyMeters: f.deliveredAccuracyMeters } };
    });
    var todas = Object.keys(vis).map(function (k) { return vis[k]; }), porDia = {}, out = {};
    todas.forEach(function (v) { var k = v.dr + "|" + v.dia; (porDia[k] = porDia[k] || []).push(v); });
    var enTanda = 0;
    todas.forEach(function (v) {
      if (!sirve(v.loc)) return;
      if (porDia[v.dr + "|" + v.dia].some(function (o) { return o.c !== v.c && Math.abs(o.t - v.t) < TANDA_SEG * 1000; })) { enTanda++; return; }
      (out[v.c] = out[v.c] || []).push(evidencia(v.loc.latitude, v.loc.longitude, v.loc.accuracyMeters, v.dia));
    });
    return { porCliente: out, visitas: todas.length, enTanda: enTanda };
  }

  function largo(origen, orden, volver) {
    var t = 0, p = origen;
    orden.forEach(function (c) { if (p) t += metros(p, c); p = c; });
    if (volver && origen && orden.length) t += metros(p, origen);
    return t;
  }
  /** Orden más corto en línea recta: vecino más cercano + 2-opt. paradas: [{id, lat, lng}] → arreglo nuevo. */
  function ordenar(origen, paradas, volver) {
    var resto = paradas.slice(), orden = [], p = origen || resto[0];
    while (resto.length) {
      var m = 0; for (var i = 1; i < resto.length; i++) if (metros(p, resto[i]) < metros(p, resto[m])) m = i;
      p = resto.splice(m, 1)[0]; orden.push(p);
    }
    var mejor = largo(origen, orden, volver), sigue = true;
    for (var v = 0; sigue && v < 40; v++) {
      sigue = false;
      for (var a = 0; a < orden.length - 1; a++) for (var b = a + 1; b < orden.length; b++) {
        var cand = orden.slice(0, a).concat(orden.slice(a, b + 1).reverse(), orden.slice(b + 1)), l = largo(origen, cand, volver);
        if (l + 1e-6 < mejor) { orden = cand; mejor = l; sigue = true; }
      }
    }
    return orden;
  }
  /** ids de clientes → orden automático: primero los que tienen ubicación (recorrido más corto), al final los que no. */
  function ordenAutomatico(origen, ids, ubic, volver) {
    var con = [], sin = [];
    ids.forEach(function (id) { var u = ubic(id); if (u) con.push({ id: id, lat: u.lat, lng: u.lng }); else sin.push(id); });
    var o = ordenar(origen, con, volver);
    return { orden: o.map(function (x) { return x.id; }).concat(sin), km: largo(origen, o, volver) / 1000, ubicados: con.length, sinUbicacion: sin.length };
  }
  /** Aplica un orden guardado a los ids de hoy: los que no figuran van al final, sin perder ninguno. */
  function aplicarOrden(guardado, ids) {
    var estan = (guardado || []).filter(function (id, i, a) { return ids.indexOf(id) >= 0 && a.indexOf(id) === i; });
    return estan.concat(ids.filter(function (id) { return estan.indexOf(id) < 0; }));
  }
  /** Hora estimada de llegada por parada: { id: ms }. */
  function etas(origen, paradas, ahoraMs) {
    var out = {}, t = ahoraMs, p = origen;
    if (!origen) return out;
    paradas.forEach(function (c) { t += metros(p, c) / 1000 / ETA_KMH * 3600e3; out[c.id] = t; t += ETA_PARADA_MIN * 6e4; p = c; });
    return out;
  }
  function textoMetros(m) { return m >= 1000 ? (m / 1000).toLocaleString("es-AR", { maximumFractionDigits: 1 }) + " km" : Math.round(m) + " m"; }

  var GEU = {
    PRECISION_MAX_M: PRECISION_MAX_M, TANDA_SEG: TANDA_SEG, LEJOS_M: LEJOS_M, DEPOSITO_DEF: DEPOSITO_DEF,
    metros: metros, resolver: resolver, sumarEvidencia: sumarEvidencia, quitarEvidencia: quitarEvidencia, evidencia: evidencia, sirve: sirve, fechaLocal: fechaLocal,
    aprenderDeFacturas: aprenderDeFacturas, ordenar: ordenar, largo: largo, ordenAutomatico: ordenAutomatico, aplicarOrden: aplicarOrden, etas: etas, textoMetros: textoMetros
  };

  // ---------- Guardado ----------
  var fichas = {}, cargado = null, deposito = DEPOSITO_DEF;
  function tms() { return raiz.PortalAcceso && raiz.PortalAcceso.db ? raiz.PortalAcceso.db() : null; }
  function docUbic() { var d = tms(); return d ? d.doc("hojaruta/datos/ubic_clientes/" + (raiz.GE && raiz.GE.PRUEBA ? "preventa_prueba" : "preventa")) : null; }
  function leerFicha(txt) { try { return JSON.parse(txt); } catch (e) { return null; } }
  function abrir(snap) {
    var pc = (snap.exists && snap.data().porCliente) || {}, out = {};
    Object.keys(pc).forEach(function (id) { var f = leerFicha(pc[id]); if (f) out[id] = f; });
    return out;
  }
  /** Lee la memoria (1 lectura). Si falla, la app sigue andando sin ubicaciones. */
  function cargar(forzar) {
    if (cargado && !forzar) return cargado;
    if (!tms()) return Promise.resolve(false);
    cargado = Promise.resolve(raiz.PortalAcceso.listo).then(function () { return Promise.all([docUbic().get(), tms().doc("meta/deposito").get().catch(function () { return null; })]); }).then(function (r) {
      var base = abrir(r[0]); fichas = Object.assign({}, base, aplicarOps(base, leerCola()));   // más lo que falta enviar
      var dep = r[1] && r[1].exists && (r[1].data().list || [])[0];
      if (dep && esNum(dep.lat) && esNum(dep.lng)) deposito = { lat: dep.lat, lng: dep.lng };
      return true;
    }).catch(function (e) { console.warn("Ubicaciones de clientes", e); cargado = null; return false; });
    return cargado;
  }
  /* Toda escritura relee lo guardado dentro de una transacción: así un celular con datos de la mañana no pisa
     una marca hecha a mano ni lo que aprendió otro chofer. calcular(fichasFrescas) → { id: fichaNueva }. */
  function escribir(calcular) {
    var ref = docUbic(), res = {};
    if (!ref) return Promise.reject(new Error("Sin sesión de la Torre: no se pudo guardar la ubicación."));
    return tms().runTransaction(function (tx) {
      return tx.get(ref).then(function (s) {
        res = calcular(abrir(s));
        var ids = Object.keys(res), pc = {}; if (!ids.length) return;
        ids.forEach(function (id) { pc[id] = JSON.stringify(res[id]); });
        tx.set(ref, { porCliente: pc, at: new Date().toISOString() }, { merge: true });
      });
    }).then(function () { fichas = Object.assign({}, fichas, res); return res; });
  }
  function cambiarUna(id, f) { return escribir(function (fr) { var c = {}; c[id] = f(fr[id] || { ev: [] }); return c; }); }

  /* Lo que aprende el chofer pasa por una cola en el celular: sin señal queda guardado y se manda cuando vuelve. */
  var vaciando = null, MAX_COLA = 300;
  function claveCola() { return "ge-ubic-cola" + (raiz.GE && raiz.GE.PRUEBA ? "-p" : ""); }
  function leerCola() { try { return JSON.parse(raiz.localStorage.getItem(claveCola()) || "[]") || []; } catch (e) { return []; } }
  function grabarCola(c) { try { raiz.localStorage.setItem(claveCola(), JSON.stringify(c.slice(-MAX_COLA))); } catch (e) { console.warn("Ubicaciones: no se pudo guardar la cola", e); } }
  /** op = { id, c, ev } (aprender) o { id, q: fecha } (olvidar ese día) */
  function aplicar(f, op) { return op.q ? quitarEvidencia(f || { ev: [] }, op.q) : sumarEvidencia(f, [op.ev], op.c); }
  function aplicarOps(base, ops) { return ops.reduce(function (r, op) { r[op.id] = aplicar(r[op.id] || base[op.id], op); return r; }, {}); }
  function vaciar() {
    if (vaciando) return vaciando;
    var ops = leerCola(); if (!ops.length || !docUbic() || (raiz.navigator && raiz.navigator.onLine === false)) return Promise.resolve(false);
    vaciando = escribir(function (fr) { return aplicarOps(fr, ops); }).then(function () { grabarCola(leerCola().slice(ops.length)); return true; })
      .catch(function (e) { console.warn("Ubicaciones pendientes de enviar", e); return false; })
      .then(function (ok) { vaciando = null; return ok && leerCola().length ? vaciar() : ok; });
    return vaciando;
  }
  function encolar(op) { fichas = Object.assign({}, fichas, aplicarOps(fichas, [op])); grabarCola(leerCola().concat([op])); return vaciar(); }
  if (raiz.addEventListener) raiz.addEventListener("online", function () { vaciar(); });

  GEU.cargar = function (forzar) { return cargar(forzar).then(function (ok) { vaciar(); return ok; }); };
  GEU.deposito = function () { return deposito; };
  GEU.ficha = function (id) { return fichas[id] || null; };
  GEU.de = function (id) { return resolver(fichas[id]); };
  /** Al confirmar una entrega: aprende dónde está el cliente (si el GPS es bueno y no fue en tanda). */
  GEU.registrar = function (id, codigo, loc, enTanda) {
    if (enTanda || !sirve(loc)) return Promise.resolve(false);
    return encolar({ id: id, c: codigo || "", ev: evidencia(loc.latitude, loc.longitude, loc.accuracyMeters, fechaLocal(loc.capturedAt || new Date().toISOString())) });
  };
  GEU.olvidarDia = function (id, fecha) { return encolar({ id: id, q: fecha }); };
  GEU.marcarAMano = function (id, codigo, pos, por) {
    return cambiarUna(id, function (f) { return Object.assign({}, f, codigo ? { c: codigo } : {}, { m: { a: +pos.lat.toFixed(6), o: +pos.lng.toFixed(6), por: por || "", en: new Date().toISOString() } }); });
  };
  GEU.quitarMarca = function (id) { return cambiarUna(id, function (f) { var n = Object.assign({}, f); delete n.m; return n; }); };
  /** Botón «Aprender del historial» del panel: facturas ya entregadas → memoria. Devuelve el resumen. */
  GEU.aprender = function (facturas) {
    var r = aprenderDeFacturas(facturas), cod = {};
    facturas.forEach(function (f) { if (f.clientCode) cod[f.clientId] = f.clientCode; });
    return escribir(function (fr) {
      var cambios = {};
      Object.keys(r.porCliente).forEach(function (id) { var n = sumarEvidencia(fr[id], r.porCliente[id], cod[id]); if (JSON.stringify(n) !== JSON.stringify(fr[id])) cambios[id] = n; });
      return cambios;
    }).then(function (c) { return { visitas: r.visitas, enTanda: r.enTanda, clientes: Object.keys(r.porCliente).length, actualizados: Object.keys(c).length }; });
  };
  raiz.GEU = GEU;
  if (typeof module !== "undefined" && module.exports) module.exports = GEU;
})(typeof window !== "undefined" ? window : globalThis);
