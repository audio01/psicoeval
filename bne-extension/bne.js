// En la BNE: muestra un panel con el aviso preparado en PsicoEval y completa el formulario
// "Nueva oferta laboral". Busca cada campo por su etiqueta. Nunca guarda ni envía: eso lo hace la persona.
(async function () {
  const VIGENCIA = 12 * 3600 * 1000;
  const { aviso, creado } = await chrome.storage.local.get(['aviso', 'creado']);
  if (!aviso) return;
  if (Date.now() - creado > VIGENCIA) { chrome.storage.local.remove(['aviso', 'creado']); return; }

  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  const escapar = t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fechaCl = iso => iso.split('-').reverse().join('/');

  // ── Campos del formulario (nombres del manual de la BNE para empleadores) ──
  const OCUPACION = {
    guardia: [/guardia.*seguridad/, /vigilante/, /\bguardia/], supervisor: [/supervisor.*seguridad/, /supervisor/],
    auxiliar_aseo: [/auxiliar.*aseo/, /\baseo\b/, /limpieza/], conductor: [/\bconductor/, /\bchofer/],
    prevencionista: [/prevencion.*riesgo/], administrativo: [/\badministrativ/], jefatura: [/\bjefe/]
  };
  const CONTRATO = { 'Indefinido': [/indefinid/], 'Plazo fijo': [/plazo fijo/], 'Por obra o faena': [/obra|faena/] };
  const JORNADA = { 'Completa': [/completa/], 'Parcial': [/parcial|part.?time|media/] };
  const exacta = t => t ? [new RegExp('^' + escapar(norm(t)) + '$'), new RegExp('\\b' + escapar(norm(t)) + '\\b')] : [];
  const duracion = t => { const m = norm(t).match(/^(\d+) (dia|semana)/); return m ? [new RegExp('^' + m[1] + ' ' + m[2])] : []; };
  const regiones = r => r ? [new RegExp(escapar(norm(r).split(' y ')[0].replace(/^o'higgins$/, 'higgins')))] : [];
  const siNo = b => b ? [/^si\b/] : [/^no\b/];
  const turno = norm(aviso.turno);

  const CAMPOS = [
    { id: 'inicio', nombre: 'Fecha inicio publicación', re: /fecha (de )?inicio/, fecha: aviso.inicio },
    { id: 'duracion', nombre: 'Días de publicación', re: /dias de publicacion|duracion de la (oferta|publicacion)/, valor: aviso.duracion, op: duracion(aviso.duracion) },
    { id: 'puesto', nombre: 'Puesto', re: /\bpuesto\b/, no: /trabajo|ubicacion/, valor: aviso.puesto },
    { id: 'ocupacion', nombre: 'Ocupación', re: /\bocupacion\b/, no: /alternativa|nueva ocupacion/, valor: aviso.puesto, soloLista: true, op: exacta(aviso.puesto).slice(0, 1).concat(OCUPACION[aviso.perfil] || []) },
    { id: 'descripcion', nombre: 'Descripción', re: /descripcion/, valor: aviso.descripcion, largo: true },
    { id: 'jornada', nombre: 'Jornada de trabajo', re: /jornada/, valor: aviso.jornada, op: JORNADA[aviso.jornada] },
    { id: 'contrato', nombre: 'Relación contractual', re: /relacion contractual|tipo de contrato/, valor: aviso.contrato, op: CONTRATO[aviso.contrato] },
    { id: 'turno', nombre: 'Turnos de trabajo', re: /\bturnos?\b/, valor: aviso.turno, op: /rotativ/.test(turno) ? [/rotativ/] : /noche/.test(turno) ? [/noche|nocturn/] : /dia/.test(turno) ? [/\bdia\b|diurn/] : [] },
    { id: 'sueldo', nombre: 'Rango de salarios', re: /salario|sueldo|remuneracion|renta/, no: /muestr|mostrar/, valor: aviso.sueldo ? String(aviso.sueldo) : '', monto: aviso.sueldo },
    { id: 'mostrarSueldo', nombre: 'Mostrar el sueldo', re: /(muestr|mostrar).*(sueldo|salario|renta)/, valor: aviso.sueldo ? (aviso.mostrarSueldo ? 'Sí' : 'No') : '', op: siNo(aviso.mostrarSueldo), siNo: true },
    { id: 'confidencial', nombre: 'Ocultar nombre de la empresa', re: /confidencial|(ocultar|esconder).*(nombre|empresa)/, valor: aviso.confidencial ? 'Sí' : '', op: siNo(true), casilla: true },
    { id: 'vacantes', nombre: 'Vacantes requeridas', re: /vacantes/, no: /postulantes/, valor: aviso.vacantes ? String(aviso.vacantes) : '' },
    { id: 'maximo', nombre: 'Máximo de postulantes', re: /maxim.*postulantes/, valor: aviso.maximo ? String(aviso.maximo) : '' },
    { id: 'incorporacion', nombre: 'Fecha de incorporación', re: /incorporacion/, fecha: aviso.incorporacion },
    { id: 'region', nombre: 'Región', re: /\bregion\b/, valor: aviso.region, op: regiones(aviso.region) },
    { id: 'comuna', nombre: 'Comuna', re: /\bcomuna\b/, valor: aviso.comuna, op: exacta(aviso.comuna) }
  ].map(c => Object.assign(c, { valor: c.fecha ? fechaCl(c.fecha) : c.valor })).filter(c => c.valor);

  // ── Encontrar el campo por su etiqueta ──
  const CONTROL = 'input:not([type=hidden]):not([type=password]):not([type=submit]):not([type=button]):not([type=file]):not([type=search]),select,textarea,[contenteditable=true],[role=combobox],mat-select';
  const marcable = el => el.type === 'radio' || el.type === 'checkbox';
  // Los selectores con diseño propio esconden el <select> original: basta con que se vea lo que lo rodea
  const visible = el => !!(el.getClientRects().length || ((el.tagName === 'SELECT' || marcable(el)) && el.parentElement && el.parentElement.getClientRects().length));
  const usable = el => visible(el) && !el.disabled;
  function textoSin(nodo) {
    const c = nodo.cloneNode(true);
    c.querySelectorAll('select,textarea,option,script,style,[role=listbox],[contenteditable=true]').forEach(x => x.remove());
    return norm(c.textContent);
  }
  // Etiquetas de un control, de la más confiable a la menos
  function etiquetas(el) {
    const t = [];
    if (el.labels) [...el.labels].forEach(l => t.push(textoSin(l)));
    t.push(norm(el.getAttribute('aria-label')));
    (el.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).forEach(i => { const n = document.getElementById(i); if (n) t.push(textoSin(n)); });
    for (let n = el, i = 0; n.parentElement && i < 5; n = n.parentElement, i++) {
      const previo = n.previousElementSibling;
      if (previo && !previo.matches(CONTROL) && !previo.querySelector(CONTROL)) { const x = textoSin(previo); if (x) { t.push(x); break; } }
      const otros = [...n.parentElement.querySelectorAll(CONTROL)].filter(o => o !== el && !el.contains(o) && !o.contains(el));
      if (otros.length) break;
      const x = textoSin(n.parentElement); if (x) { t.push(x); break; }
    }
    t.push(norm(el.placeholder), norm(((el.name || '') + ' ' + (el.id || '')).replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_\-.]+/g, ' ')));
    return t.filter(x => x && x.length < 140);
  }
  const coincide = (c, t) => c.re.test(t) && !(c.no && c.no.test(t));
  function buscar(c, tomados) {
    let mejor = null, puntaje = 99;
    document.querySelectorAll(CONTROL).forEach(el => {
      if (marcable(el) || tomados.has(el) || !usable(el)) return;
      if (c.soloLista && el.tagName !== 'SELECT' && !esLista(el)) return;
      let p = etiquetas(el).findIndex(t => coincide(c, t));
      if (p < 0) return;
      if (c.largo && el.tagName !== 'TEXTAREA' && !el.isContentEditable) p += 10;
      if (p < puntaje) { mejor = el; puntaje = p; }
    });
    return mejor;
  }
  const esLista = el => el.matches('[role=combobox],mat-select') || el.getAttribute('aria-haspopup') === 'listbox' || !!el.getAttribute('aria-autocomplete') || !!el.list;

  // Botones Sí / No: el grupo se reconoce por el texto que lo rodea
  function buscarOpcion(c) {
    const grupos = {};
    document.querySelectorAll('input[type=radio]').forEach((r, i) => { if (usable(r)) (grupos[r.name || 'sin' + i] = grupos[r.name || 'sin' + i] || []).push(r); });
    for (const g of Object.values(grupos)) {
      let n = g[0].parentElement;
      while (n && !g.every(r => n.contains(r))) n = n.parentElement;
      for (let i = 0; n && i < 3; i++, n = n.parentElement) {
        const ajenos = [...n.querySelectorAll(CONTROL)].some(o => !g.includes(o));
        const previo = n.previousElementSibling;
        const t = [ajenos ? '' : textoSin(n), previo && !previo.querySelector(CONTROL) ? textoSin(previo) : ''];
        if (t.some(x => x && coincide(c, x))) return g.find(r => etiquetaOpcion(r).some(x => c.op.some(re => re.test(x)))) || null;
        if (ajenos) break;
      }
    }
    return null;
  }
  const etiquetaOpcion = r => [...(r.labels || [])].map(textoSin).concat(norm(r.nextSibling && r.nextSibling.textContent), norm(r.value));

  // ── Escribir como si lo hiciera la persona, para que el formulario se entere ──
  function escribir(el, valor) {
    el.focus();
    if (el.isContentEditable) el.textContent = valor;
    else {
      const proto = el.tagName === 'SELECT' ? HTMLSelectElement : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
      Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, valor);
    }
    ['input', 'change'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
    el.blur();
  }
  function enRango(texto, monto) {
    const t = norm(texto), n = (t.match(/\d[\d.,]*/g) || []).map(x => parseInt(x.replace(/\D/g, ''), 10));
    if (!n.length) return false;
    if (n.length > 1) return monto >= n[0] && monto <= n[1];
    if (/mas de|mayor|sobre|desde|superior/.test(t)) return monto >= n[0];
    if (/menos de|menor|hasta|inferior/.test(t)) return monto <= n[0];
    return monto === n[0];
  }
  function elegir(c, opciones, texto) {
    if (c.monto) return opciones.find(o => enRango(texto(o), c.monto));
    for (const re of c.op || []) { const o = opciones.find(x => re.test(norm(texto(x)))); if (o) return o; }
    return null;
  }
  // Las listas pueden cargarse después (la comuna depende de la región)
  async function esperar(f, ms) { for (let t = 0; ; t += 200) { const r = f(); if (r || t >= ms) return r; await pausa(200); } }

  const tomados = new Set(), usado = {};
  async function completar(c) {
    if (c.siNo || c.casilla) {
      let r = buscarOpcion(c);
      if (!r && c.casilla) r = [...document.querySelectorAll('input[type=checkbox]')].find(x => usable(x) && etiquetas(x).some(t => coincide(c, t)));
      if (r) { if (!r.checked) r.click(); return r.checked ? 'ok' : 'manual'; }
    }
    const el = await esperar(() => buscar(c, tomados), c.id === 'comuna' ? 3000 : 0);
    if (!el) return 'no';
    tomados.add(el); usado[c.id] = el;
    if (el.tagName === 'SELECT') {
      const o = await esperar(() => elegir(c, [...el.options].filter(x => x.value !== ''), x => x.textContent), c.id === 'comuna' ? 6000 : 1000);
      if (!o) return 'manual';
      escribir(el, o.value);
      return el.value === o.value ? 'ok' : 'manual';
    }
    if (esLista(el) && (c.op || c.monto)) {
      el.click();
      if (el.tagName === 'INPUT' && !el.readOnly) {
        el.focus();
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, c.valor);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }
      const o = await esperar(() => elegir(c, [...document.querySelectorAll('[role=option]')].filter(x => x.getClientRects().length), x => x.textContent), 3000);
      if (!o) { document.body.click(); return 'manual'; }
      o.click();
      return 'ok';
    }
    if (el.readOnly && !c.fecha) return 'manual';
    const v = c.fecha ? (el.type === 'date' ? c.fecha : /-/.test(el.placeholder) ? c.valor.replace(/\//g, '-') : c.valor) : c.valor;
    if (el.maxLength > 0 && v.length > el.maxLength) { escribir(el, v.slice(0, el.maxLength)); return 'corto'; }
    escribir(el, v);
    return (el.isContentEditable ? el.textContent : el.value) === v ? 'ok' : 'manual';
  }

  // ── Panel ──
  const host = document.createElement('div');
  host.id = 'psicoeval-bne';
  host.style.cssText = 'all:initial;position:fixed;right:16px;bottom:16px;z-index:2147483647';
  const sh = host.attachShadow({ mode: 'open' });
  sh.innerHTML = `<style>
    *{box-sizing:border-box;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
    .p{width:340px;max-height:80vh;display:flex;flex-direction:column;background:#fff;color:#14213d;border:1px solid #d5dae6;border-radius:14px;box-shadow:0 14px 44px rgba(20,33,61,.28);font-size:13px}
    .h{display:flex;align-items:flex-start;gap:8px;padding:13px 14px 8px}.h div{flex:1;min-width:0}.h b{display:block;font-size:14px}.h span{color:#5b6780;font-size:12px}
    button{cursor:pointer;border-radius:8px;border:1px solid #d5dae6;background:#fff;color:#14213d;font-size:12px;font-weight:600;padding:5px 9px}
    button:focus-visible{outline:2px solid #2747d8;outline-offset:2px}
    .prim{background:#2747d8;border-color:#2747d8;color:#fff;font-size:13.5px;padding:10px;margin:0 14px}.prim:disabled{opacity:.6}
    .m{padding:9px 14px;color:#3d4860;line-height:1.45}
    ul{list-style:none;margin:0;padding:0 14px;overflow:auto;border-top:1px solid #edf0f6}
    li{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #edf0f6}li div{flex:1;min-width:0}
    li b{display:block;font-size:12px}li span{display:block;color:#5b6780;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    i{font-style:normal;font-size:11px;font-weight:700}.ok{color:#15803d}.manual,.corto{color:#b45309}.no{color:#5b6780}
    .f{display:flex;gap:8px;padding:10px 14px}.min ul,.min .m,.min .prim,.min .f{display:none}
  </style><section class="p" aria-label="Aviso de PsicoEval">
    <div class="h"><div><b></b><span>Aviso preparado en PsicoEval</span></div><button id="min">Ocultar</button></div>
    <button class="prim">Completar formulario</button>
    <div class="m" role="status">Inicie sesión como empresa, abra <b>Nueva oferta laboral</b> y presione Completar formulario.</div>
    <ul></ul><div class="f"><button id="est" title="Copia los nombres de los campos de esta página, sin lo que está escrito, para ajustar la extensión">Copiar estructura</button><button id="fin">Terminé con este aviso</button></div></section>`;
  const $ = s => sh.querySelector(s), estado = {};
  $('.h b').textContent = aviso.puesto + (aviso.comuna ? ' · ' + aviso.comuna : '');
  const TXT = { ok: 'Listo', manual: 'Elíjalo usted', corto: 'Recortado', no: 'No está aquí' };
  function pintar() {
    $('ul').replaceChildren(...CAMPOS.map(c => {
      const li = document.createElement('li'), d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'), i = document.createElement('i'), k = document.createElement('button');
      b.textContent = c.nombre; s.textContent = c.valor; s.title = c.valor;
      if (estado[c.id]) { i.className = estado[c.id]; i.textContent = TXT[estado[c.id]]; }
      k.textContent = 'Copiar'; k.setAttribute('aria-label', 'Copiar ' + c.nombre);
      k.onclick = () => copiar(c.valor, k);
      d.append(b, s); li.append(d, i, k); return li;
    }));
  }
  async function copiar(t, btn) {
    const antes = btn.textContent;
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copiado'; } catch (e) { btn.textContent = 'No se pudo'; }
    setTimeout(() => { btn.textContent = antes; }, 1500);
  }
  $('.prim').onclick = async () => {
    const btn = $('.prim'); btn.disabled = true; btn.textContent = 'Completando…';
    // Lo ya completado no se vuelve a escribir: la persona pudo corregirlo
    for (const c of CAMPOS) if (estado[c.id] !== 'ok' && estado[c.id] !== 'corto') {
      try { estado[c.id] = await completar(c); } catch (e) { estado[c.id] = 'manual'; }
      pintar();
    }
    CAMPOS.forEach(c => { if (estado[c.id] === 'manual') tomados.delete(usado[c.id]); });
    const n = CAMPOS.filter(c => estado[c.id] === 'ok' || estado[c.id] === 'corto').length;
    $('.m').textContent = n ? n + ' de ' + CAMPOS.length + ' campos completados. Revise todo, complete lo que falte y guarde la oferta usted en la BNE.'
      : 'No encontré el formulario en esta página. Abra Nueva oferta laboral e intente de nuevo.';
    btn.disabled = false; btn.textContent = 'Completar lo que falta';
  };
  $('#min').onclick = () => { $('#min').textContent = $('.p').classList.toggle('min') ? 'Mostrar' : 'Ocultar'; };
  $('#fin').onclick = async () => { await chrome.storage.local.remove(['aviso', 'creado']); host.remove(); };
  // Solo nombres de campos y opciones de las listas: nunca lo escrito en ellos
  $('#est').onclick = e => copiar(JSON.stringify({ pagina: location.pathname, campos: [...document.querySelectorAll(CONTROL)].map(el => ({
    tipo: el.tagName.toLowerCase() + (el.type ? ':' + el.type : ''), id: el.id, nombre: el.name || '', visible: visible(el), etiquetas: etiquetas(el),
    opciones: el.tagName === 'SELECT' ? [...el.options].slice(0, 25).map(o => o.textContent.trim()) : undefined })) }, null, 1), e.currentTarget);
  pintar();
  document.documentElement.appendChild(host);
})();
