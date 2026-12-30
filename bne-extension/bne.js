// En la BNE: muestra un panel con el aviso preparado en PsicoEval y llena "Nueva oferta" solo, paso a paso.
// Llena lo que está vacío, avanza con Siguiente y se detiene donde falta una respuesta de la persona.
// Presiona "Enviar a validación" solo si se marcó en PsicoEval y todo quedó completo, tras una espera en que se puede
// pausar. Cada aviso se envía una sola vez.
(async function () {
  const VIGENCIA = 12 * 3600 * 1000, RUTA = '/empresa/ofertas/nuevaOferta';
  const { aviso, creado } = await chrome.storage.local.get(['aviso', 'creado']);
  if (!aviso) return;
  if (Date.now() - creado > VIGENCIA) { chrome.storage.local.remove(['aviso', 'creado']); return; }

  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const letras = t => norm(t).replace(/[^a-z]/g, '');   // "Bío Bío" = "Biobío"
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  async function esperar(f, ms) { for (let t = 0; ; t += 100) { const r = f(); if (r || t >= ms) return r; await pausa(100); } }

  // Avisos preparados con una ventana anterior de PsicoEval, que no pedía estos datos
  if (!aviso.nivel) aviso.nivel = { guardia: 'Operario', auxiliar_aseo: 'Auxiliar', conductor: 'Operario', supervisor: 'Supervisor', jefatura: 'Jefatura', administrativo: 'Administrativo', prevencionista: 'Profesional' }[aviso.perfil] || '';
  if (!aviso.certificado && /\bos-?10\b/i.test(aviso.descripcion)) aviso.certificado = /\bspd\b/i.test(aviso.descripcion) ? 'os10_o_spd' : 'os10';

  // ── Qué opción elegir en cada lista de la BNE ──
  const cargo = norm(aviso.puesto);
  // Supervisor y jefatura no tienen una ocupación equivalente en la lista: las elige la persona
  const OCUPACION = {
    guardia: /cctv/.test(cargo) ? /operadores.*cctv/ : /portuari/.test(cargo) ? /guardia portuario/ : aviso.certificado === 'os10' ? /guardia con curso os10/ : aviso.certificado ? /^guardia$/ : /guardia sin curso os10/,
    auxiliar_aseo: /^personal de aseo$/, conductor: /^chofer$/, prevencionista: /^prevencionistas de riesgo$/, administrativo: /^administrativos \(as\)$/
  };
  const CONTRATO = { 'Indefinido': /indefinido/, 'Plazo fijo': /plazo fijo/, 'Por obra o faena': /obra o faena/ };
  const JORNADA = { 'Completa': /jornada completa/, 'Parcial': /jornada parcial/ };
  const es = re => re && (t => re.test(norm(t)));
  const igual = v => v && (t => letras(t) === letras(v));
  function enRango(monto) {
    return t => {
      const n = (t.match(/\d[\d.]*/g) || []).map(x => parseInt(x.replace(/\D/g, ''), 10));
      if (n.length > 1) return monto >= n[0] && monto <= n[1];
      return n.length === 1 && (/menor|menos|hasta/.test(norm(t)) ? monto < n[0] : monto >= n[0]);
    };
  }

  // ── Campos, por el id que tienen en la BNE. Las casillas no tienen id fijo: se buscan por su texto ──
  const CAMPOS = [
    { id: 'tituloOferta', nombre: 'Título del empleo', valor: aviso.puesto },
    { id: 'ocupacion', nombre: 'Ocupación', valor: OCUPACION[aviso.perfil] ? aviso.puesto : '', lista: es(OCUPACION[aviso.perfil]) },
    { id: 'descripcion', nombre: 'Descripción del empleo', valor: aviso.descripcion },
    { id: 'idNivelCargo', nombre: 'Nivel del cargo', valor: aviso.nivel, lista: igual(aviso.nivel) },
    { casilla: /empresa sea confidencial/, nombre: 'Empresa confidencial', valor: aviso.confidencial ? 'Sí' : '' },
    // Servicio gratuito que dan las OMIL. Si la BNE no lo ofrece, la oferta sigue sin él y se avisa
    { casilla: /servicio de intermediacion/, nombre: 'Servicio de la OMIL', valor: aviso.omil ? 'Sí' : '', opcional: true },
    // Aparece al pedir el servicio de la OMIL: se elige el centro de la comuna del aviso, o el que la persona usó antes en ella
    { id: 'centroIntermediacion', nombre: 'Centro intermediador', valor: aviso.omil ? aviso.comuna : '', centro: true, opcional: true },
    { id: 'tipoContrato', nombre: 'Tipo de contrato', valor: aviso.contrato, lista: es(CONTRATO[aviso.contrato]) },
    { id: 'tipoJornada', nombre: 'Jornada de trabajo', valor: aviso.jornada, lista: es(JORNADA[aviso.jornada]) },
    { id: 'codigoRangoSalarial', nombre: 'Rango salarial', valor: aviso.sueldo ? '$' + aviso.sueldo.toLocaleString('es-CL') : '', lista: enRango(aviso.sueldo) },
    { id: 'tipoTrabajo-1', nombre: 'Tipo de trabajo', valor: 'Presencial', radio: 'idTipoTrabajo' },
    { id: 'regionTrabajo', nombre: 'Región', valor: aviso.region, lista: t => letras(t).includes(letras(aviso.region)) },
    { id: 'comunaTrabajo', nombre: 'Comuna', valor: aviso.comuna, lista: igual(aviso.comuna), espera: 8000 },
    { id: 'fechaInicioPublicacion', nombre: 'Fecha de publicación', fecha: aviso.inicio },
    { id: 'diasPublicacion', nombre: 'Días de publicación', valor: aviso.duracion, lista: igual2(aviso.duracion) },
    { id: 'vacantesRequeridas', nombre: 'Vacantes requeridas', valor: aviso.vacantes ? String(aviso.vacantes) : '' },
    { id: 'fechaIncorporacion', nombre: 'Fecha de incorporación', fecha: aviso.incorporacion },
    { casilla: /mostrar el sueldo/, nombre: 'Mostrar el sueldo', valor: aviso.sueldo && aviso.mostrarSueldo ? 'Sí' : '' },
    // La BNE obliga a indicar el tipo de enseñanza media y acepta uno solo: la descripción aclara que sirven los dos
    { grupo: 'educacion', nombre: 'Cuarto medio', valor: aviso.estudios, contiene: 'educacion media completa', anadir: g => anadirMedia(g) },
    { grupo: 'capacitacion y otros cursos', nombre: 'Curso', valor: aviso.curso, contiene: norm(aviso.curso), anadir: g => anadirCurso(g) },
    ...(aviso.preguntas || []).map(p => ({ grupo: 'preguntas adicionales', nombre: 'Pregunta', valor: p.texto, contiene: norm(p.texto), anadir: g => anadirPregunta(g, p) }))
  ].map(c => Object.assign(c, { valor: c.fecha ? c.fecha.split('-').reverse().join('/') : c.valor })).filter(c => c.valor);
  function igual2(v) { return t => norm(t) === norm(v); }

  // ── Leer el formulario ──
  const formulario = () => { const t = document.getElementById('tituloOferta'); return t && t.closest('form'); };
  const seVe = el => el.getClientRects().length > 0;
  function control(c) {
    // Con algo agregado, el título pasa a decir "Educación1 añadido"
    if (c.grupo) return [...formulario().querySelectorAll('[role=group]')].find(g => norm((g.querySelector('h3') || {}).textContent).startsWith(c.grupo));
    if (!c.casilla) return document.getElementById(c.id);
    const l = [...formulario().querySelectorAll('label')].find(x => c.casilla.test(norm(x.textContent)));
    return l && document.getElementById(l.htmlFor);
  }
  const caja = el => el.closest('.p-dropdown,.p-multiselect,.p-calendar') || el;
  const visible = el => seVe(caja(el)) || !!(el.labels && el.labels[0] && seVe(el.labels[0]));
  function vacio(el, c) {
    if (c && c.grupo) return !norm(el.textContent).includes(c.contiene);
    if (el.type === 'radio') return ![...document.getElementsByName(el.name)].some(r => r.checked);
    if (el.type === 'checkbox') return !el.checked;
    const lista = el.closest('.p-dropdown,.p-multiselect');
    if (lista) { const t = lista.querySelector('.p-dropdown-label,.p-multiselect-label'); return !t || t.classList.contains('p-placeholder') || /^(seleccionar)?$/.test(norm(t.textContent)); }
    return !norm(el.value);
  }

  // ── Llenar cada tipo de campo ──
  function escribir(el, valor) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement : HTMLInputElement;
    el.focus();
    Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, el.maxLength > 0 ? valor.slice(0, el.maxLength) : valor);
    ['input', 'change'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
    el.blur();
  }
  const opciones = () => [...document.querySelectorAll('.p-dropdown-panel [role=option]')].filter(seVe);
  async function elegir(el, cumple, espera) {
    const lista = el.closest('.p-dropdown'); if (!lista) return;
    // La comuna se activa y se carga después de elegir la región
    if (!await esperar(() => !lista.classList.contains('p-disabled'), espera || 0)) return;
    lista.click();
    const o = await esperar(() => opciones().find(x => cumple(x.textContent.trim())), espera || 2000);
    if (o) o.click(); else lista.click();
    await esperar(() => !document.querySelector('.p-dropdown-panel'), 1500);
  }
  // Centro intermediador: en la lista de la BNE cada centro lleva el nombre de su comuna, y los que no atienden dicen [INACTIVO]
  const { centros = {} } = await chrome.storage.local.get('centros');
  const elegido = el => { const l = el.closest('.p-dropdown'), t = l && l.querySelector('.p-dropdown-label'); return t ? t.textContent.trim() : ''; };
  const OTRO_NOMBRE = { natales: 'puertonatales', saavedra: 'puertosaavedra', aysen: 'aisen', isladepascua: 'rapanui' };
  let sinCentro = false;
  function centroDe(lista) {
    const usado = lista.find(x => norm(x.textContent) === centros[norm(aviso.comuna)]); if (usado) return usado;
    const c = letras(aviso.comuna);
    return lista.find(x => letras(x.textContent) === (OTRO_NOMBRE[c] || c));   // "[INACTIVO]" es parte del nombre: no calza
  }
  async function elegirCentro(el) {
    const lista = el.closest('.p-dropdown'); if (!lista) return;
    if (!await esperar(() => !lista.classList.contains('p-disabled'), 8000)) return;
    lista.click();
    if (!await esperar(() => opciones().length > 5, 5000)) { if (opciones().length || document.querySelector('.p-dropdown-panel')) lista.click(); return; }
    const o = centroDe(opciones());
    if (o) o.click(); else lista.click();
    await esperar(() => !document.querySelector('.p-dropdown-panel'), 1500);
    if (o) return;
    // Sin un centro activo en la comuna la BNE no deja avanzar: la oferta sigue sin el servicio de la OMIL, y se avisa
    const omil = CAMPOS.find(c => c.casilla && c.opcional), casilla = omil && control(omil);
    if (casilla && casilla.checked) { casilla.click(); sinCentro = true; estado.delete(omil); intentos.set(CAMPOS.find(c => c.centro), 2); }
  }
  async function recordarCentro(el) {
    const t = norm(elegido(el)), comuna = norm(aviso.comuna);
    if (t && centros[comuna] !== t) { centros[comuna] = t; await chrome.storage.local.set({ centros }); }
  }
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  // La fecha se elige en el calendario: así no depende de si la BNE espera día/mes o mes/día
  async function elegirFecha(el, iso) {
    const [a, m, d] = iso.split('-').map(Number), boton = el.closest('.p-calendar').querySelector('button');
    if (!document.querySelector('.p-datepicker')) boton.click();
    const p = await esperar(() => document.querySelector('.p-datepicker'), 2000); if (!p) return;
    for (let i = 0; i < 24; i++) {
      const mes = MESES.indexOf(norm(p.querySelector('.p-datepicker-month').textContent)), falta = (a - parseInt(p.querySelector('.p-datepicker-year').textContent, 10)) * 12 + m - 1 - mes;
      if (mes < 0 || !falta) break;
      p.querySelector(falta > 0 ? '.p-datepicker-next' : '.p-datepicker-prev').click(); await pausa(80);
    }
    if (MESES[m - 1] === norm(p.querySelector('.p-datepicker-month').textContent)) {
      const dia = [...p.querySelectorAll('td:not(.p-datepicker-other-month) > span:not(.p-disabled)')].find(x => parseInt(x.textContent, 10) === d);
      if (dia) dia.click();
    }
    await pausa(300);
    if (document.querySelector('.p-datepicker')) { boton.click(); await esperar(() => !document.querySelector('.p-datepicker'), 1000); }
  }
  // Paso 4: cada requisito se agrega en una ventana propia, con su botón Guardar (no envía la oferta)
  const ventana = () => document.querySelector('.p-dialog');
  const botonDe = (raiz, texto) => [...raiz.querySelectorAll('button')].find(b => norm(b.textContent) === texto);
  async function anadir(grupo, llenar) {
    botonDe(grupo, 'anadir').click();
    if (!await esperar(ventana, 2000)) return;
    await pausa(300);
    if (await llenar()) { await pausa(200); botonDe(ventana(), 'guardar').click(); await esperar(() => !ventana(), 2000); }
    if (ventana()) { botonDe(ventana(), 'cancelar').click(); await esperar(() => !ventana(), 2000); }
  }
  const anadirMedia = grupo => anadir(grupo, async () => {
    await elegir(document.getElementById('nivelEducacional'), es(/^educacion media completa$/));
    const t = await esperar(() => document.getElementById('tiposEstudiosEducacionMedia'), 2000);
    if (!t) return false;
    await elegir(t, es(/cientifico humanista/));
    return !vacio(t);
  });
  const anadirCurso = grupo => anadir(grupo, async () => {
    const i = document.getElementById('capacitacion');
    if (!i) return false;
    escribir(i, aviso.curso);
    return !vacio(i);
  });
  // Las respuestas se ven en la BNE junto a cada postulante
  const anadirPregunta = (grupo, p) => anadir(grupo, async () => {
    const t = document.getElementById('tipoRespuesta'), i = document.getElementById('pregunta');
    if (!t || !i) return false;
    await elegir(t, p.tipo === 'si_no' ? es(/^si ?\/ ?no$/) : es(/^texto corto$/));
    escribir(i, p.texto);
    return !vacio(t) && !vacio(i);
  });
  async function completar(c, el) {
    if (c.grupo) await c.anadir(el);
    else if (c.casilla || c.radio) el.click();
    else if (c.centro) await elegirCentro(el);
    else if (c.fecha) await elegirFecha(el, c.fecha);
    else if (c.lista) await elegir(el, c.lista, c.espera);
    else escribir(el, c.valor);
    return esperar(() => !vacio(el, c), 1000);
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
    .prim{align-self:flex-start;margin:0 14px 10px}.prim:disabled{opacity:.6}
    .m{padding:9px 14px;color:#3d4860;line-height:1.45}
    ul{list-style:none;margin:0;padding:0 14px;overflow:auto;border-top:1px solid #edf0f6}
    li{display:flex;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #edf0f6}li div{flex:1;min-width:0}
    li b{display:block;font-size:12px}li span{display:block;color:#5b6780;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    i{font-style:normal;font-size:11px;font-weight:700}.ok{color:#15803d}.manual{color:#b45309}
    .f{display:flex;gap:8px;padding:10px 14px}.min ul,.min .f{display:none}.min{padding-bottom:4px}
  </style><section class="p min" aria-label="Aviso de PsicoEval">
    <div class="h"><div><b></b><span>Aviso preparado en PsicoEval</span></div><button id="min" aria-expanded="false">Ver campos</button></div>
    <div class="m" role="status">Entre a la BNE con el perfil de su empresa. La oferta se llena sola.</div>
    <button class="prim">Pausar</button>
    <ul></ul><div class="f"><button id="fin">Terminé con este aviso</button></div></section>`;
  const $ = s => sh.querySelector(s), estado = new Map();
  $('.h b').textContent = aviso.puesto + (aviso.comuna ? ' · ' + aviso.comuna : '');
  const TXT = { ok: 'Listo', manual: 'Elíjalo usted' };
  function pintar() {
    $('ul').replaceChildren(...CAMPOS.map(c => {
      const li = document.createElement('li'), d = document.createElement('div'), b = document.createElement('b'), s = document.createElement('span'), i = document.createElement('i'), k = document.createElement('button');
      b.textContent = c.nombre; s.textContent = c.valor; s.title = c.valor;
      if (estado.has(c)) { i.className = estado.get(c); i.textContent = TXT[estado.get(c)]; }
      k.textContent = 'Copiar'; k.setAttribute('aria-label', 'Copiar ' + c.nombre);
      k.onclick = () => copiar(c.valor, k);
      d.append(b, s); li.append(d, i, k); return li;
    }));
  }
  function marcar(c, e) { if (estado.get(c) !== e) { estado.set(c, e); pintar(); } }
  async function copiar(t, btn) {
    try { await navigator.clipboard.writeText(t); btn.textContent = 'Copiado'; } catch (e) { btn.textContent = 'No se pudo'; }
    setTimeout(() => { btn.textContent = 'Copiar'; }, 1500);
  }
  const decir = t => { if ($('.m').textContent !== t) $('.m').textContent = t; };

  // ── Llenado automático ──
  let pausado = false, terminado = false, ultimoCambio = 0, form = null, previo = false, envioDesde = 0, enviado = false, enviando = 0, intentos = new Map(), avances = {};
  ['input', 'change', 'click'].forEach(t => document.addEventListener(t, e => { if (e.isTrusted && !e.composedPath().includes(host)) ultimoCambio = Date.now(); }, true));
  const rotulo = b => norm(b.textContent);

  // Camino hasta la oferta: perfil de empresa, inicio y "Publicar oferta". Cada paso se intenta una sola vez por aviso
  function unaVez(paso) {
    const clave = 'psicoeval-bne-' + creado + '-' + paso;
    if (sessionStorage.getItem(clave)) return false;
    sessionStorage.setItem(clave, '1'); return true;
  }
  async function llegar() {
    const ruta = location.pathname;
    // El ingreso con ClaveÚnica ocurre en otro sitio, donde la extensión no actúa: la clave la pone la persona o Chrome
    if (ruta === '/login') {
      const clave = [...document.querySelectorAll('main button,button')].find(b => seVe(b) && letras(b.textContent + ((b.querySelector('img') || {}).alt || '')) === 'claveunica');
      if (clave && unaVez('login')) { decir('Abriendo ClaveÚnica. Ingrese ahí y después sigo solo.'); clave.click(); return; }
      decir('Inicie sesión en la BNE. Después sigo solo.'); return;
    }
    if ((ruta === '/' || ruta === '/home') && unaVez('inicio')) { decir('Abriendo la BNE…'); location.href = document.querySelector('header a[href="/login"],a.bne-header__btn[href="/login"]') ? '/login' : RUTA; return; }
    if (ruta === '/seleccionar-modulo') {
      const empresas = () => [...document.querySelectorAll('main button[aria-label^="Ingresar a "]')].filter(seVe);
      const cerrada = [...document.querySelectorAll('main button[aria-expanded=false]')].find(b => rotulo(b).startsWith('empresa'));
      if (!empresas().length && cerrada && unaVez('abrir')) { cerrada.click(); await esperar(() => empresas().length, 2000); }
      if (empresas().length === 1 && unaVez('perfil')) { decir('Entrando con el perfil de su empresa…'); empresas()[0].click(); return; }
      decir('Elija con qué empresa ingresar. Después sigo solo.'); return;
    }
    if (ruta.startsWith('/postulante')) {
      const menu = document.querySelector('button[aria-label="Abrir menú"]'), cambiar = () => [...document.querySelectorAll('a,button,li,span')].find(x => seVe(x) && rotulo(x) === 'cambiar perfil');
      if (menu && unaVez('cambiar')) { decir('Cambiando al perfil de su empresa…'); menu.click(); const c = await esperar(cambiar, 2000); if (c) c.click(); return; }
      decir('Está en el perfil de trabajador. En el menú, elija Cambiar perfil. Después sigo solo.'); return;
    }
    const ir = ruta === '/empresa/home' && document.querySelector('a[href="' + RUTA + '"]');
    if (ir && unaVez('oferta')) { decir('Abriendo una oferta nueva…'); ir.click(); return; }
    decir(ruta.startsWith('/empresa') ? 'Abra Publicar oferta. La oferta se llena sola.' : 'Inicie sesión en la BNE. Después sigo solo.');
  }

  const ESPERA_ENVIO = 10000;
  async function enviar(b) {
    if (!envioDesde || ultimoCambio > envioDesde) envioDesde = Date.now();   // si la persona toca algo, la espera parte de nuevo
    const falta = Math.ceil((envioDesde + ESPERA_ENVIO - Date.now()) / 1000);
    if (falta > 0) {
      const omitido = CAMPOS.filter(c => !estado.has(c) && !c.centro && !(sinCentro && c.opcional)).map(c => c.nombre);
      decir('La oferta está llena.' + (omitido.length ? ' La BNE no mostró: ' + omitido.join(', ') + '.' : '') + (sinCentro && !estado.has(CAMPOS.find(c => c.centro)) ? ' Va sin la OMIL: no hay un centro activo en ' + aviso.comuna + '.' : '') + ' Se envía a validación en ' + falta + ' s. Presione Pausar para revisarla antes.'); return; }
    // El aviso se borra antes de enviar: así ni una recarga ni otra pestaña lo repiten
    const guardado = await chrome.storage.local.get('creado');
    if (pausado) return;
    enviado = true;
    if (guardado.creado !== creado) { decir('Este aviso ya se usó en otra pestaña. Si quiere enviarlo igual, presione Enviar a validación usted.'); return; }
    await chrome.storage.local.remove(['aviso', 'creado']);
    decir('Enviando a validación…');
    b.click();
    enviando = Date.now();
  }

  // Ventanas que la BNE muestra después de "Enviar a validación": el análisis de la oferta, quién ayudó a prepararla y la confirmación
  const ventanaFinal = () => [...document.querySelectorAll('.p-dialog,[role=dialog]')].filter(seVe).pop();
  function marcarNadie(v) {
    const texto = [...v.querySelectorAll('*')].filter(x => norm(x.textContent) === 'nadie').pop();
    const RADIO = 'input[type=radio],[role=radio]';
    let caja = texto; while (caja && caja !== v && !caja.matches(RADIO) && !caja.querySelector(RADIO)) caja = caja.parentElement;
    if (!caja || caja === v) return null;
    const radios = caja.matches(RADIO) ? [caja] : [...caja.querySelectorAll(RADIO)];
    if (radios.length !== 1) return null;   // no se distingue cuál es la opción
    const marcado = () => radios[0].checked === true || radios[0].getAttribute('aria-checked') === 'true';
    if (!marcado()) radios[0].click();
    return marcado;
  }
  async function terminarEnvio() {
    const v = ventanaFinal(), t = v ? norm(v.innerText) : '';
    const parar = m => { enviando = 0; decir(m); };
    if (t.includes('oferta enviada')) {
      const codigo = (t.match(/\b\d{4}-\d+\b/) || [''])[0];
      enviado = true; enviando = 0;
      await chrome.storage.local.remove(['aviso', 'creado']);
      if (codigo && aviso.vacante) {   // PsicoEval muestra el estado de este aviso junto al cargo
        const { avisos = {} } = await chrome.storage.local.get('avisos');
        if ((avisos[aviso.vacante] || {}).codigo !== codigo) {
          const iso = d => d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
          const inicio = aviso.inicio || iso(new Date()), fin = new Date(inicio + 'T12:00:00');
          fin.setDate(fin.getDate() + (parseInt(aviso.duracion, 10) || 0) * (/semana/.test(aviso.duracion) ? 7 : 1));
          avisos[aviso.vacante] = { codigo, estado: 'Pendiente de validar', enviado: iso(new Date()), inicio, fin: iso(fin), candidatos: 0, visto: Date.now() };
          await chrome.storage.local.set({ avisos });
        }
      }
      decir('Oferta enviada a validación' + (codigo ? ', código ' + codigo : '') + '. Cuando la BNE la apruebe, se publicará.');
      return;
    }
    if (!enviando) return;
    if (/no fue posible enviar|no hemos podido continuar/.test(norm(document.body.innerText))) { parar('La BNE no pudo enviar la oferta. Revise lo que muestra la página.'); return; }
    if (Date.now() - enviando > 60000) { parar('La BNE no confirmó el envío. Revise lo que muestra la página antes de intentarlo de nuevo.'); return; }
    const listo = b => b && !b.disabled && seVe(b);
    if (t.includes('quien te ayudo')) {
      const b = botonDe(v, 'enviar a validacion'); if (!listo(b)) return;
      const marcado = marcarNadie(v);
      if (!marcado || !await esperar(marcado, 1500)) { parar('Elija quién le ayudó con la oferta y presione Enviar a validación.'); return; }
      await pausa(500); if (pausado) return;
      decir('Último paso: enviando a validación…');
      enviando = Date.now(); b.click();
      await esperar(() => { const w = ventanaFinal(); return !w || !norm(w.innerText).includes('quien te ayudo'); }, 20000);
      if (ventanaFinal() === v && norm(v.innerText).includes('quien te ayudo')) parar('La BNE no confirmó el envío. Revise lo que muestra la página antes de intentarlo de nuevo.');
      return;
    }
    if (t.includes('validacion de la oferta')) {
      const b = botonDe(v, 'continuar') || botonDe(v, 'enviar a validacion');
      if (!listo(b) && !listo(botonDe(v, 'ir a corregir'))) return;   // todavía está analizando
      const bien = (/cumple normativa/.test(t) && !/no cumple|texto detectado/.test(t)) || /analisis inteligente no esta disponible/.test(t);
      if (!bien || !listo(b)) { parar('La BNE encontró algo que revisar en la oferta. Corríjalo y presione Enviar a validación usted.'); return; }
      decir('La oferta cumple la normativa. Continuando…');
      await pausa(500); if (pausado) return;
      b.click();
      await esperar(() => { const w = ventanaFinal(); return !w || !norm(w.innerText).includes('validacion de la oferta'); }, 5000);
    }
  }

  async function revisar() {
    await terminarEnvio();
    if (enviado) return;
    const f = formulario();
    if (!f) {
      await llegar();
      return;
    }
    if (f !== form) { form = f; previo = !vacio(document.getElementById('tituloOferta')); envioDesde = 0; sinCentro = false; intentos = new Map(); avances = {}; estado.clear(); pintar(); }
    const aqui = () => CAMPOS.map(c => ({ c, el: control(c) })).filter(x => x.el && visible(x.el));
    for (const { c, el } of aqui()) {
      if (pausado) return;
      const n = intentos.get(c) || 0;
      if (!vacio(el, c)) { if (c.centro) await recordarCentro(el); marcar(c, 'ok'); continue; }   // ya estaba, o la persona lo completó
      if (n >= 2 || ((c.casilla || estado.get(c) === 'ok') && n)) continue;   // la persona lo desmarcó o lo borró: se respeta
      intentos.set(c, n + 1);
      decir('Completando ' + c.nombre + '…');
      caja(el).scrollIntoView({ block: 'center' });
      let ok = false; try { ok = await completar(c, el); } catch (e) {}
      if (c.centro && sinCentro && !ok) pintar(); else marcar(c, ok ? 'ok' : 'manual');
      await pausa(250);
    }
    if (pausado || aqui().some(({ c, el }) => !c.casilla && vacio(el, c) && (intentos.get(c) || 0) < 2 && estado.get(c) !== 'ok')) return;
    const faltan = [...f.querySelectorAll('label')].filter(l => seVe(l) && l.textContent.includes('*') && l.htmlFor).filter(l => { const el = document.getElementById(l.htmlFor); return el && vacio(el); })
      .map(l => l.textContent.replace(/\*/g, '').trim());
    if (faltan.length) { decir('Complete usted: ' + faltan.join(', ') + '. Después sigo solo.'); return; }
    const b = f.querySelector('button[type=submit]');
    if (!b || rotulo(b) !== 'siguiente') {
      const sin = CAMPOS.filter(c => estado.get(c) !== 'ok' && !(c.opcional && !estado.has(c))).map(c => c.nombre);
      if (sin.length) decir('Revise usted: ' + sin.join(', ') + '. Después presione Enviar a validación.');
      // Si el formulario ya traía datos al abrirlo, puede ser otra oferta: no se envía sola
      else if (!aviso.enviar || previo || !b || rotulo(b) !== 'enviar a validacion') decir('La oferta está llena. Revísela y presione Enviar a validación usted.');
      else await enviar(b);
      return;
    }
    if (Date.now() - ultimoCambio < 2500) return;   // la persona está trabajando en el formulario
    const paso = aqui().map(x => x.c.nombre).join();
    avances[paso] = (avances[paso] || 0) + 1;
    if (avances[paso] > 1) { if (avances[paso] > 3) decir('La BNE no avanzó. Revise los avisos del formulario y presione Siguiente usted.'); return; }
    decir('Paso completo. Avanzando…'); await pausa(700);
    if (!pausado && rotulo(b) === 'siguiente') b.click();
  }
  $('.prim').onclick = () => { pausado = !pausado; $('.prim').textContent = pausado ? 'Seguir llenando' : 'Pausar'; decir(pausado ? 'En pausa. No se llena ni avanza nada.' : 'Sigo con lo que falta…'); envioDesde = 0; if (!pausado) avances = {}; };
  $('#min').onclick = () => { const cerrado = $('.p').classList.toggle('min'); $('#min').textContent = cerrado ? 'Ver campos' : 'Ocultar campos'; $('#min').setAttribute('aria-expanded', !cerrado); };
  $('#fin').onclick = async () => { await chrome.storage.local.remove(['aviso', 'creado']); terminado = true; host.remove(); };
  pintar();
  document.documentElement.appendChild(host);
  while (!terminado) {
    if (!pausado && !document.hidden) { try { await revisar(); } catch (e) { decir('No pude seguir en esta página. Use los botones Copiar.'); } }
    await pausa(800);
  }
})();
