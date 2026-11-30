/* Lista única de proveedores (2026-11-30) — compartida por el TMS (Recepción de mercadería) y el Parte diario (Recepciones Programadas).
   Datos: Firestore del TMS (proyecto ecommerce-e7ab2, base "default"), colección hojaruta/datos/proveedores_maestro/{id}
     { nombre: "SOFTYS ARG.", cuit: "30...", alias: ["SOFTYS","SOFTY","SOFT"], creado, por }
   La clave es el NOMBRE oficial (el de la planificación del Parte diario). El CUIT es un dato extra: el que lee la foto del remito
   no es confiable (muchas veces toma el de Distribuidora Portal), por eso no se usa para identificar.
   Uso:
     ProvPortal.cargar(firestoreDb)            → Promise (escucha en vivo)
     ProvPortal.canon("Softys")                → {id, nombre, ...} o null
     ProvPortal.mismo("SC J", "SC JOHNSON")    → true/false
     ProvPortal.lista()                        → [{id, nombre, cuit, alias}]
     ProvPortal.agregar(nombre, cuit) / ProvPortal.asignarAlias(id, alias)
     ProvPortal.alCambiar = fn                 → se llama cuando cambia la lista */
(function () {
  "use strict";
  if (window.ProvPortal) return;
  var RUTA = "hojaruta/datos/proveedores_maestro";
  var L = [], idx = {}, fs = null, listoRes, listo = new Promise(function (r) { listoRes = r; });
  var PORTAL_CUIT = "30708312424"; // CUIT de Distribuidora Portal (cliente): nunca es el del proveedor
  var STOP = { SA: 1, SRL: 1, SAS: 1, SACI: 1, SAIC: 1, ARG: 1, ARGENTINA: 1, DE: 1, DEL: 1, LA: 1, LAS: 1, LOS: 1, EL: 1, Y: 1, E: 1, CIA: 1, HNOS: 1, HERMANOS: 1, GROUP: 1, GRUPO: 1, SUC: 1, DISTRIBUIDORA: 1, DISTRIBUCIONES: 1, INDUSTRIAS: 1, ESTABLECIMIENTO: 1, FABRICA: 1, COMPANIA: 1, LABORATORIO: 1, COOP: 1, TRABAJO: 1, ALIMENTOS: 1, ALIMENTICIA: 1, ALIMENTICIO: 1, ALIM: 1, PAPEL: 1, PAPELERA: 1 };
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(); }
  function compacto(s) { return norm(s).replace(/ /g, ""); }
  function tokens(s) { return norm(s).split(" ").filter(function (t) { return t && !STOP[t] && t.length > 1; }); }
  function cuitOk(c) {
    c = String(c || "").replace(/\D/g, ""); if (c.length !== 11 || c === PORTAL_CUIT) return "";
    var m = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2], s = 0; for (var i = 0; i < 10; i++) s += m[i] * +c[i];
    var v = 11 - (s % 11); v = v === 11 ? 0 : v === 10 ? 9 : v; return v === +c[10] ? c : "";
  }
  function slug(s) { return norm(s).toLowerCase().replace(/ /g, "-").slice(0, 60) || ("p" + Date.now()); }
  function reindex() {
    idx = {};
    L.forEach(function (p) { [p.nombre].concat(p.alias || []).forEach(function (a) { var k = compacto(a); if (k) idx[k] = p; }); });
  }
  /* parecido: abreviado (uno empieza con el otro, ≥3 letras) · mismas palabras · comparten una palabra significativa de ≥4 letras */
  function parecido(a, b) {
    var ca = compacto(a), cb = compacto(b);
    if (!ca || !cb) return 0;
    if (ca === cb) return 100;
    if (ca.length >= 3 && cb.length >= 3 && (ca.indexOf(cb) === 0 || cb.indexOf(ca) === 0)) return 80;
    var A = tokens(a), B = tokens(b); if (!A.length || !B.length) return 0;
    var ja = A.join(" "), jb = B.join(" ");
    if (ja === jb) return 90; if (ja.indexOf(jb) >= 0 || jb.indexOf(ja) >= 0) return 70;
    var comunes = A.filter(function (t) { return t.length >= 4 && B.indexOf(t) >= 0; }).length;
    return comunes ? 40 + 10 * comunes : 0;
  }
  function canon(nombre) {
    if (!nombre) return null;
    var k = compacto(nombre); if (idx[k]) return idx[k];
    var mejor = null, pm = 0, empate = false;
    L.forEach(function (p) {
      [p.nombre].concat(p.alias || []).forEach(function (a) {
        var v = parecido(nombre, a);
        if (v > pm) { pm = v; mejor = p; empate = false; } else if (v === pm && v > 0 && mejor && mejor.id !== p.id) empate = true;
      });
    });
    return pm >= 50 && !empate ? mejor : null;
  }
  function mismo(a, b) {
    var A = canon(a), B = canon(b);
    if (A && B) return A.id === B.id;
    return parecido(a, b) >= 50;
  }
  function col() { if (!fs) throw new Error("ProvPortal: falta cargar()"); return fs.collection(RUTA); }
  function quien() { try { return (window.PortalAcceso && PortalAcceso.actual && PortalAcceso.actual.mail) || ""; } catch (e) { return ""; } }
  var P = window.ProvPortal = {
    norm: norm, cuitOk: cuitOk, parecido: parecido, canon: canon, mismo: mismo, listo: listo, alCambiar: null,
    lista: function () { return L.slice(); },
    cargar: function (db) {
      if (fs) return listo; fs = db;
      col().onSnapshot(function (sn) {
        L = sn.docs.map(function (d) { var v = d.data() || {}; return { id: d.id, nombre: v.nombre || d.id, cuit: v.cuit || "", alias: v.alias || [] }; })
          .sort(function (a, b) { return a.nombre.localeCompare(b.nombre); });
        reindex(); listoRes(L);
        if (typeof P.alCambiar === "function") try { P.alCambiar(L); } catch (e) { console.warn(e); }
      }, function (e) { console.warn("ProvPortal: no se pudo leer la lista", e); listoRes([]); });
      return listo;
    },
    agregar: function (nombre, cuit) {
      nombre = String(nombre || "").trim().toUpperCase().replace(/\s+/g, " "); if (!nombre) return Promise.reject(new Error("Falta el nombre"));
      var ya = idx[compacto(nombre)]; if (ya) return Promise.resolve(ya);
      var id = slug(nombre), doc = { nombre: nombre, alias: [], creado: new Date().toISOString(), por: quien() }, c = cuitOk(cuit); if (c) doc.cuit = c;
      return col().doc(id).set(doc, { merge: true }).then(function () { return Object.assign({ id: id }, doc); });
    },
    asignarAlias: function (id, alias) {
      alias = String(alias || "").trim(); if (!id || !alias) return Promise.resolve();
      return col().doc(id).update({ alias: firebase.firestore.FieldValue.arrayUnion(alias.toUpperCase()), editado: new Date().toISOString(), por: quien() });
    },
    quitarAlias: function (id, alias) { return col().doc(id).update({ alias: firebase.firestore.FieldValue.arrayRemove(alias), editado: new Date().toISOString(), por: quien() }); },
    ponerCuit: function (id, cuit) { var c = cuitOk(cuit); if (!c) return Promise.reject(new Error("CUIT inválido")); return col().doc(id).update({ cuit: c }); },
    renombrar: function (id, nombre) { return col().doc(id).update({ nombre: String(nombre || "").trim().toUpperCase(), editado: new Date().toISOString(), por: quien() }); },
    /* une el proveedor «deId» dentro de «enId»: su nombre y alias pasan a ser alias del otro y se borra */
    unir: function (deId, enId) {
      var de = L.find(function (p) { return p.id === deId; }); if (!de || deId === enId) return Promise.resolve();
      return col().doc(enId).update({ alias: firebase.firestore.FieldValue.arrayUnion.apply(null, [de.nombre].concat(de.alias || [])) }).then(function () { return col().doc(deId).delete(); });
    }
  };
})();
