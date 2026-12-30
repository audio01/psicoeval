// En la BNE: lee en "Mis ofertas" el estado de los avisos vinculados a un cargo de PsicoEval y, cuando la persona
// lo pide y confirma en PsicoEval, abre "Desactivar oferta" del aviso indicado. No toca ningún otro aviso.
(async function () {
  const RUTA = '/empresa/misOfertas', VIGENCIA = 10 * 60 * 1000;
  const norm = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const pausa = ms => new Promise(r => setTimeout(r, ms));
  async function esperar(f, ms) { for (let t = 0; ; t += 100) { const r = f(); if (r || t >= ms) return r; await pausa(100); } }
  const seVe = el => el.getClientRects().length > 0;
  const TERMINADO = /cerrad|desactivad|rechazad|finalizad|caducad|vencid/;

  // ── Leer la tabla ──
  const tabla = () => document.querySelector('main table');
  const columna = nombre => [...tabla().querySelectorAll('thead tr:first-child th')].findIndex(th => norm(th.textContent).startsWith(nombre));
  function filas() {
    const t = tabla(); if (!t) return [];
    const cod = columna('codigo'), est = columna('estado'), can = columna('candidatos');
    if (cod < 0 || est < 0) return [];
    return [...t.querySelectorAll('tbody tr')].map(tr => {
      const c = tr.children; if (c.length <= Math.max(cod, est)) return null;
      const codigo = (c[cod].textContent.match(/\d{4}-\d+/) || [])[0], texto = tr.textContent;
      const fechas = texto.match(/\d{2}\/\d{2}\/\d{4}/g) || [], cand = can >= 0 && c[can] ? c[can].textContent.match(/\d+/) : null;
      return codigo && { tr, codigo, estado: c[est].textContent.replace(/^\s*estado\s*/i, '').trim().slice(0, 40), inicio: fechas[0] ? fechas[0].split('/').reverse().join('-') : '', fin: fechas[1] ? fechas[1].split('/').reverse().join('-') : '', candidatos: cand ? +cand[0] : null };
    }).filter(Boolean);
  }
  async function guardarEstados() {
    const { avisos } = await chrome.storage.local.get('avisos'); if (!avisos) return;
    let cambio = false;
    filas().forEach(f => Object.values(avisos).filter(a => a.codigo === f.codigo).forEach(a => {
      if (f.estado && (a.estado !== f.estado || a.fin !== f.fin || a.candidatos !== f.candidatos || Date.now() - a.visto > 60000)) {
        Object.assign(a, { estado: f.estado, inicio: f.inicio, fin: f.fin, candidatos: f.candidatos, visto: Date.now() }); cambio = true;
      }
    }));
    if (cambio) await chrome.storage.local.set({ avisos });
  }

  // ── Panel: aparece solo al bajar un aviso ──
  let panel = null, texto = null;
  function decir(t) {
    if (!panel) {
      panel = document.createElement('div'); panel.id = 'psicoeval-bajar';
      panel.style.cssText = 'position:fixed;left:16px;bottom:16px;z-index:2147483000';
      const sh = panel.attachShadow({ mode: 'open' });
      sh.innerHTML = '<style>div{font:13px/1.45 system-ui,sans-serif;color:#14213d;background:#fff;border:1px solid #d5dae6;border-radius:14px;box-shadow:0 12px 40px rgba(20,33,61,.25);padding:13px 14px;width:300px}b{display:block;font-size:14px;margin-bottom:4px}p{margin:0 0 10px;color:#3d4860}button{font:600 12px system-ui,sans-serif;cursor:pointer;border-radius:8px;border:1px solid #d5dae6;background:#fff;color:#14213d;padding:5px 9px}button:focus-visible{outline:2px solid #2747d8;outline-offset:2px}</style><div><b>Bajar aviso</b><p role="status"></p><button>Cerrar</button></div>';
      texto = sh.querySelector('p');
      sh.querySelector('button').onclick = () => { chrome.storage.local.remove('bajar'); panel.remove(); panel = null; bajando = ''; };
      document.documentElement.appendChild(panel);
    }
    if (texto.textContent !== t) texto.textContent = t;
  }

  // ── Bajar un aviso ──
  let bajando = '', buscado = '';
  const terminar = async m => { await chrome.storage.local.remove('bajar'); decir(m); };
  async function bajar(codigo) {
    if (location.pathname !== RUTA) {
      if (location.pathname === '/empresa/home') location.href = RUTA;
      else decir('Inicie sesión con el perfil de su empresa y abra Mis ofertas. Después sigo solo.');
      return;
    }
    if (!await esperar(() => filas().length, 10000)) { decir('Esperando la lista de Mis ofertas…'); return; }
    const fila = () => filas().find(f => f.codigo === codigo);
    if (!fila() && buscado !== codigo) {
      buscado = codigo; decir('Buscando el aviso ' + codigo + '…');
      const i = (tabla().querySelector('thead tr:nth-child(2)') || { children: [] }).children[columna('codigo')], campo = i && i.querySelector('input');
      if (campo) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(campo, codigo);
        campo.dispatchEvent(new Event('input', { bubbles: true }));
        await esperar(fila, 8000);
      }
    }
    const f = fila();
    if (!f) { await terminar('No encontré el aviso ' + codigo + ' en Mis ofertas. Búsquelo y desactívelo usted.'); return; }
    if (TERMINADO.test(norm(f.estado))) { await terminar('El aviso ' + codigo + ' ya no está publicado (' + f.estado + ').'); return; }
    const acciones = [...f.tr.querySelectorAll('button')].find(b => /^acciones/.test(norm(b.getAttribute('aria-label') || b.textContent)));
    const opcion = () => [...document.querySelectorAll('[role=menuitem],.p-menuitem-link,.p-menuitem,li,a,button')].filter(x => seVe(x) && norm(x.textContent) === 'desactivar oferta').pop();
    if (acciones && !opcion()) { f.tr.scrollIntoView({ block: 'center' }); acciones.click(); }
    const o = await esperar(opcion, 3000);
    if (!o) { await terminar('La BNE no muestra Desactivar oferta para el aviso ' + codigo + '. Revíselo en Acciones.'); return; }
    bajando = codigo;
    await terminar('Abrí Desactivar oferta del aviso ' + codigo + '. Si la BNE pide un motivo, elíjalo y confirme.');
    o.click();
  }

  for (;;) {
    if (!document.hidden) try {
      if (location.pathname === RUTA) {
        await guardarEstados();
        const f = bajando && filas().find(x => x.codigo === bajando);
        if (f && TERMINADO.test(norm(f.estado))) { decir('Aviso ' + bajando + ' bajado. Su estado ya está actualizado en PsicoEval.'); bajando = ''; }
      }
      const { bajar: pedido } = await chrome.storage.local.get('bajar');
      if (pedido && Date.now() - pedido.creado > VIGENCIA) await chrome.storage.local.remove('bajar');
      else if (pedido) await bajar(pedido.codigo);
    } catch (e) { if (!chrome.runtime || !chrome.runtime.id) return; }   // la extensión se recargó: esta copia ya no sirve
    await pausa(1000);
  }
})();
