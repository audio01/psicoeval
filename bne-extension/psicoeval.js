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
    return o;
  }

  // Avisos por cargo: { id del cargo: { codigo, estado, fin, candidatos, visto } }
  const ID = /^[0-9a-f-]{36}$/i, CODIGO = /^\d{4}-\d{1,10}$/;
  async function informar() {
    try {
      const { avisos = {} } = await chrome.storage.local.get('avisos');
      window.postMessage({ de: 'psicoeval-bne', tipo: 'avisos', avisos }, location.origin);
    } catch (err) {}
  }
  async function vincular(vacante, codigo) {
    const { avisos = {} } = await chrome.storage.local.get('avisos');
    if (codigo) avisos[vacante] = { codigo, estado: '', fin: '', candidatos: null, visto: 0 }; else delete avisos[vacante];
    await chrome.storage.local.set({ avisos });
  }
  chrome.storage.onChanged.addListener(c => { if (c.avisos) informar(); });

  window.addEventListener('message', async e => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || !m || m.de !== 'psicoeval') return;
    if (m.tipo === 'avisos-pedir') { informar(); return; }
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
