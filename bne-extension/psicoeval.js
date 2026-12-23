// En PsicoEval: avisa que la extensión está instalada y guarda el aviso que prepara el panel.
// El aviso queda solo en este navegador (chrome.storage.local) hasta que se use en la BNE.
(function () {
  document.documentElement.dataset.bneExt = chrome.runtime.getManifest().version;

  const TEXTO = { puesto: 100, descripcion: 2000, comuna: 80, region: 80, perfil: 60, inicio: 10, incorporacion: 10, duracion: 20, jornada: 40, contrato: 40, nivel: 40, certificado: 20, estudios: 80, curso: 80 };
  const NUMERO = ['vacantes', 'sueldo'];
  const SI_NO = ['mostrarSueldo', 'confidencial', 'enviar'];

  function limpiar(a) {
    const o = {};
    Object.keys(TEXTO).forEach(k => { o[k] = typeof a[k] === 'string' ? a[k].slice(0, TEXTO[k]) : ''; });
    NUMERO.forEach(k => { o[k] = Number.isFinite(a[k]) && a[k] > 0 ? Math.round(a[k]) : null; });
    SI_NO.forEach(k => { o[k] = a[k] === true; });
    return o;
  }

  window.addEventListener('message', async e => {
    const m = e.data;
    if (e.source !== window || e.origin !== location.origin || !m || m.de !== 'psicoeval' || m.tipo !== 'aviso-bne' || !m.aviso) return;
    let ok = true;
    try { await chrome.storage.local.set({ aviso: limpiar(m.aviso), creado: Date.now() }); } catch (err) { ok = false; }
    window.postMessage({ de: 'psicoeval-bne', tipo: 'aviso-guardado', ok }, location.origin);
  });
})();
