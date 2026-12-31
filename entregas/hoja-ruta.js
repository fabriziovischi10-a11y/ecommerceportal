/* hoja-ruta.js — panel administrador › «Hoja de ruta»: orden automático de cada zona con las ubicaciones aprendidas. 2026-12-31.
   Va después de comun.js, ubicaciones.js y Leaflet. Expone window.GEHojaRuta(el, vigente, H).
   H = { S, datosDia, clientesTodos, refrescar, cargando, vacio, errorBox, kpi, opciones, irAFecha }
   Guarda el orden en routes/<id> { ordenClientes: [clientId…], ordenKm, ordenAt, ordenPor }; el chofer ve ese mismo orden. */
(function () {
  "use strict";
  var DIAS_HISTORIAL = 90, MAX_PARADAS_MAPS = 23, MAX_OSRM = 90;
  var ESTADOS = {
    manual: { txt: "Marcada a mano", color: "#2563EB", tono: "t-blue" }, verde: { txt: "Confirmada", color: "#1D7A5A", tono: "t-emerald" },
    amarillo: { txt: "Probable", color: "#C98A0B", tono: "t-amber" }, nada: { txt: "Sin ubicación", color: "#8A93A8", tono: "t-slate" }
  };
  var sel = { ruta: null };
  var esc = GE.esc;
  function estadoDe(u) { return ESTADOS[u ? u.estado : "nada"]; }

  function clientesDeRuta(facturas, routeId) {
    var g = {}, ids = [];
    facturas.forEach(function (f) {
      if (f.routeId !== routeId) return;
      if (!g[f.clientId]) { g[f.clientId] = { id: f.clientId, nombre: f.clientName || "", codigo: f.clientCode || "", direccion: f.clientAddress || "", facturas: [], total: 0, pendientes: 0 }; ids.push(f.clientId); }
      var c = g[f.clientId]; c.facturas.push(f.invoiceNumber); c.total = GE.round2(c.total + (Number(f.amount) || 0)); if (f.status === "pending") c.pendientes++;
    });
    ids.sort(function (a, b) { return g[a].nombre.localeCompare(g[b].nombre, "es"); });
    return { porId: g, ids: ids };
  }
  /** Orden por calles (OSRM, solo coordenadas); si no responde, línea recta. */
  function proponer(ids) {
    var dep = GEU.deposito(), base = GEU.ordenAutomatico(dep, ids, GEU.de, true), con = base.orden.slice(0, base.ubicados), sin = base.orden.slice(base.ubicados);
    if (con.length < 2 || con.length > MAX_OSRM) return Promise.resolve({ orden: base.orden, km: base.km, calles: false });
    var pts = [dep].concat(con.map(GEU.de)).map(function (p) { return p.lng.toFixed(5) + "," + p.lat.toFixed(5); }).join(";");
    var corte = window.AbortController ? new AbortController() : null, reloj = corte && setTimeout(function () { corte.abort(); }, 8000);
    return fetch("https://router.project-osrm.org/trip/v1/driving/" + pts + "?source=first&roundtrip=true&overview=false", corte ? { signal: corte.signal } : {}).then(function (r) { return r.json(); }).then(function (j) {
      if (j.code !== "Ok" || !j.trips || !j.trips[0] || j.waypoints.length !== con.length + 1) throw new Error("sin ruta");
      var o = j.waypoints.slice(1).map(function (w, i) { return { id: con[i], n: w.waypoint_index }; }).sort(function (a, b) { return a.n - b.n; }).map(function (x) { return x.id; });
      return { orden: o.concat(sin), km: j.trips[0].distance / 1000, calles: true };
    }).catch(function () { return { orden: base.orden, km: base.km, calles: false }; }).then(function (r) { clearTimeout(reloj); return r; });
  }
  function kmDe(orden) { var pts = orden.map(GEU.de).filter(Boolean); return GEU.largo(GEU.deposito(), pts, true) / 1000; }

  function vista(el, vigente, H) {
    el.innerHTML = '<section class="card">' + H.cargando("Leyendo rutas y ubicaciones...") + '</section>';
    Promise.all([H.datosDia(H.S.fecha), GEU.cargar(true)]).then(function (r) {
      if (!vigente()) return;
      var D = r[0], rutas = D.routes.slice().sort(function (a, b) { return String(a.zoneName).localeCompare(String(b.zoneName), "es", { numeric: true }); });
      if (!rutas.some(function (x) { return x.id === sel.ruta; })) sel.ruta = rutas.length ? rutas[0].id : null;
      pintar(el, D, rutas, r[1], H);
    }).catch(function (e) { if (vigente()) el.innerHTML = H.errorBox(e); });
  }

  function pintar(el, D, rutas, hayMemoria, H) {
    var ruta = rutas.filter(function (x) { return x.id === sel.ruta; })[0] || null;
    el.innerHTML = '<section class="card"><div class="sec-cab"><div><div class="eyebrow">Hoja de ruta automática</div><h2>El orden de entrega, con las ubicaciones ya grabadas</h2>' +
      '<p class="muted">Cada entrega que confirma un chofer enseña dónde está el cliente. Con eso la hoja de ruta se arma sola y es el orden que ve el chofer.</p></div>' +
      '<button class="btn btn-outline btn-sm" id="hrAprender">Aprender de los últimos ' + DIAS_HISTORIAL + ' días</button></div>' +
      '<div class="campo-linea"><div><label for="hrFecha">Fecha de la jornada</label><input type="date" id="hrFecha" value="' + H.S.fecha + '"></div>' +
      '<div><label for="hrRuta">Zona</label><select id="hrRuta">' + (rutas.length ? H.opciones(rutas.map(function (x) { return [x.id, (x.zoneName || x.name) + " · " + (x.driverName || "sin chofer") + (x.status === "completed" ? " · cerrada" : "")]; }), sel.ruta, null) : '<option value="">Sin zonas en esta fecha</option>') + '</select></div></div>' +
      (hayMemoria ? "" : '<div class="caja-err" style="margin-top:.75rem">No se pudo leer la memoria de ubicaciones. Tocá «Actualizar» para probar de nuevo.</div>') + '</section><div id="hrCuerpo" class="grid"></div>';
    el.querySelector("#hrFecha").onchange = function (e) { if (e.target.value) { sel.ruta = null; H.irAFecha(e.target.value); } };
    el.querySelector("#hrRuta").onchange = function (e) { sel.ruta = Number(e.target.value); pintar(el, D, rutas, hayMemoria, H); };
    el.querySelector("#hrAprender").onclick = function (e) { aprender(e.target, H); };
    var cuerpo = el.querySelector("#hrCuerpo");
    if (!ruta) { cuerpo.innerHTML = '<section class="card">' + H.vacio("No hay zonas cargadas para esta fecha.", "Elegí otra fecha o esperá a que el TMS marque la salida.") + '</section>'; return; }
    editor(cuerpo, ruta, clientesDeRuta(D.invoices, ruta.id), H);
  }

  function aprender(btn, H) {
    GE.confirmar("Se leen las entregas de los últimos " + DIAS_HISTORIAL + " días para sacar la ubicación de cada cliente. No cambia ninguna entrega.", "Aprender").then(function (si) {
      if (!si) return;
      btn.disabled = true; btn.textContent = "Leyendo entregas...";
      return GE.col("invoices").where("serviceDate", ">=", GE.sumarDias(GE.hoy(), -DIAS_HISTORIAL)).get().then(GE.datos).then(GEU.aprender).then(function (r) {
        GE.toast(r.clientes + " clientes con ubicación útil (" + r.actualizados + " con datos nuevos). Se descartaron " + r.enTanda + " visitas marcadas en tanda.");
        H.refrescar();
      });
    }).catch(function (e) { console.error(e); GE.toast(e.message || "No se pudo aprender del historial.", "error"); btn.disabled = false; btn.textContent = "Reintentar"; });
  }

  function editor(box, ruta, cl, H) {
    var guardado = Array.isArray(ruta.ordenClientes) && ruta.ordenClientes.length > 0, cerrada = ruta.status === "completed";
    var orden = guardado ? GEU.aplicarOrden(ruta.ordenClientes, cl.ids) : GEU.ordenAutomatico(GEU.deposito(), cl.ids, GEU.de, true).orden;
    var cambiado = false, porCalles = null, ubicando = null, mapa = null, capa = null, ocupado = false;
    box.innerHTML = '<section class="card" id="hrRes"></section><section class="card"><div id="hrAviso" class="small muted" style="margin-bottom:.5rem"></div><div id="hrMapa" style="height:440px;border-radius:14px;overflow:hidden;border:1px solid var(--border);z-index:0"></div></section><section class="card" id="hrLista"></section>';

    function resumen() {
      var con = orden.filter(function (id) { return GEU.de(id); }).length, conf = orden.filter(function (id) { var u = GEU.de(id); return u && u.estado !== "amarillo"; }).length, km = porCalles != null ? porCalles : kmDe(orden);
      box.querySelector("#hrRes").innerHTML = '<div class="grid g4">' + H.kpi({ label: "Paradas", valor: orden.length, det: esc(ruta.driverName || "Sin chofer asignado"), tono: "blue" }) +
        H.kpi({ label: "Con ubicación", valor: con + " de " + orden.length, det: conf + " confirmadas", tono: con === orden.length ? "emerald" : "amber" }) +
        H.kpi({ label: "Recorrido estimado", valor: con ? GE.num(Math.round(km * 10) / 10) + " km" : "—", det: porCalles != null ? "por calles" : "en línea recta", tono: "violet" }) +
        H.kpi({ label: "Orden", valor: cambiado ? "Sin guardar" : guardado ? "Guardado" : "Automático", det: cambiado ? "tocá «Guardar orden»" : guardado ? esc(ruta.ordenPor || "") : "el chofer ya lo ve así", tono: cambiado ? "amber" : "emerald" }) + '</div>' +
        '<div class="fila" style="gap:.5rem;flex-wrap:wrap;margin-top:1rem"><button class="btn btn-primary" data-hr="auto"' + (con < 2 || cerrada || ocupado ? " disabled" : "") + '>' + (ocupado ? "Calculando..." : "Armar ruta automática") + '</button>' +
        '<button class="btn btn-success" data-hr="guardar"' + (!cambiado || cerrada ? " disabled" : "") + '>Guardar orden</button><button class="btn btn-outline" data-hr="imprimir">Imprimir hoja</button><button class="btn btn-outline" data-hr="maps"' + (con ? "" : " disabled") + '>Abrir en Google Maps</button></div>';
    }
    function aviso() {
      box.querySelector("#hrAviso").innerHTML = ubicando != null ? '<b style="color:var(--amber)">Tocá en el mapa dónde está ' + esc(cl.porId[ubicando].nombre) + '.</b> <button class="btn btn-outline btn-sm" data-hr="noUbicar">Cancelar</button>'
        : 'Verde: confirmada en dos o más días · Ámbar: vista una vez · Azul: marcada a mano. Arrastrá un pin para corregirlo.';
    }
    function lista() {
      box.querySelector("#hrLista").innerHTML = '<h2>Paradas en orden</h2><div class="tabla-scroll"><table><thead><tr><th>N.º</th><th>Cliente</th><th>Ubicación</th><th>Facturas</th><th class="num">Importe</th><th>Mover</th></tr></thead><tbody>' +
        orden.map(function (id, i) {
          var c = cl.porId[id], u = GEU.de(id), e = estadoDe(u);
          return '<tr><td><input type="number" min="1" max="' + orden.length + '" value="' + (i + 1) + '" data-pos="' + i + '" aria-label="Posición de ' + esc(c.nombre) + '" style="width:68px"' + (cerrada ? " disabled" : "") + '></td><td><b>' + esc(c.nombre) + '</b><div class="st">' + esc(c.direccion || (c.codigo ? "Código " + c.codigo : "")) + '</div></td>' +
            '<td><span class="badge ' + e.tono + '">' + e.txt + '</span><div style="margin-top:.3rem">' + (u && u.estado === "manual" ? '<button class="btn btn-ghost btn-sm" data-hr="quitar" data-id="' + id + '">Quitar marca</button>' : '<button class="btn btn-ghost btn-sm" data-hr="ubicar" data-id="' + id + '">' + (u ? "Corregir" : "Marcar en el mapa") + '</button>') + '</div></td>' +
            '<td>' + esc(c.facturas.length) + '<div class="st">' + (c.pendientes ? c.pendientes + " pendientes" : "Completo") + '</div></td><td class="num nowrap">' + GE.money(c.total) + '</td>' +
            '<td class="nowrap"><button class="btn btn-outline btn-sm" data-hr="subir" data-i="' + i + '" aria-label="Subir ' + esc(c.nombre) + '"' + (i === 0 || cerrada ? " disabled" : "") + '>↑</button> <button class="btn btn-outline btn-sm" data-hr="bajar" data-i="' + i + '" aria-label="Bajar ' + esc(c.nombre) + '"' + (i === orden.length - 1 || cerrada ? " disabled" : "") + '>↓</button></td></tr>';
        }).join("") + '</tbody></table></div>';
    }
    function pines(encuadrar) {
      if (!mapa) return;
      capa.clearLayers();
      var dep = GEU.deposito(), pts = [[dep.lat, dep.lng]];
      L.circleMarker(pts[0], { radius: 8, color: "#fff", weight: 2, fillColor: "#111827", fillOpacity: 1 }).bindTooltip("Depósito").addTo(capa);
      orden.forEach(function (id, i) {
        var u = GEU.de(id); if (!u) return;
        var c = cl.porId[id], e = estadoDe(u); pts.push([u.lat, u.lng]);
        var m = L.marker([u.lat, u.lng], { draggable: true, autoPan: true, icon: L.divIcon({ className: "", iconSize: [28, 28], iconAnchor: [14, 28],
          html: '<div style="width:28px;height:28px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:' + e.color + ';border:2px solid #fff;box-shadow:0 2px 5px rgba(0,0,0,.35);display:grid;place-items:center"><span style="transform:rotate(45deg);color:#fff;font:700 11px/1 sans-serif">' + (i + 1) + '</span></div>' }) })
          .bindTooltip("<b>" + (i + 1) + ". " + esc(c.nombre) + "</b><br>" + e.txt, { direction: "top", offset: [0, -26] }).addTo(capa);
        m.on("dragend", function () { marcar(id, m.getLatLng()); });
      });
      L.polyline(pts.concat([pts[0]]), { color: "#FFD100", weight: 3, opacity: .85, dashArray: "6 6" }).addTo(capa);
      if (encuadrar) mapa.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 15 });
    }
    function todo(encuadrar) { resumen(); aviso(); lista(); pines(encuadrar); }
    function poner(nuevo) { orden = nuevo; cambiado = true; porCalles = null; todo(false); }
    function fallo(def) { return function (e) { console.error(e); GE.toast((e && e.message) || def, "error"); todo(false); }; }
    function marcar(id, pos) {
      var c = cl.porId[id];
      return GE.confirmar("¿Guardar este punto como la ubicación de " + c.nombre + "? Desde ahora la hoja de ruta y el aviso al chofer usan este lugar.", "Guardar ubicación").then(function (si) {
        ubicando = null;
        if (!si) return todo(false);
        return GEU.marcarAMano(id, c.codigo, pos, (GE.auth.currentUser && GE.auth.currentUser.email) || "").then(function () { GE.toast("Ubicación guardada."); porCalles = null; todo(false); });
      }).catch(fallo("No se pudo guardar la ubicación."));
    }
    function guardarOrden() {
      var cambios = { ordenClientes: orden.slice(), ordenKm: Math.round((porCalles != null ? porCalles : kmDe(orden)) * 10) / 10, ordenAt: GE.ahora(), ordenPor: (GE.auth.currentUser && GE.auth.currentUser.email) || "Administración" };
      return GE.actualizar("routes", ruta.id, cambios).then(function () { Object.assign(ruta, cambios); guardado = true; cambiado = false; todo(false); GE.toast("Orden guardado. El chofer ya lo ve así."); });
    }
    function imprimir() {
      var w = window.open("", "_blank"); if (!w) { GE.toast("El navegador bloqueó la ventana de impresión.", "error"); return; }
      w.document.write('<!doctype html><html lang="es-AR"><meta charset="utf-8"><title>Hoja de ruta ' + esc(ruta.zoneName) + '</title><style>body{font:13px system-ui,sans-serif;margin:24px;color:#111}h1{font-size:19px;margin:0}p{margin:4px 0 14px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #999;padding:6px;text-align:left;vertical-align:top}th{background:#eee}.n{text-align:right;white-space:nowrap}tr{break-inside:avoid}</style>' +
        '<h1>Hoja de ruta · ' + esc(ruta.zoneName) + '</h1><p>' + esc(GE.fechaChofer(ruta.serviceDate)) + ' · ' + esc(ruta.driverName || "Sin chofer") + (ruta.vehiclePlate ? ' · ' + esc(ruta.vehiclePlate) : '') + ' · ' + orden.length + ' paradas</p>' +
        '<table><thead><tr><th>N.º</th><th>Cliente</th><th>Facturas</th><th class="n">Importe</th><th style="width:26%">Observaciones</th></tr></thead><tbody>' +
        orden.map(function (id, i) { var c = cl.porId[id]; return '<tr><td class="n">' + (i + 1) + '</td><td><b>' + esc(c.nombre) + '</b><br>' + esc(c.direccion) + '</td><td>' + esc(c.facturas.join(", ")) + '</td><td class="n">' + GE.money(c.total) + '</td><td></td></tr>'; }).join("") + '</tbody></table></html>');
      w.document.close(); w.focus(); w.print();
    }
    var acc = {
      auto: function () { ocupado = true; resumen(); proponer(orden).then(function (r) { ocupado = false; orden = r.orden; porCalles = r.calles ? r.km : null; cambiado = true; todo(true); GE.toast(r.calles ? "Ruta armada por calles. Revisala y guardala." : "Ruta armada en línea recta (el servicio de calles no respondió).", r.calles ? "ok" : "info"); }).catch(function (e) { ocupado = false; fallo("No se pudo armar la ruta.")(e); }); },
      guardar: function (b) { b.disabled = true; guardarOrden().catch(fallo("No se pudo guardar el orden.")); },
      imprimir: imprimir,
      maps: function () {
        var p = orden.map(GEU.de).filter(Boolean), dep = GEU.deposito();
        if (p.length > MAX_PARADAS_MAPS) GE.toast("Google Maps acepta hasta " + MAX_PARADAS_MAPS + " paradas: se abren las primeras.", "info");
        window.open("https://www.google.com/maps/dir/" + [dep].concat(p.slice(0, MAX_PARADAS_MAPS)).map(function (x) { return x.lat + "," + x.lng; }).join("/"), "_blank", "noopener");
      },
      ubicar: function (b) { if (!mapa) { GE.toast("El mapa no cargó. Revisá la conexión.", "error"); return; } ubicando = Number(b.dataset.id); var u = GEU.de(ubicando); aviso(); if (u) mapa.setView([u.lat, u.lng], 16); box.querySelector("#hrAviso").scrollIntoView({ block: "center" }); },
      noUbicar: function () { ubicando = null; aviso(); },
      quitar: function (b) { var id = Number(b.dataset.id); GE.confirmar("¿Quitar la marca a mano de " + cl.porId[id].nombre + "?", "Quitar").then(function (si) { if (si) return GEU.quitarMarca(id).then(function () { porCalles = null; todo(false); }); }).catch(fallo("No se pudo quitar la marca.")); },
      subir: function (b) { mover(Number(b.dataset.i), Number(b.dataset.i) - 1); }, bajar: function (b) { mover(Number(b.dataset.i), Number(b.dataset.i) + 1); }
    };
    function mover(de, a) { var n = orden.slice(), x = n.splice(de, 1)[0]; n.splice(a, 0, x); poner(n); }
    box.addEventListener("click", function (e) { var b = e.target.closest("[data-hr]"); if (b && !b.disabled) acc[b.dataset.hr](b); });
    box.addEventListener("change", function (e) {
      if (e.target.dataset.pos == null) return;
      var de = Number(e.target.dataset.pos), a = Math.max(1, Math.min(orden.length, parseInt(e.target.value, 10) || de + 1)) - 1;
      if (a !== de) mover(de, a); else e.target.value = de + 1;
    });
    if (window.L) {
      mapa = L.map(box.querySelector("#hrMapa"), { scrollWheelZoom: false }).setView([GEU.deposito().lat, GEU.deposito().lng], 12);
      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap" }).addTo(mapa);
      capa = L.layerGroup().addTo(mapa);
      mapa.on("click", function (e) { if (ubicando != null) marcar(ubicando, e.latlng); });
    } else box.querySelector("#hrMapa").innerHTML = H.vacio("No se pudo cargar el mapa.", "Revisá la conexión y recargá la página.");
    todo(true);
  }
  window.GEHojaRuta = vista;
})();
