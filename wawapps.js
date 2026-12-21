/* Wawapps · menú "Tus apps", igual en WASTOS, Witácora y Wiaje.
   Este archivo es IGUAL en los tres repos. La app actual se marca con <html data-app="...">.
   Cualquier botón con el atributo data-wa-apps abre el menú. */
(function () {
  var APPS = [
    { id: 'wastos',   name: 'WASTOS',   sub: 'Gastos y metas',          url: 'https://guadiazul.github.io/wastos/' },
    { id: 'witacora', name: 'Witácora', sub: 'Libros, pelis y ganas',   url: 'https://guadiazul.github.io/witacora/' },
    { id: 'wiaje',    name: 'Wiaje',    sub: 'Pendientes del viaje',    url: 'https://guadiazul.github.io/wiaje/' }
  ];
  var ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="5" r="2.2"/><circle cx="12" cy="5" r="2.2"/><circle cx="19" cy="5" r="2.2"/><circle cx="5" cy="12" r="2.2"/><circle cx="12" cy="12" r="2.2"/><circle cx="19" cy="12" r="2.2"/><circle cx="5" cy="19" r="2.2"/><circle cx="12" cy="19" r="2.2"/><circle cx="19" cy="19" r="2.2"/></svg>';

  function close(el) {
    el.classList.remove('on');
    setTimeout(function () { el.remove(); }, 260);
  }
  function open() {
    var actual = document.documentElement.getAttribute('data-app');
    var el = document.createElement('div');
    el.className = 'wa-apps-scrim';
    el.innerHTML = '<div class="wa-sheet" role="dialog" aria-modal="true" aria-label="Tus apps"><h2>Tus apps</h2>' +
      APPS.map(function (a) {
        var here = a.id === actual;
        return '<a class="wa-app' + (here ? ' here' : '') + '" href="' + a.url + '">' +
          '<img src="' + a.url + 'icons/icon-192.png" alt="" onerror="this.style.visibility=\'hidden\'">' +
          '<div><div class="n">' + a.name + '</div><div class="s">' + a.sub + '</div></div>' +
          '<span class="go">' + (here ? 'Estás acá' : '›') + '</span></a>';
      }).join('') +
      '<p style="font-size:13px;color:var(--wa-mute);margin:12px 2px 0">Las tres usan el mismo login de Google: si entrás en una, las otras quedan abiertas durante una hora.</p></div>';
    el.addEventListener('click', function (e) {
      var a = e.target.closest('.wa-app');
      if (a && a.classList.contains('here')) { e.preventDefault(); close(el); return; }
      if (!e.target.closest('.wa-sheet')) close(el);
    });
    document.body.appendChild(el);
    requestAnimationFrame(function () { el.classList.add('on'); });
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('[data-wa-apps]')) { e.preventDefault(); e.stopPropagation(); open(); }
  }, true);
  // Completa el dibujito de los botones vacíos
  function pintar() {
    document.querySelectorAll('[data-wa-apps]:empty').forEach(function (b) { b.innerHTML = ICON; });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', pintar); else pintar();
  window.Wawapps = { open: open, apps: APPS };
})();
