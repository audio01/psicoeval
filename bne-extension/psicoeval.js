// En PsicoEval: avisa que la extensión está instalada, guarda el aviso que prepara el panel y le informa
// el estado de los avisos ya enviados.
// El aviso queda solo en este navegador (chrome.storage.local) hasta que se use en la BNE.
(function () {
  document.documentElement.dataset.bneExt = chrome.runtime.getManifest().version;

  const TEXTO = { puesto: 100, descripcion: 2000, comuna: 80, region: 80, perfil: 60, inicio: 10, incorporacion: 10, duracion: 20, jornada: 40, contrato: 40, nivel: 40, certificado: 20, estudios: 80, curso: 80, vacante: 40 };
  const NUMERO = ['vacantes', 'sueldo'];
  const SI_NO = ['mostrarSueldo', 'confidencial', 'enviar', 'omil'];

  function limpiar(a) {
    const o = {};
    Object.keys(TEXTO).forEach(k => { o[k] = typeof a[k] === 'string' ? a[k].slice(0, TEXTO[k]) : ''; });
    NUMERO.forEach(k => { o[k] = Number.isFinite(a[k]) && a[k] > 0 ? Math.round(a[k]) : null; });
    SI_NO.forEach(k => { o[k] = a[k] === true; });
    o.preguntas = (Array.isArray(a.preguntas) ? a.preguntas : []).slice(0, 10).filter(p => p && typeof p.texto === 'string' && p.texto.trim())
      .map(p => ({ texto: p.texto.trim().slice(0, 150), tipo: p.tipo === 'si_no' ? 'si_no' : 'texto' }));
    return o;
  }

  // Avisos por cargo: { id del cargo: { codigo, estado, enviado, inicio, fin, candidatos, visto } }. codigo '' = desvinculado
  const ID = /^[0-9a-f-]{36}$/i, CODIGO = /^\d{4}-\d{1,10}$/;
  async function informar() {
    try {
      const { avisos = {} } = await chrome.storage.local.get('avisos');
      window.postMessage({ de: 'psicoeval-bne', tipo: 'avisos', avisos }, location.origin);
    } catch (err) {}
  }
  async function vincular(vacante, codigo) {
    const { avisos = {} } = await chrome.storage.local.get('avisos');
    avisos[vacante] = { codigo, estado: '', enviado: '', inicio: '', fin: '', candidatos: null, visto: Date.now() };
    await chrome.storage.local.set({ avisos });
  }
  // Registro que PsicoEval tiene en el servidor (puede venir de otro computador): se toma lo más reciente
  async function recibir(del) {
    const { avisos = {} } = await chrome.storage.local.get('avisos'), t = (x, n) => typeof x === 'string' ? x.slice(0, n) : '';
    let cambio = false;
    Object.keys(del || {}).slice(0, 2000).forEach(id => {
      const a = del[id];
      if (!ID.test(id) || !a || !(a.codigo === '' || CODIGO.test(a.codigo)) || !(a.visto > ((avisos[id] || {}).visto || 0)) || a.visto > Date.now() + 86400000) return;
      avisos[id] = { codigo: a.codigo, estado: t(a.estado, 40), enviado: t(a.enviado, 10), inicio: t(a.inicio, 10), fin: t(a.fin, 10), candidatos: Number.isFinite(a.candidatos) ? a.candidatos : null, visto: a.visto };
      cambio = true;
    });
    if (cambio) await chrome.storage.local.set({ avisos });
  }
  chrome.storage.onChanged.addListener(c => { if (c.avisos) informar(); });

  window.addEventListener('message', async e => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || !m || m.de !== 'psicoeval') return;
    if (m.tipo === 'avisos-pedir') { try { await recibir(m.avisos); } catch (err) {} informar(); return; }
    if (m.tipo === 'aviso-vincular' && ID.test(m.vacante) && (m.codigo === '' || CODIGO.test(m.codigo))) { vincular(m.vacante, m.codigo); return; }
    if (m.tipo === 'aviso-bajar' && CODIGO.test(m.codigo)) {
      let ok = true;
      try { await chrome.storage.local.set({ bajar: { codigo: m.codigo, creado: Date.now() } }); } catch (err) { ok = false; }
      window.postMessage({ de: 'psicoeval-bne', tipo: 'bajar-guardado', ok }, location.origin);
      return;
    }
    if (m.tipo !== 'aviso-bne' || !m.aviso) return;
    let ok = true;
    try { await chrome.storage.local.set({ aviso: limpiar(m.aviso), creado: Date.now() }); } catch (err) { ok = false; }
    window.postMessage({ de: 'psicoeval-bne', tipo: 'aviso-guardado', ok }, location.origin);
  });
})();
