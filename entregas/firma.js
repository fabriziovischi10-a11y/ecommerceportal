/* firma.js — firma del cliente en el celular del chofer (igual que en Ecommerce). 2026-12-31. Va después de comun.js; expone window.GEFirma.
   La imagen se guarda en archivos/<id> (tipo «firmas») y cada factura entregada lleva firmaUrl, firmaHora y firmaAclaracion. */
(function () {
  "use strict";
  var ANCHO_MAX = 720, TINTA = "#0B1B3D";
  /** pedir({titulo, texto}) → Promise<{blob, aclaracion} | null>  (null = «Después») */
  function pedir(op) {
    return new Promise(function (ok) {
      var resultado = null, vacia = true;
      var m = GE.modal({
        titulo: op.titulo || "Firma del cliente", ancho: "480px", onCerrar: function () { ok(resultado); },
        html: '<p class="muted" style="margin-top:0">' + GE.esc(op.texto || "Pedile que firme con el dedo. Queda guardada con la hora.") + '</p>' +
          '<canvas data-f="lienzo" aria-label="Espacio para firmar" style="width:100%;height:220px;background:#fff;border-radius:12px;border:1px solid var(--border);touch-action:none;display:block;cursor:crosshair"></canvas>' +
          '<label for="firmaAcl">Aclaración (opcional)</label><input id="firmaAcl" type="text" maxlength="80" placeholder="Nombre de quien recibe" autocomplete="off">' +
          '<div data-f="error" role="alert"></div>' +
          '<div class="ge-acciones"><button class="btn btn-outline" data-f="despues">Después</button><button class="btn btn-outline" data-f="borrar">Borrar</button><button class="btn btn-primary" data-f="guardar">Guardar firma</button></div>'
      });
      var c = m.el.querySelector('[data-f="lienzo"]'), x = c.getContext("2d"), r = c.getBoundingClientRect(), dpr = window.devicePixelRatio || 1, dibuja = false, ult = null;
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      function limpiar() { x.setTransform(1, 0, 0, 1, 0, 0); x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.lineWidth = 2.6; x.lineCap = x.lineJoin = "round"; x.strokeStyle = x.fillStyle = TINTA; vacia = true; }
      function pos(e) { var b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top]; }
      limpiar();
      c.addEventListener("pointerdown", function (e) { e.preventDefault(); try { c.setPointerCapture(e.pointerId); } catch (_) {} dibuja = true; ult = pos(e); x.beginPath(); x.arc(ult[0], ult[1], 1.3, 0, 7); x.fill(); });
      c.addEventListener("pointermove", function (e) { if (!dibuja) return; e.preventDefault(); var p = pos(e); x.beginPath(); x.moveTo(ult[0], ult[1]); x.lineTo(p[0], p[1]); x.stroke(); ult = p; vacia = false; });
      ["pointerup", "pointercancel"].forEach(function (t) { c.addEventListener(t, function () { dibuja = false; }); });
      m.el.addEventListener("click", function (e) {
        var b = e.target.closest("[data-f]"), a = b && b.dataset.f;
        if (a === "despues") return m.cerrar();
        if (a === "borrar") return limpiar();
        if (a !== "guardar") return;
        if (vacia) { m.el.querySelector('[data-f="error"]').innerHTML = '<div class="err-dlg">Falta la firma del cliente.</div>'; return; }
        var k = Math.min(1, ANCHO_MAX / c.width), o = document.createElement("canvas");
        o.width = Math.round(c.width * k); o.height = Math.round(c.height * k); o.getContext("2d").drawImage(c, 0, 0, o.width, o.height);
        o.toBlob(function (blob) { resultado = { blob: blob, aclaracion: m.el.querySelector("#firmaAcl").value.trim() }; m.cerrar(); }, "image/jpeg", 0.8);
      });
    });
  }
  /** Guarda la firma en todas las facturas indicadas. Devuelve los cambios para actualizar la pantalla. */
  function guardar(facturas, firma) {
    return GE.guardarArchivo(firma.blob, "firmas", "firma-" + facturas[0].clientId + "-" + Date.now() + ".jpg").then(function (url) {
      var cambios = { firmaUrl: url, firmaHora: GE.ahora(), firmaAclaracion: firma.aclaracion || null }, batch = GE.db.batch();
      facturas.forEach(function (f) { batch.update(GE.ref("invoices", f.id), cambios); });
      return GE.enCola(batch.commit()).then(function (pendiente) { return { cambios: cambios, pendiente: pendiente }; });
    });
  }
  function texto(f) { return "Firmó " + (f.firmaAclaracion || "el cliente") + (f.firmaHora ? " · " + GE.hora(f.firmaHora) : ""); }
  /** Imagen de la firma como data URL (para el recibo PDF); null si no se pudo leer. */
  function dataUrl(fileUrl) {
    return GE.urlArchivo(fileUrl).then(function (u) { return u ? fetch(u).then(function (r) { return r.blob(); }) : null; }).then(function (b) {
      return b ? new Promise(function (ok) { var f = new FileReader(); f.onload = function () { ok(f.result); }; f.readAsDataURL(b); }) : null;
    }).catch(function () { return null; });
  }
  window.GEFirma = { pedir: pedir, guardar: guardar, texto: texto, dataUrl: dataUrl };
})();
