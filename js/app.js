let bancoDados = { relogios: [], caixas: [], ex_colecao: [], sobre: null };
    let fileSha = "";
    let abaAtiva = 'relogios';
    let modoVisualizacao = localStorage.getItem('mywatches_view_mode') || 'grid-1';
    let pendingChanges = { temPendencia: false, fotosParaEnviar: [], fotosParaExcluir: [], videosParaEnviar: [], videosParaExcluir: [] };
    let fotosRelogioAtual = [], fotosRelogioExcluir = [], fotosCaixaAtual = [], fotosCaixaExcluir = [];
    let videoRelogioAtual = null, videoRelogioExcluir = null, videoFileParaUpload = null;
    let chartMarcasInst = null, chartTiposInst = null, chartValoresInst = null, chartMovimentosInst = null, chartTimelineInst = null;
    let modoTimelineAtual = 'mes'; // Inicia em mês para dar visual rico
    let cacheRelogiosDashboard = [];
    let deferredPrompt = null;
    let debounceSearchTimer = null;
    let filtroPillAtivo = 'todos';
// --- CONTROLE DE MODO VISITANTE ---
// Visitante = link compartilhado (?share) OU aparelho sem o token do dono salvo.
// Assim, quem abre o endereço público vê só a vitrine; o dono desbloqueia a
// edição salvando o token nas configurações deste aparelho.
const urlParams = new URLSearchParams(window.location.search);
const linkCompartilhado = urlParams.has('share');
const temAcessoDono = !!(localStorage.getItem('gh_token') || '').trim();
const modoVisitante = linkCompartilhado || !temAcessoDono;

let _toastTimer = null;
function mostrarToast(mensagem) {
  const toast = document.getElementById('toast');
  if (!toast) { alert(mensagem); return; }
  toast.textContent = mensagem;
  toast.classList.add('toast-visivel');
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => toast.classList.remove('toast-visivel'), 3200);
}

async function copiarLinkCompartilhamento() {
  const urlLimpa = `${window.location.origin}${window.location.pathname}?share=true`;
  const texto = 'Minha coleção de relógios no MyWatches (modo vitrine, sem valores):';
  // No celular, abre a folha de compartilhamento do sistema quando existe
  if (navigator.share) {
    try {
      await navigator.share({ title: 'MyWatches', text: texto, url: urlLimpa });
      return;
    } catch (e) {
      if (e && e.name === 'AbortError') return; // usuário desistiu: sem aviso
    }
  }
  try {
    await navigator.clipboard.writeText(urlLimpa);
    mostrarToast('Link da vitrine copiado. Quem abrir não vê edição nem valores.');
    return;
  } catch (e) { /* segue para o plano B */ }
  try {
    const campo = document.createElement('textarea');
    campo.value = urlLimpa;
    campo.setAttribute('readonly', '');
    campo.style.position = 'fixed';
    campo.style.opacity = '0';
    document.body.appendChild(campo);
    campo.select();
    const copiou = document.execCommand('copy');
    campo.remove();
    if (copiou) {
      mostrarToast('Link da vitrine copiado. Quem abrir não vê edição nem valores.');
      return;
    }
  } catch (e) { /* segue para o plano C */ }
  prompt('Copie o link abaixo para compartilhar:', urlLimpa);
}

// Aplica as travas visuais do visitante. As travas de função ficam em cada
// ação de edição (defesa em profundidade), e o CSS esconde o restante.
function aplicarModoVisitante() {
  document.body.classList.toggle('modo-visitante', modoVisitante);
  if (!modoVisitante) return;
  document.getElementById('btn-sync-all')?.classList.add('hidden');
  document.getElementById('btn-adicionar-principal')?.classList.add('hidden');
  const btnConfig = document.getElementById('btn-configuracoes');
  if (linkCompartilhado) {
    // Link de vitrine: no menu de três pontinhos só fica o modo claro/escuro
    btnConfig?.classList.add('hidden');
    document.getElementById('btn-compartilhar-acervo')?.classList.add('hidden');
  } else if (btnConfig) {
    // Aparelho sem token: o item do menu é a porta de entrada do dono
    btnConfig.setAttribute('aria-label', 'Acesso do dono');
    btnConfig.title = 'Acesso do dono (salvar token para editar)';
    const rotulo = document.getElementById('label-configuracoes');
    if (rotulo) rotulo.textContent = 'Acesso do dono';
  }
  // Ordenar por valor entregaria a faixa de preços: fora para visitante
  const selectOrdem = document.getElementById('sort-select');
  if (selectOrdem) {
    selectOrdem.querySelectorAll('option[value="valor_desc"], option[value="valor_asc"]').forEach(o => o.remove());
    if (selectOrdem.value === 'valor_desc' || selectOrdem.value === 'valor_asc') selectOrdem.value = 'data_desc';
  }
}
    // INDEXEDDB PARA PERSISTÊNCIA OFFLINE/DRAFTS
    const DB_NAME = 'MyWatchesDB';
    const DB_VERSION = 1;
    function abrirDB() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NAME, DB_VERSION);
        req.onupgradeneeded = (e) => {
          const db = e.target.result;
          if (!db.objectStoreNames.contains('app_state')) {
            db.createObjectStore('app_state', { keyPath: 'chave' });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    async function salvarEstadoLocalIndexedDB() {
      try {
        const db = await abrirDB();
        const tx = db.transaction('app_state', 'readwrite');
        const store = tx.objectStore('app_state');
        store.put({ chave: 'bancoDados', valor: bancoDados });
        store.put({ chave: 'pendingChanges', valor: pendingChanges });
      } catch (err) {
        console.warn('Erro ao persistir no IndexedDB:', err);
      }
    }
    async function restaurarEstadoLocalIndexedDB() {
      try {
        const db = await abrirDB();
        const tx = db.transaction('app_state', 'readonly');
        const store = tx.objectStore('app_state');
        const getBanco = () => new Promise(res => { const r = store.get('bancoDados'); r.onsuccess = () => res(r.result?.valor); });
        const getPend = () => new Promise(res => { const r = store.get('pendingChanges'); r.onsuccess = () => res(r.result?.valor); });
        
        const b = await getBanco();
        const p = await getPend();
        return { bancoLocal: b, pendenciasLocais: p };
      } catch (err) {
        return { bancoLocal: null, pendenciasLocais: null };
      }
    }
    async function limparEstadoLocalIndexedDB() {
      try {
        const db = await abrirDB();
        const tx = db.transaction('app_state', 'readwrite');
        tx.objectStore('app_state').clear();
      } catch (err) {}
    }
// HELPERS PARA ANIMAÇÃO DE MODAIS
const _focoAntesDoModal = {};

function abrirModalSuave(modalId) {
  const el = document.getElementById(modalId);
  if (!el) return;
  _focoAntesDoModal[modalId] = document.activeElement;
  el.classList.remove('hidden');
  el.classList.remove('modal-closed');
  el.scrollTop = 0;
  el.querySelectorAll('.modal-dialog, .overflow-y-auto').forEach(n => { n.scrollTop = 0; });
  if (window.lucide) lucide.createIcons();
  const dlg = el.querySelector('[role="dialog"]') || el;
  if (!dlg.hasAttribute('tabindex')) dlg.setAttribute('tabindex', '-1');
  setTimeout(() => dlg.focus({ preventScroll: true }), 30);
  if (modalId === 'modal-cadastro') {
    if (typeof sincronizarRatings === 'function') sincronizarRatings();
    if (typeof atualizarCampoNumeracao === 'function') atualizarCampoNumeracao();
  }
}

function fecharModalSuave(modalId) {
  const el = document.getElementById(modalId);
  if (!el) return;
  el.classList.add('modal-closed');
  el.classList.add('hidden');
  const anterior = _focoAntesDoModal[modalId];
  delete _focoAntesDoModal[modalId];
  if (anterior && anterior.focus && document.contains(anterior)) anterior.focus({ preventScroll: true });
}

    // Carrega uma biblioteca externa só quando ela é realmente necessária
    const _scriptsCarregados = {};
    function carregarScriptUmaVez(src, nomeGlobal) {
      if (window[nomeGlobal]) return Promise.resolve(true);
      if (_scriptsCarregados[src]) return _scriptsCarregados[src];
      _scriptsCarregados[src] = new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = src;
        script.async = true;
        script.onload = () => resolve(!!window[nomeGlobal]);
        script.onerror = () => { delete _scriptsCarregados[src]; resolve(false); };
        document.head.appendChild(script);
      });
      return _scriptsCarregados[src];
    }
    const garantirChartJs = () => carregarScriptUmaVez(
      'https://cdn.jsdelivr.net/npm/chart.js@4.5.0/dist/chart.umd.js', 'Chart');
    const garantirHeic2Any = () => carregarScriptUmaVez(
      'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js', 'heic2any');

    const CONFIG = { 
      user: localStorage.getItem('gh_user') || 'tacio-araujo', 
      repo: localStorage.getItem('gh_repo') || 'MyWatches', 
      token: localStorage.getItem('gh_token') || '',
      geminiKey: localStorage.getItem('gemini_key') || '',
      groqKey: localStorage.getItem('groq_key') || ''
    };

    function salvarConfig(e) {
      e.preventDefault();
      CONFIG.user = document.getElementById('cfg-user').value.trim();
      CONFIG.repo = document.getElementById('cfg-repo').value.trim();
      CONFIG.token = document.getElementById('cfg-token').value.trim();
      CONFIG.geminiKey = document.getElementById('cfg-gemini-key').value.trim();
      CONFIG.groqKey = document.getElementById('cfg-groq-key').value.trim();
      
      localStorage.setItem('gh_user', CONFIG.user);
      localStorage.setItem('gh_repo', CONFIG.repo);
      localStorage.setItem('gh_token', CONFIG.token);
      localStorage.setItem('gemini_key', CONFIG.geminiKey);
      localStorage.setItem('groq_key', CONFIG.groqKey);
      
      fecharModalConfig();
      const virouDono = !!CONFIG.token && modoVisitante && !linkCompartilhado;
      alert(virouDono
        ? "Credenciais salvas! Este aparelho agora está em modo dono, com edição liberada."
        : "Credenciais salvas com sucesso!");
      if (virouDono) window.location.reload();
    }

    function abrirModalConfig() {
      document.getElementById('cfg-user').value = CONFIG.user;
      document.getElementById('cfg-repo').value = CONFIG.repo;
      document.getElementById('cfg-token').value = CONFIG.token;
      document.getElementById('cfg-gemini-key').value = CONFIG.geminiKey;
      document.getElementById('cfg-groq-key').value = CONFIG.groqKey;
      abrirModalSuave('modal-config');
    }
    function fecharModalConfig() { fecharModalSuave('modal-config'); }
    window.addEventListener('beforeunload', (e) => {
      if (pendingChanges.temPendencia) { 
        e.preventDefault(); 
        e.returnValue = 'Existem alterações pendentes não sincronizadas com o GitHub. Deseja realmente sair?'; 
        return e.returnValue; 
      }
    });

    function atualizarStatusPendencias(alterado = true) {
      pendingChanges.temPendencia = alterado;
      const btnSync = document.getElementById('btn-sync-all');
      const badgeCount = document.getElementById('badge-sync-count');
      const totalPendencias = (
        pendingChanges.fotosParaEnviar.length + 
        pendingChanges.fotosParaExcluir.length +
        (pendingChanges.videosParaEnviar?.length || 0) +
        (pendingChanges.videosParaExcluir?.length || 0)
      ) || (alterado ? 1 : 0);

      if (alterado) { 
        btnSync.classList.remove('hidden'); 
        btnSync.classList.add('flex'); 
        badgeCount.innerText = totalPendencias; 
      } else { 
        btnSync.classList.add('hidden'); 
        btnSync.classList.remove('flex'); 
      }
    }

    function definirModoVisualizacao(modo) { 
      modoVisualizacao = modo; 
      localStorage.setItem('mywatches_view_mode', modo); 
      atualizarBotoesModoVisualizacao(); 
      aplicarFiltrosEOrdem();
      renderCaixas();
    }

    function atualizarBotoesModoVisualizacao() {
      ['grid-1','grid-2','grid-3','list'].forEach(m => {
        const btn = document.getElementById(`btn-view-${m}`);
        if (!btn) return;
        btn.className = (m === modoVisualizacao) ? "p-1 sm:p-1.5 rounded transition text-xs font-semibold bg-sky-500 text-slate-950 shadow-sm" : "p-1 sm:p-1.5 rounded transition text-xs font-semibold text-slate-500 dark:text-slate-400 hover:text-sky-600 dark:hover:text-sky-300";
      });
    }

    // ----- Tema claro/escuro (padrão: escuro; escolha salva no aparelho) -----
    function aplicarTema(tema, salvar) {
      const claro = tema === 'light';
      document.documentElement.classList.toggle('dark', !claro);
      document.getElementById('meta-theme-color')?.setAttribute('content', claro ? '#f8fafc' : '#03060a');
      if (salvar) { try { localStorage.setItem('theme', claro ? 'light' : 'dark'); } catch (e) {} }
      atualizarRotuloTema();
    }
    function atualizarRotuloTema() {
      const claro = !document.documentElement.classList.contains('dark');
      const rotulo = document.getElementById('label-tema');
      if (rotulo) rotulo.textContent = claro ? 'Modo escuro' : 'Modo claro';
    }
    function inicializarTema() {
      let temaSalvo = null;
      try { temaSalvo = localStorage.getItem('theme'); } catch (e) {}
      aplicarTema(temaSalvo === 'light' ? 'light' : 'dark', false);
    }
    function alternarTema() {
      const claro = !document.documentElement.classList.contains('dark');
      aplicarTema(claro ? 'dark' : 'light', true);
      // Gráficos do painel Geral têm cores próprias por tema: redesenha se estiver aberto
      if (abaAtiva === 'geral' && typeof carregarDashboardGeral === 'function') carregarDashboardGeral();
    }

    // ----- Menu de três pontinhos do cabeçalho -----
    function fecharMenuTresPontos() {
      document.getElementById('menu-tres-pontos')?.classList.add('hidden');
      document.getElementById('btn-menu-tres-pontos')?.setAttribute('aria-expanded', 'false');
    }
    function alternarMenuTresPontos() {
      const menu = document.getElementById('menu-tres-pontos');
      if (!menu) return;
      const vaiAbrir = menu.classList.contains('hidden');
      menu.classList.toggle('hidden', !vaiAbrir);
      document.getElementById('btn-menu-tres-pontos')?.setAttribute('aria-expanded', vaiAbrir ? 'true' : 'false');
      if (vaiAbrir && window.lucide) lucide.createIcons();
    }
    // Fecha ao clicar fora, ao escolher um item ou apertar Esc
    document.addEventListener('click', (e) => {
      const wrap = document.getElementById('menu-tres-pontos-wrap');
      if (!wrap || wrap.contains(e.target)) {
        if (e.target.closest && e.target.closest('.item-menu-tres-pontos')) fecharMenuTresPontos();
        return;
      }
      fecharMenuTresPontos();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const menu = document.getElementById('menu-tres-pontos');
      if (menu && !menu.classList.contains('hidden')) {
        fecharMenuTresPontos();
        document.getElementById('btn-menu-tres-pontos')?.focus({ preventScroll: true });
      }
    });
    // ----- Busca recolhível: só a lupa; abre o campo com foco -----
    // Fechar (X, lupa de novo ou Esc no campo) limpa o texto e reaplica os filtros.
    function alternarBusca() {
      const wrap = document.getElementById('busca-wrap');
      if (!wrap) return;
      if (wrap.classList.contains('hidden')) {
        wrap.classList.remove('hidden');
        document.getElementById('controles-relogios')?.classList.add('busca-aberta');
        const btn = document.getElementById('btn-busca');
        btn?.setAttribute('aria-expanded', 'true');
        btn?.setAttribute('aria-label', 'Fechar busca');
        btn?.classList.add('busca-ativa');
        if (window.lucide) lucide.createIcons();
        requestAnimationFrame(() => document.getElementById('search')?.focus({ preventScroll: true }));
      } else {
        fecharBusca();
      }
    }
    function fecharBusca() {
      const wrap = document.getElementById('busca-wrap');
      const campo = document.getElementById('search');
      const tinhaTexto = !!(campo && campo.value);
      if (campo) campo.value = '';
      wrap?.classList.add('hidden');
      document.getElementById('controles-relogios')?.classList.remove('busca-aberta');
      const btn = document.getElementById('btn-busca');
      btn?.setAttribute('aria-expanded', 'false');
      btn?.setAttribute('aria-label', 'Abrir busca');
      btn?.classList.remove('busca-ativa');
      clearTimeout(debounceSearchTimer);
      if (tinhaTexto) aplicarFiltrosEOrdem();
    }
    document.getElementById('search')?.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); fecharBusca(); }
    });

    // Tema, rótulos e travas do menu já valem na abertura (antes dos dados chegarem)
    inicializarTema();
    aplicarModoVisitante();
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault(); 
      deferredPrompt = e;
      const btn = document.getElementById('btn-pwa-install');
      if (btn) btn.classList.remove('hidden');
    });

    function instalarPWA() {
      if (!deferredPrompt) return;
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then((choiceResult) => {
        if (choiceResult.outcome === 'accepted') { 
          const btn = document.getElementById('btn-pwa-install'); 
        if (btn) btn.classList.add('hidden');         }
        deferredPrompt = null;
      });    }

    function formatarData(dataStr) {
      if (!dataStr) return "N/A";
      const partes = dataStr.split('-');
      if (partes.length === 3) return `${partes[2]}/${partes[1]}/${partes[0]}`;
      return dataStr;    }

    function classificarAquisicao(r) {
      if (r.tipo_aquisicao === 'compra' || r.tipo_aquisicao === 'presente') return r.tipo_aquisicao;
      const origem = ((r.origem || '') + '').toLowerCase();
      if (origem.includes('presente') || origem.includes('ganh') || origem.includes('gift') || origem.includes('dado por') || origem.includes('recebi')) return 'presente';
      return 'compra';    }

    function atualizarLabelValor() {
      const tipo = document.getElementById('tipo-aquisicao').value;
      const label = document.getElementById('label-valor');
      const origem = document.getElementById('origem');
      if (tipo === 'presente') { 
        label.innerText = 'Valor Estimado / Atribuído (R$)'; 
        origem.placeholder = 'Quem te deu?'; 
      } else { 
        label.innerText = 'Valor Pago (R$)'; 
        origem.placeholder = 'Onde comprou / Origem';       }    }

    function alternarAba(aba) {
      abaAtiva = aba;
      const btnRelogios = document.getElementById('tab-btn-relogios'), 
            btnCaixas = document.getElementById('tab-btn-caixas'), 
            btnGeral = document.getElementById('tab-btn-geral'), 
            btnGaleria = document.getElementById('tab-btn-galeria'),
            btnExColecao = document.getElementById('tab-btn-ex-colecao'),
            btnSobre = document.getElementById('tab-btn-sobre');

      const badgeRelogios = document.getElementById('badge-count-relogios'), 
            badgeCaixas = document.getElementById('badge-count-caixas'),
            badgeExColecao = document.getElementById('badge-count-ex-colecao');

      const viewRelogios = document.getElementById('view-relogios'), 
            viewCaixas = document.getElementById('view-caixas'), 
            viewGeral = document.getElementById('view-geral'), 
            viewGaleria = document.getElementById('view-galeria'),
            viewExColecao = document.getElementById('view-ex-colecao'),
            viewSobre = document.getElementById('view-sobre');

      const controlesRelogios = document.getElementById('controles-relogios');
      const pillsFiltros = document.getElementById('pills-filtros');
      const labelBtn = document.getElementById('label-btn-adicionar');
      const containerBtnAdicionar = labelBtn ? labelBtn.closest('button') : null;

      const estiloBaseInativo = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-slate-200 dark:border-[#1b2f4d] bg-white dark:bg-[#070e1a] text-slate-600 dark:text-slate-400 hover:border-slate-400";
      const estiloAtivoRelogios = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-sky-500 bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 shadow-[0_0_15px_rgba(56,189,248,0.2)]";
      const estiloAtivoCaixas = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 shadow-[0_0_15px_rgba(245,158,11,0.2)]";
      const estiloAtivoGeral = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 shadow-[0_0_15px_rgba(160,185,129,0.2)]";
      const estiloAtivoGaleria = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-purple-500 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 shadow-[0_0_15px_rgba(168,85,247,0.2)]";
      const estiloAtivoExColecao = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-slate-400 bg-slate-100 dark:bg-slate-800/60 text-slate-800 dark:text-slate-200 shadow-[0_0_15px_rgba(148,163,184,0.15)]";
      const estiloAtivoSobre = "flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg text-xs font-semibold uppercase tracking-wider transition border border-rose-500 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 shadow-[0_0_15px_rgba(244,63,94,0.2)]";

      // Aplica classes de abas
      if (btnRelogios) btnRelogios.className = aba === 'relogios' ? estiloAtivoRelogios : estiloBaseInativo;
      if (btnCaixas) btnCaixas.className = aba === 'caixas' ? estiloAtivoCaixas : estiloBaseInativo;
      if (btnGeral) btnGeral.className = aba === 'geral' ? estiloAtivoGeral : estiloBaseInativo;
      if (btnGaleria) btnGaleria.className = aba === 'galeria' ? estiloAtivoGaleria : estiloBaseInativo;
      if (btnExColecao) btnExColecao.className = aba === 'ex-colecao' ? estiloAtivoExColecao : estiloBaseInativo;
      if (btnSobre) btnSobre.className = aba === 'sobre' ? estiloAtivoSobre : estiloBaseInativo;

      // Badges
      if (badgeRelogios) badgeRelogios.className = aba === 'relogios' ? "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-sky-500 text-white dark:text-slate-950 font-bold" : "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
      if (badgeCaixas) badgeCaixas.className = aba === 'caixas' ? "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-amber-500 text-white dark:text-slate-950 font-bold" : "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300";
      if (badgeExColecao) badgeExColecao.className = aba === 'ex-colecao' ? "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-slate-500 text-white font-bold" : "ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300";

      // Exibição de Views
      if (viewRelogios) viewRelogios.classList.toggle('hidden', aba !== 'relogios');
      if (viewCaixas) viewCaixas.classList.toggle('hidden', aba !== 'caixas');      
      if (viewGeral) viewGeral.classList.toggle('hidden', aba !== 'geral');
      if (viewGaleria) viewGaleria.classList.toggle('hidden', aba !== 'galeria');
      if (viewExColecao) viewExColecao.classList.toggle('hidden', aba !== 'ex-colecao');
      if (viewSobre) viewSobre.classList.toggle('hidden', aba !== 'sobre');

      // Controles e filtros (só aparecem na aba relógios)
      if (controlesRelogios) controlesRelogios.classList.toggle('hidden', aba !== 'relogios');
      if (pillsFiltros) pillsFiltros.classList.toggle('hidden', aba !== 'relogios');

      // Botão de adicionar
      if (labelBtn) {
        if (aba === 'relogios') labelBtn.innerText = "Adicionar Relógio";
        else if (aba === 'caixas') labelBtn.innerText = "Adicionar Caixa";
        else if (aba === 'ex-colecao') labelBtn.innerText = (arquivoEstado.sub === 'presentes') ? "Adicionar presente" : "Adicionar ao Arquivo";
        else labelBtn.innerText = "Novo Item";
      }

      // Oculta o botão adicionar em abas que não têm criação rápida
      // Se estiver em Geral ou Sobre, oculta o botão de adicionar para a tela ficar limpa
      if (containerBtnAdicionar) {
        containerBtnAdicionar.classList.toggle('hidden', modoVisitante || aba === 'geral' || aba === 'sobre' || aba === 'galeria');
      }

      // Execuções específicas de cada aba
      if (aba === 'geral' && typeof carregarDashboardGeral === 'function') carregarDashboardGeral();
      if (aba === 'galeria' && typeof renderizarGaleria === 'function') renderizarGaleria();
      if (aba === 'ex-colecao' && typeof renderizarExColecao === 'function') renderizarExColecao();
      if (aba === 'sobre' && typeof renderizarSobre === 'function') { renderizarSobre(); animarTituloSobre(); }

      if (window.lucide) lucide.createIcons();
    }

    function acaoBotaoAdicionar() {
      if (modoVisitante) return;
      if (abaAtiva === 'caixas') {
        abrirModalCaixa();
      } else if (abaAtiva === 'ex-colecao') {
        if (arquivoEstado.sub === 'presentes') abrirModalPresenteDado(); else abrirModalExColecao();
      } else {
        if (abaAtiva !== 'relogios') alternarAba('relogios');
        abrirModalCadastro();
      }
    }

  async function carregarDados() {
      const tempoInicioCarregamento = Date.now();
      await splashStatus('Abrindo sua coleção ...', 10);
      const { bancoLocal, pendenciasLocais } = await restaurarEstadoLocalIndexedDB();
      if (pendenciasLocais && pendenciasLocais.temPendencia && bancoLocal) {
        await splashStatus('Recuperando alterações pendentes ...', 40);
        bancoDados = bancoLocal;
        pendingChanges = pendenciasLocais;
        atualizarStatusPendencias(true);
      } else {
        try {
          await splashStatus('Lendo a coleção ...', 25);
          const resLocal = await fetch('relogios.json', { cache: 'no-cache' });
          if (!resLocal.ok) throw new Error(`relogios.json não abriu (HTTP ${resLocal.status})`);
          const json = await resLocal.json();
          await splashStatus(`Organizando ${(Array.isArray(json) ? json : (json.relogios || [])).length} relógios ...`, 45);
          processarDadosRecebidos(json);
        } catch (e) {
          console.error('Falha ao ler relogios.json local:', e);
          try {
            await splashStatus('Conectando ao GitHub ...', 35);
            const res = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/relogios.json`);
            if (!res.ok) throw new Error(`API do GitHub respondeu HTTP ${res.status}`);
            const data = await res.json();
            fileSha = data.sha;
            const decoded = decodeURIComponent(escape(atob(data.content)));
            await splashStatus('Organizando a coleção ...', 45);
            processarDadosRecebidos(JSON.parse(decoded));
          } catch (err) {
            console.error('Falha ao ler relogios.json pela API:', err);
            bancoDados = { relogios: [], caixas: [], ex_colecao: [], sobre: null };
            alert(`Não foi possível carregar os dados.\n\nArquivo do site: ${e.message}\nGitHub: ${err.message}`);
          }
        }

      }
      atualizarBotoesModoVisualizacao();
      atualizarBotoesFiltroGaleria();
      renderizarPillsFiltros();
      renderizarTudo();
      alternarAba('relogios');
      
      aplicarModoVisitante();

      await finalizarSplash();

      // Esconder splash screen (a duração agora vem das mensagens de status)
      const splash = document.getElementById('app-splash-loader');
      if (splash) {
        const tempoDecorrido = Date.now() - tempoInicioCarregamento;
        const tempoRestante = 0;
        setTimeout(() => {
          splash.classList.add('opacity-0'); if (typeof animarContadoresAbas === 'function') animarContadoresAbas();
          setTimeout(() => splash.classList.add('hidden'), 700);
        }, tempoRestante);
      }
    } // <-- Fecha carregarDados aqui

    function abrirModalCaixa() {
      if (modoVisitante) return;

      document.getElementById('form-caixa').reset();
      document.getElementById('edit-caixa-id').value = '';
      document.getElementById('modal-caixa-title').innerText = "Cadastrar Caixa";
      document.getElementById('btn-salvar-caixa').innerText = "Salvar Nova Caixa";
      const btnDel = document.getElementById('btn-excluir-modal-caixa');
      if (btnDel) {
        btnDel.classList.add('hidden');
        btnDel.classList.remove('flex');
      }
      fotosCaixaAtual = []; fotosCaixaExcluir = [];
      renderGerenciadorFotosCaixa();
      abrirModalSuave('modal-caixa');
    }
    function fecharModalCaixa() { fecharModalSuave('modal-caixa'); }

    function editarCaixa(id) {
      if (modoVisitante) return;
      const c = bancoDados.caixas.find(item => item.id === id);
      if (!c) return;
      
      const fileInp = document.getElementById('caixa-fotos-files');
      if (fileInp) fileInp.value = '';

      document.getElementById('modal-caixa-title').innerText = `Editar Caixa: ${c.nome}`;
      document.getElementById('btn-salvar-caixa').innerText = "Salvar Alterações";
      document.getElementById('edit-caixa-id').value = c.id;

      const btnDel = document.getElementById('btn-excluir-modal-caixa');
      if (btnDel) {
      btnDel.classList.remove('hidden');
      btnDel.classList.add('flex');      }
      document.getElementById('caixa-nome').value = c.nome || '';
      document.getElementById('caixa-capacidade').value = c.capacidade || '';
      document.getElementById('caixa-data').value = c.data_aquisicao || '';
      document.getElementById('caixa-status').value = c.status || '';
      document.getElementById('caixa-obs').value = c.observacoes || '';
      fotosCaixaAtual = [...(c.fotos || [])];
      fotosCaixaExcluir = [];
      renderGerenciadorFotosCaixa();
      abrirModalSuave('modal-caixa');
      lucide.createIcons();
    }

    function excluirCaixaModalAtual() {
      if (modoVisitante) return;
      const id = document.getElementById('edit-caixa-id').value;
      if (!id) return;
      fecharModalCaixa();
      removerCaixa(id);    
    }
    function abrirDetalhesCaixa(id) {
      const c = bancoDados.caixas.find(item => item.id === id);
      if (!c) return;
      document.getElementById('detalhe-marca').innerText = 'Estojo / Caixa';
      document.getElementById('detalhe-modelo').innerText = c.nome;
      document.getElementById('detalhe-foto').src = (c.fotos && c.fotos[0]) ? miniatura(c.fotos[0], 800) : 'https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto';
      document.getElementById('btn-ver-todas-fotos').onclick = () => { fecharModalDetalhes(); abrirGaleriaCaixa(c.id, { tipo: 'caixa', id: c.id }); };
      const grid = document.getElementById('detalhes-grid');
      const campos = [
        { label: 'Capacidade Total', valor: `${c.capacidade || 0} slots`, destaque: true },
        { label: 'Status Atual', valor: c.status || 'Ativa' },
        { label: 'Data de Aquisição', valor: formatarData(c.data_aquisicao) },
        { label: 'Total de Registros/Fotos', valor: `${(c.fotos || []).length} fotos` }
      ];
      grid.innerHTML = campos.map(item => `
        <div class="flex justify-between py-1 border-b border-slate-200 dark:border-[#14233a]">
          <span class="text-slate-500 dark:text-slate-400">${item.label}:</span>
          <span class="${item.destaque ? 'text-amber-500 font-semibold' : 'text-slate-800 dark:text-slate-100'}">${item.valor}</span>
        </div>
      `).join('');

      const boxDesc = document.getElementById('detalhe-box-descricao');
      if (c.observacoes && c.observacoes.trim()) {
        document.getElementById('detalhe-descricao').innerText = c.observacoes;
        boxDesc.classList.remove('hidden');
      } else {
        boxDesc.classList.add('hidden');
      }

    document.getElementById('detalhe-box-historia').classList.add('hidden');
    const boxVid = document.getElementById('detalhe-box-video');
    if (boxVid) boxVid.classList.add('hidden');

      abrirModalSuave('modal-detalhes');
      lucide.createIcons();
    }
    function processarDadosRecebidos(json) {
      if (Array.isArray(json)) { 
        bancoDados = { relogios: json, caixas: [], ex_colecao: [], sobre: null }; 
      } else { 
        bancoDados = { 
          relogios: json.relogios || [], 
          caixas: json.caixas || [],
          ex_colecao: json.ex_colecao || [],
          presentes_dados: json.presentes_dados || [],
          sobre: json.sobre || null 
        }; 
      }

      bancoDados.relogios.forEach(r => {
        if (!r.fotos && r.foto) r.fotos = [r.foto];
        if (!r.fotos) r.fotos = [];
        if (r.ordem === undefined) r.ordem = 999;
        if (!Array.isArray(r.selos)) r.selos = [];
        r.tipo_aquisicao = classificarAquisicao(r);
        if (r.prestigio === undefined || r.afeto === undefined || r.valor_rating === undefined) {
          const oldTipo = r.rating_tipo, oldValor = parseInt(r.rating_valor) || 5;
          r.prestigio = (oldTipo === 'star') ? oldValor : (parseInt(r.prestigio) || 5);
          r.afeto = (oldTipo === 'heart') ? oldValor : (parseInt(r.afeto) || 5);
          r.valor_rating = (oldTipo === 'dollar') ? oldValor : (parseInt(r.valor_rating) || 5);
        }
        r.prestigio = Math.max(1, Math.min(5, parseInt(r.prestigio) || 5));
        r.afeto = Math.max(1, Math.min(5, parseInt(r.afeto) || 5));
        r.valor_rating = Math.max(1, Math.min(5, parseInt(r.valor_rating) || 5));
      });
      bancoDados.caixas.forEach(c => { if (!c.fotos) c.fotos = []; });
    }

    async function obterShaAtual() {
      if (!CONFIG.token) return;
      const res = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/relogios.json`, { headers: { Authorization: `token ${CONFIG.token}` } });
      if (res.ok) { 
        const data = await res.json(); 
        fileSha = data.sha; 
      }
    }

    async function deletarArquivoFisicoGithub(urlFoto) {
      if (!CONFIG.token || !urlFoto || urlFoto.startsWith('data:') || urlFoto.startsWith('blob:')) return;
      try {
        const match = urlFoto.match(/(images|videos)\/[^?#]+/);
        if (!match) return;
        const filePath = match[0];
        const resCheck = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/${filePath}`, { headers: { Authorization: `token ${CONFIG.token}` } });
        if (!resCheck.ok) return;
        const fileData = await resCheck.json();
        await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/${filePath}`, {
          method: 'DELETE', 
          headers: { Authorization: `token ${CONFIG.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ message: `chore: deletar ${filePath}`, sha: fileData.sha })
        });
      } catch (err) { 
        console.warn("Falha ao deletar arquivo:", err); 
      }
    }

    function renderTriRatingBadge(r, compacto = false) {
      const p = Math.max(1, Math.min(5, parseInt(r.prestigio) || 5));
      const a = Math.max(1, Math.min(5, parseInt(r.afeto) || 5));
      const v = Math.max(1, Math.min(5, parseInt(r.valor_rating) || 5));
      const shell = 'bg-black/80 backdrop-blur border border-slate-700/60 rounded-full font-bold z-10 pointer-events-none';
      if (compacto) {
        return `<span class="${shell} flex items-center gap-1 px-1.5 py-0.5"><span class="rating-ico rating-ico-estrela text-amber-400 text-[9px] leading-none">★${p}</span><span class="rating-ico rating-ico-coracao text-rose-400 text-[9px] leading-none">♥${a}</span><span class="rating-ico rating-ico-cifrao text-emerald-400 text-[9px] leading-none">$${v}</span></span>`;
      }
      return `<span class="absolute top-2.5 right-2.5 ${shell} flex items-center gap-1.5 px-2 py-0.5"><span class="rating-ico rating-ico-estrela text-amber-400 text-[11px] leading-none">★ ${p}</span><span class="w-px h-3 bg-slate-700/70"></span><span class="rating-ico rating-ico-coracao text-rose-400 text-[11px] leading-none">♥ ${a}</span><span class="w-px h-3 bg-slate-700/70"></span><span class="rating-ico rating-ico-cifrao text-emerald-400 text-[11px] leading-none">$ ${v}</span></span>`;
    }

    function renderizarTudo() {
      animarContagem('badge-count-relogios', bancoDados.relogios.length, null, true, 900, true);
      animarContagem('badge-count-caixas', bancoDados.caixas.length, null, true, 900, true);
      const badgeEx = document.getElementById('badge-count-ex-colecao');
      animarContagem('badge-count-ex-colecao', (bancoDados.ex_colecao || []).length, null, true, 900, true);
      renderizarPillsFiltros();
      aplicarFiltrosEOrdem();
      renderCaixas();
      if (typeof renderizarExColecao === 'function') renderizarExColecao();
    }

    function mudarFotoCard(id, direcao, event) {
      event.stopPropagation();
      const r = bancoDados.relogios.find(item => item.id === id);
      if (!r || !r.fotos || r.fotos.length <= 1) return;
      const imgEl = document.getElementById(`card-img-${id}`), counterEl = document.getElementById(`card-photo-idx-${id}`);
      let currentIdx = parseInt(imgEl.dataset.idx || '0');
      currentIdx += direcao;
      if (currentIdx < 0) currentIdx = r.fotos.length - 1;
      if (currentIdx >= r.fotos.length) currentIdx = 0;
      imgEl.src = miniatura(r.fotos[currentIdx], { 'grid-1': 800, 'grid-2': 480, 'grid-3': 320, 'list': 240 }[modoVisualizacao] || 800); 
      imgEl.dataset.idx = currentIdx;
      if (counterEl) counterEl.innerText = `${currentIdx + 1}/${r.fotos.length}`;
    }

    function mudarFotoCardCaixa(id, direcao, event) {
      event.stopPropagation();
      const c = bancoDados.caixas.find(item => item.id === id);
      if (!c || !c.fotos || c.fotos.length <= 1) return;
      const imgEl = document.getElementById(`caixa-card-img-${id}`), counterEl = document.getElementById(`caixa-card-photo-idx-${id}`);
      let currentIdx = parseInt(imgEl.dataset.idx || '0');
      currentIdx += direcao;
      if (currentIdx < 0) currentIdx = c.fotos.length - 1;
      if (currentIdx >= c.fotos.length) currentIdx = 0;
      imgEl.src = miniatura(c.fotos[currentIdx], 800); 
      imgEl.dataset.idx = currentIdx;
      if (counterEl) counterEl.innerText = `${currentIdx + 1}/${c.fotos.length}`;
    }

    function renderRelogios(lista) {
      const grid = document.getElementById('grid-relogios');
      if (modoVisualizacao === 'grid-1') grid.className = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5";
      else if (modoVisualizacao === 'grid-2') grid.className = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4";
      else if (modoVisualizacao === 'grid-3') grid.className = "grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3";
      else if (modoVisualizacao === 'list') grid.className = "flex flex-col gap-2 sm:gap-2.5";

      if (lista.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-16 text-center text-slate-500"><i data-lucide="watch" class="w-10 h-10 mx-auto mb-2 opacity-40"></i><p>Nenhum relógio encontrado.</p></div>`;
        lucide.createIcons(); 
        return;
      }

      setTimeout(aplicarAneisSelos, 0);
      setTimeout(reavaliarRotacaoCards, 50);
      const larguraFoto = { 'grid-1': 800, 'grid-2': 480, 'grid-3': 320, 'list': 240 }[modoVisualizacao] || 800;
      grid.innerHTML = lista.map((r, indice) => {
        const fotosQtd = r.fotos ? r.fotos.length : 0;
        const fotoPrincipal = fotosQtd > 0 ? miniatura(r.fotos[0], larguraFoto) : 'https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto';
        const prioridadeFoto = (indice === 0 && modoVisualizacao === 'grid-1')
          ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';

        if (modoVisualizacao === 'grid-1') {
          return `
            <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between">
              <div class="relative h-60 sm:h-64 overflow-hidden bg-slate-900 flex items-center justify-center group">
                <img id="card-img-${r.id}" data-idx="0" src="${fotoPrincipal}" ${prioridadeFoto} decoding="async" alt="${r.modelo}" class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300" data-action="abrirGaleriaRelogio" data-args='["${r.id}"]' role="button" tabindex="0" onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
                ${renderTriRatingBadge(r)}
                ${renderSelos(r, 'completo')}
                ${r.tipo ? `<span class="absolute bottom-2.5 left-2.5 bg-black/75 border border-slate-700/60 text-slate-300 text-[10px] px-2 py-0.5 rounded tracking-wide z-10">${r.tipo}</span>` : ''}
                ${fotosQtd > 1 ? `
                  <button data-action="mudarFotoCard" data-args='["${r.id}",-1]' data-event title="Foto Anterior" class="absolute left-2 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white/80 hover:text-white border border-slate-700/50 p-2 sm:p-1.5 rounded-full backdrop-blur-sm transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-20"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                  <button data-action="mudarFotoCard" data-args='["${r.id}",1]' data-event title="Próxima Foto" class="absolute right-2 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white/80 hover:text-white border border-slate-700/50 p-2 sm:p-1.5 rounded-full backdrop-blur-sm transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-20"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
                  <span id="card-photo-idx-${r.id}" class="absolute bottom-2.5 right-2.5 bg-black/70 backdrop-blur text-[9px] text-slate-300 px-1.5 py-0.5 rounded font-mono z-10 pointer-events-none">1/${fotosQtd}</span>
                ` : ''}
              </div>
              <div class="p-3.5 sm:p-4 flex-1 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhes" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Ficha Técnica">
                  <div class="flex justify-between items-baseline">
                    <p class="text-[11px] uppercase tracking-widest text-sky-600 dark:text-sky-400 font-bold group-hover/title:text-sky-300 transition">${r.marca}</p>
                    <span class="text-[10px] text-slate-500 dark:text-slate-400 font-mono">${r.calibre || ''}</span>
                  </div>
                  <h3 class="text-sm font-semibold text-slate-900 dark:text-white tracking-tight mt-0.5 group-hover/title:text-sky-400 transition">${r.modelo}</h3>
                </div>
                <div class="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <div class="flex items-center gap-1.5 truncate">
                    <i data-lucide="calendar" class="w-3.5 h-3.5 text-sky-500 flex-shrink-0"></i>
                    <span class="truncate">Entrou para a coleção: <strong class="text-slate-800 dark:text-slate-200 font-medium">${formatarData(r.data_compra)}</strong></span>
                  </div>
                  ${!modoVisitante ? `
                    <button data-action="editarRelogio" data-args='["${r.id}"]' title="Editar Relógio" class="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex-shrink-0 ml-2">
                      <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'grid-2') {
          return `
            <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between">
              <div class="relative h-36 sm:h-44 overflow-hidden bg-slate-900 flex items-center justify-center group">
                <img id="card-img-${r.id}" data-idx="0" src="${fotoPrincipal}" ${prioridadeFoto} decoding="async" alt="${r.modelo}" class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300" data-action="abrirGaleriaRelogio" data-args='["${r.id}"]' role="button" tabindex="0" onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
                <div class="absolute top-1.5 right-1.5">${renderTriRatingBadge(r, true)}</div>
                ${renderSelos(r, 'icone')}
                ${fotosQtd > 1 ? `
                  <button data-action="mudarFotoCard" data-args='["${r.id}",-1]' data-event class="absolute left-1 top-1/2 -translate-y-1/2 bg-black/60 text-white p-1 rounded-full opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition z-20"><i data-lucide="chevron-left" class="w-3 h-3"></i></button>
                  <button data-action="mudarFotoCard" data-args='["${r.id}",1]' data-event class="absolute right-1 top-1/2 -translate-y-1/2 bg-black/60 text-white p-1 rounded-full opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition z-20"><i data-lucide="chevron-right" class="w-3 h-3"></i></button>
                ` : ''}
              </div>
              <div class="p-2 sm:p-2.5 flex-1 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhes" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Ficha Técnica">
                  <div class="flex items-center justify-between gap-1">
                    <p class="text-[9px] uppercase tracking-wider text-sky-600 dark:text-sky-400 font-bold truncate group-hover/title:text-sky-300 transition">${r.marca}</p>
                    ${etiquetaNumeracao(r)}
                  </div>
                  <h3 class="text-xs font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-sky-400 transition">${r.modelo}</h3>
                </div>
                <div class="mt-2 pt-1.5 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-between text-[9px] text-slate-400">
                  <span class="truncate">${formatarData(r.data_compra)}</span>
                  ${!modoVisitante ? `
                    <button data-action="editarRelogio" data-args='["${r.id}"]' title="Editar" class="p-1 rounded text-slate-400 hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex-shrink-0">
                      <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'grid-3') {
          return `
            <div class="card-navy rounded-lg overflow-hidden flex flex-col justify-between">
              <div class="relative h-24 sm:h-32 overflow-hidden bg-slate-900 cursor-pointer group" data-action="abrirGaleriaRelogio" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Fotos">
                <img src="${fotoPrincipal}" ${prioridadeFoto} decoding="async" alt="${r.modelo}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
                <div class="absolute top-1 right-1">${renderTriRatingBadge(r, true)}</div>
                ${renderSelos(r, 'mini')}
              </div>
              <div class="p-1.5 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhes" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Ficha Técnica">
                  <p class="text-[8px] uppercase tracking-tighter text-sky-500 font-bold truncate group-hover/title:text-sky-300 transition">${r.marca}</p>
                  <h4 class="text-[10px] font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-sky-400 transition">${r.modelo}</h4>
                </div>
                <div class="mt-1 flex items-center justify-between pt-1 border-t border-slate-200/80 dark:border-[#132238] text-[8px] text-slate-400">
                  <span class="truncate">${formatarData(r.data_compra)}</span>
                  ${!modoVisitante ? `
                    <button data-action="editarRelogio" data-args='["${r.id}"]' title="Editar" class="text-slate-400 hover:text-sky-400 p-0.5 transition flex-shrink-0">
                      <i data-lucide="edit-3" class="w-3 h-3"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'list') {
          return `
            <div class="card-navy rounded-xl p-2 sm:p-2.5 flex items-center justify-between gap-2.5">
              <div class="flex items-center gap-2.5 min-w-0">
                <img src="${fotoPrincipal}" ${prioridadeFoto} decoding="async" alt="${r.modelo}" class="w-14 h-14 sm:w-16 sm:h-16 rounded-lg object-cover bg-slate-900 flex-shrink-0 cursor-pointer hover:opacity-90 transition" data-action="abrirGaleriaRelogio" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Fotos" onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
                <div class="min-w-0 cursor-pointer group/title" data-action="abrirDetalhes" data-args='["${r.id}"]' role="button" tabindex="0" title="Ver Ficha Técnica">
                  <div class="flex items-center gap-1.5">
                    <span class="text-[10px] uppercase tracking-wider text-sky-600 dark:text-sky-400 font-bold truncate group-hover/title:text-sky-300 transition">${r.marca}</span>
                    ${renderTriRatingBadge(r, true)}
                    ${renderSelos(r, 'lista')}
                    ${etiquetaNumeracao(r)}
                  </div>
                  <h3 class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-sky-400 transition">${r.modelo}</h3>
                  <div class="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-400 mt-0.5">
                    <span>${formatarData(r.data_compra)}</span>
                    ${r.calibre ? `<span class="hidden sm:inline font-mono text-slate-300 dark:text-slate-400">• ${r.calibre}</span>` : ''}
                    ${(!modoVisitante && r.valor) ? `<span class="text-emerald-500 font-semibold">• ${r.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="flex items-center flex-shrink-0">
                ${!modoVisitante ? `
                  <button data-action="editarRelogio" data-args='["${r.id}"]' title="Editar" class="p-2 rounded-lg bg-slate-100 dark:bg-[#0b1626] border border-slate-200 dark:border-[#1b2f4d] text-slate-400 hover:text-sky-500 transition">
                    <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                  </button>
                ` : ''}
              </div>
            </div>`;
        }
      }).join('');
      lucide.createIcons();
    }

    function renderCaixas() {
      const grid = document.getElementById('grid-caixas');
      if (!grid) return;

      if (modoVisualizacao === 'grid-1') grid.className = "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 sm:gap-5";
      else if (modoVisualizacao === 'grid-2') grid.className = "grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 sm:gap-4";
      else if (modoVisualizacao === 'grid-3') grid.className = "grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2 sm:gap-3";
      else if (modoVisualizacao === 'list') grid.className = "flex flex-col gap-2 sm:gap-2.5";

      if (bancoDados.caixas.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-16 text-center text-slate-500"><i data-lucide="package" class="w-10 h-10 mx-auto mb-2 opacity-40"></i><p>Nenhuma caixa catalogada.</p><button data-action="abrirModalCaixa" class="mt-2 text-amber-500 hover:underline text-xs">Adicionar a primeira caixa</button></div>`;
        lucide.createIcons(); 
        return;
      }

      setTimeout(reavaliarRotacaoCards, 50);
      grid.innerHTML = bancoDados.caixas.map((c) => {
        const fotosQtd = c.fotos ? c.fotos.length : 0;
        const fotoCapa = fotosQtd > 0 ? miniatura(c.fotos[0], 800) : 'https://placehold.co/800x500/0a1322/38bdf8?text=Sem+Foto';

        if (modoVisualizacao === 'grid-1') {
          return `
            <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between">
              <div class="relative h-60 sm:h-64 overflow-hidden bg-slate-900 flex items-center justify-center group">
                <img id="caixa-card-img-${c.id}" data-idx="0" src="${fotoCapa}" loading="lazy" decoding="async" alt="${c.nome}" class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300" data-action="abrirGaleriaCaixa" data-args='["${c.id}"]' role="button" tabindex="0" onerror="this.src='https://placehold.co/800x500/0a1322/38bdf8?text=Sem+Foto'">
                <span class="absolute top-2.5 right-2.5 bg-black/80 backdrop-blur border border-slate-700/60 px-2.5 py-1 rounded-full text-[10px] font-semibold text-amber-300 z-10">${c.capacidade} Posições</span>
                ${c.status ? `<span class="absolute bottom-2.5 left-2.5 bg-black/75 border border-slate-700/60 text-slate-300 text-[10px] px-2 py-0.5 rounded z-10">${c.status}</span>` : ''}
                ${fotosQtd > 1 ? `
                  <button data-action="mudarFotoCardCaixa" data-args='["${c.id}",-1]' data-event title="Foto Anterior" class="absolute left-2 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white/80 hover:text-white border border-slate-700/50 p-2 sm:p-1.5 rounded-full backdrop-blur-sm transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-20"><i data-lucide="chevron-left" class="w-4 h-4"></i></button>
                  <button data-action="mudarFotoCardCaixa" data-args='["${c.id}",1]' data-event title="Próxima Foto" class="absolute right-2 top-1/2 -translate-y-1/2 bg-black/60 hover:bg-black/85 text-white/80 hover:text-white border border-slate-700/50 p-2 sm:p-1.5 rounded-full backdrop-blur-sm transition opacity-90 sm:opacity-0 sm:group-hover:opacity-100 z-20"><i data-lucide="chevron-right" class="w-4 h-4"></i></button>
                  <span id="caixa-card-photo-idx-${c.id}" class="absolute bottom-2.5 right-2.5 bg-black/70 backdrop-blur text-[9px] text-slate-300 px-1.5 py-0.5 rounded font-mono z-10 pointer-events-none">1/${fotosQtd}</span>
                ` : ''}
              </div>
              <div class="p-3.5 sm:p-4 flex-1 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhesCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Detalhes da Caixa">
                  <div class="flex justify-between items-baseline">
                    <p class="text-[11px] uppercase tracking-widest text-amber-600 dark:text-amber-400 font-bold group-hover/title:text-amber-300 transition">Estojo / Caixa</p>
                    <span class="text-[10px] text-slate-500 dark:text-slate-400 font-mono">${c.capacidade} slots</span>
                  </div>
                  <h3 class="text-sm font-semibold text-slate-900 dark:text-white tracking-tight mt-0.5 group-hover/title:text-amber-400 transition">${c.nome}</h3>
                  ${c.observacoes ? `<p class="text-[11px] text-slate-600 dark:text-slate-400 mt-1.5 line-clamp-2">${c.observacoes}</p>` : ''}
                </div>
                <div class="mt-2.5 pt-2 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <div class="flex items-center gap-1.5 truncate">
                    <i data-lucide="calendar" class="w-3.5 h-3.5 text-amber-500 flex-shrink-0"></i>
                    <span class="truncate">Início: <strong class="text-slate-800 dark:text-slate-200 font-medium">${formatarData(c.data_aquisicao)}</strong></span>
                  </div>
                  ${!modoVisitante ? `
                    <button data-action="editarCaixa" data-args='["${c.id}"]' title="Editar Caixa" class="p-1.5 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex-shrink-0 ml-2">
                      <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'grid-2') {
          return `
            <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between">
              <div class="relative h-36 sm:h-44 overflow-hidden bg-slate-900 flex items-center justify-center group">
                <img id="caixa-card-img-${c.id}" data-idx="0" src="${fotoCapa}" loading="lazy" decoding="async" alt="${c.nome}" class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300" data-action="abrirGaleriaCaixa" data-args='["${c.id}"]' role="button" tabindex="0" onerror="this.src='https://placehold.co/800x500/0a1322/38bdf8?text=Sem+Foto'">
                <span class="absolute top-1.5 right-1.5 bg-black/80 backdrop-blur px-2 py-0.5 rounded-full text-[9px] font-bold text-amber-300 z-10">${c.capacidade} slots</span>
                ${fotosQtd > 1 ? `
                  <button data-action="mudarFotoCardCaixa" data-args='["${c.id}",-1]' data-event class="absolute left-1 top-1/2 -translate-y-1/2 bg-black/60 text-white p-1 rounded-full opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition z-20"><i data-lucide="chevron-left" class="w-3 h-3"></i></button>
                  <button data-action="mudarFotoCardCaixa" data-args='["${c.id}",1]' data-event class="absolute right-1 top-1/2 -translate-y-1/2 bg-black/60 text-white p-1 rounded-full opacity-80 sm:opacity-0 sm:group-hover:opacity-100 transition z-20"><i data-lucide="chevron-right" class="w-3 h-3"></i></button>
                ` : ''}
              </div>
              <div class="p-2 sm:p-2.5 flex-1 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhesCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Detalhes">
                  <p class="text-[9px] uppercase tracking-wider text-amber-600 dark:text-amber-400 font-bold truncate group-hover/title:text-amber-300 transition">Caixa</p>
                  <h3 class="text-xs font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-amber-400 transition">${c.nome}</h3>
                </div>
                <div class="mt-2 pt-1.5 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-between text-[9px] text-slate-400">
                  <span class="truncate">${formatarData(c.data_aquisicao)}</span>
                  ${!modoVisitante ? `
                    <button data-action="editarCaixa" data-args='["${c.id}"]' title="Editar" class="p-1 rounded text-slate-400 hover:text-amber-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex-shrink-0">
                      <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'grid-3') {
          return `
            <div class="card-navy rounded-lg overflow-hidden flex flex-col justify-between">
              <div class="relative h-24 sm:h-32 overflow-hidden bg-slate-900 cursor-pointer group" data-action="abrirGaleriaCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Fotos">
                <img src="${fotoCapa}" loading="lazy" decoding="async" alt="${c.nome}" class="w-full h-full object-cover group-hover:scale-105 transition duration-300" onerror="this.src='https://placehold.co/800x500/0a1322/38bdf8?text=Sem+Foto'">
                <span class="absolute top-1 right-1 bg-black/80 px-1.5 py-0.2 rounded text-[8px] font-bold text-amber-300">${c.capacidade}p</span>
              </div>
              <div class="p-1.5 flex flex-col justify-between">
                <div class="cursor-pointer group/title" data-action="abrirDetalhesCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Detalhes">
                  <p class="text-[8px] uppercase tracking-tighter text-amber-500 font-bold truncate group-hover/title:text-amber-300 transition">Caixa</p>
                  <h4 class="text-[10px] font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-amber-400 transition">${c.nome}</h4>
                </div>
                <div class="mt-1 flex items-center justify-between pt-1 border-t border-slate-200/80 dark:border-[#132238] text-[8px] text-slate-400">
                  <span class="truncate">${formatarData(c.data_aquisicao)}</span>
                  ${!modoVisitante ? `
                    <button data-action="editarCaixa" data-args='["${c.id}"]' title="Editar" class="text-slate-400 hover:text-amber-400 p-0.5 transition flex-shrink-0">
                      <i data-lucide="edit-3" class="w-3 h-3"></i>
                    </button>
                  ` : ''}
                </div>
              </div>
            </div>`;
        }

        if (modoVisualizacao === 'list') {
          return `
            <div class="card-navy rounded-xl p-2 sm:p-2.5 flex items-center justify-between gap-2.5">
              <div class="flex items-center gap-2.5 min-w-0">
                <img src="${fotoCapa}" loading="lazy" decoding="async" alt="${c.nome}" class="w-14 h-14 sm:w-16 sm:h-16 rounded-lg object-cover bg-slate-900 flex-shrink-0 cursor-pointer hover:opacity-90 transition" data-action="abrirGaleriaCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Fotos" onerror="this.src='https://placehold.co/800x500/0a1322/38bdf8?text=Sem+Foto'">
                <div class="min-w-0 cursor-pointer group/title" data-action="abrirDetalhesCaixa" data-args='["${c.id}"]' role="button" tabindex="0" title="Ver Detalhes">
                  <div class="flex items-center gap-1.5">
                    <span class="text-[10px] uppercase tracking-wider text-amber-600 dark:text-amber-400 font-bold truncate group-hover/title:text-amber-300 transition">Estojo / Caixa</span>
                    <span class="bg-amber-500/20 text-amber-300 text-[8px] font-bold px-1.5 py-0.5 rounded border border-amber-500/30">${c.capacidade} Posições</span>
                  </div>
                  <h3 class="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate group-hover/title:text-amber-400 transition">${c.nome}</h3>
                  <div class="flex flex-wrap items-center gap-x-2 text-[10px] text-slate-400 mt-0.5">
                    <span>${formatarData(c.data_aquisicao)}</span>
                    ${c.status ? `<span class="text-slate-300 dark:text-slate-400">• ${c.status}</span>` : ''}
                    <span>• ${fotosQtd} foto(s)</span>
                  </div>
                </div>
              </div>
              <div class="flex items-center flex-shrink-0">
                ${!modoVisitante ? `
                  <button data-action="editarCaixa" data-args='["${c.id}"]' title="Editar" class="p-2 rounded-lg bg-slate-100 dark:bg-[#0b1626] border border-slate-200 dark:border-[#1b2f4d] text-slate-400 hover:text-amber-500 transition">
                    <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                  </button>
                ` : ''}
              </div>
            </div>`;
        }
      }).join('');
      lucide.createIcons();
    }

    async function carregarDashboardGeral() {
      const relogios = bancoDados.relogios, caixas = bancoDados.caixas;
      const isDark = document.documentElement.classList.contains('dark');
      const textColor = isDark ? '#94a3b8' : '#475569';
      const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
      const borderColor = isDark ? '#0b1424' : '#ffffff';
      // Paleta Horológica Luxo (Menos saturada, tons champagne, safira, platina e esmeralda nobre)
      const luxPalette = ['#38bdf8', '#c5a059', '#34d399', '#818cf8', '#94a3b8', '#fb923c', '#a78bfa', '#64748b'];
      const totalPecas = relogios.length;
      const comprados = relogios.filter(r => r.tipo_aquisicao !== 'presente');
      const presentes = relogios.filter(r => r.tipo_aquisicao === 'presente');
      const valorTotalAcervo = relogios.reduce((acc, r) => acc + (parseFloat(r.valor) || 0), 0);
      const valorComprados = comprados.reduce((acc, r) => acc + (parseFloat(r.valor) || 0), 0);
      const valorPresentes = presentes.reduce((acc, r) => acc + (parseFloat(r.valor) || 0), 0);
      const precoMedioReal = comprados.length > 0 ? valorComprados / comprados.length : 0;
      const capacidadeTotal = caixas.reduce((acc, c) => acc + (parseInt(c.capacidade) || 0), 0);
      const ocupacaoPct = capacidadeTotal > 0 ? Math.round((totalPecas / capacidadeTotal) * 100) : 0;
      const slotsLivres = Math.max(0, capacidadeTotal - totalPecas);
      // Atualiza Cards Superiores
      animarContagem('metric-valor-total-acervo', valorTotalAcervo, formatarMoeda);
      animarContagem('metric-total-relogios', totalPecas, (n) => `${n} peça(s) no acervo`, true);
      animarContagem('metric-valor-comprados', valorComprados, formatarMoeda);
      animarContagem('metric-count-comprados', comprados.length, (n) => `${n} peça(s) comprada(s)`, true);
      animarContagem('metric-valor-presentes', valorPresentes, formatarMoeda);
      animarContagem('metric-count-presentes', presentes.length, (n) => `${n} peça(s) ganha(s)`, true);
      animarContagem('metric-preco-medio-real', precoMedioReal, formatarMoeda);
      // Lógica de Ocupação das Caixas com Alerta Dinâmico
      const elOcupacao = document.getElementById('metric-ocupacao');
      const elVagasTexto = document.getElementById('metric-vagas-texto');
      const elSlotsLivres = document.getElementById('metric-slots-livres');
      const elOcupacaoBar = document.getElementById('metric-ocupacao-bar');
      animarContagem('metric-ocupacao', ocupacaoPct, (n) => `${n}%`, true);
      animarContagem('metric-vagas-texto', totalPecas, (n) => `${n} / ${capacidadeTotal} slots`, true);
      if (elOcupacaoBar) { elOcupacaoBar.style.width = '0%'; elOcupacaoBar.style.transitionDuration = '1000ms'; void elOcupacaoBar.offsetWidth; elOcupacaoBar.style.width = `${Math.min(ocupacaoPct, 100)}%`; }
      if (ocupacaoPct >= 90) {
        elOcupacao.className = "text-lg sm:text-xl font-bold text-rose-500 animate-pulse";
        if (elOcupacaoBar) elOcupacaoBar.className = "h-full rounded-full transition-all duration-700 bg-rose-500 shadow-[0_0_10px_rgba(244,63,94,0.6)]";
        if (elSlotsLivres) {
          elSlotsLivres.className = "block text-[10px] text-rose-500 font-semibold mt-1 truncate";
          animarContagem('metric-slots-livres', slotsLivres, (n) => slotsLivres === 0 ? "Caixas lotadas! Nova caixa recomendada." : `${n} slot(s) livre(s) — Atenção: quase cheia!`, true);
        }
      } else {
        elOcupacao.className = "text-lg sm:text-xl font-bold text-sky-600 dark:text-sky-300";
        if (elOcupacaoBar) elOcupacaoBar.className = "h-full rounded-full transition-all duration-700 bg-sky-500";
        if (elSlotsLivres) {
          elSlotsLivres.className = "block text-[10px] text-slate-400 mt-1 truncate";
          animarContagem('metric-slots-livres', slotsLivres, (n) => `${n} slot(s) livre(s)`, true);
        }
      }

      // Gráficos só depois que o Chart.js chega (não pesa a abertura do app)
      if (!(await garantirChartJs())) return;

      // Plugin Reutilizável de Totalizador Central para Gráficos Doughnut
      const centerCutoutPlugin = {
        id: 'centerCutoutMetric',
        beforeDraw(chart) {
          if (chart.config.type !== 'doughnut') return;
          const config = chart.config.options?.plugins?.centerCutoutMetric;
          if (!config || config.total === undefined) return;
          const { ctx, chartArea } = chart;
          if (!chartArea) return;
          const centerX = (chartArea.left + chartArea.right) / 2;
          const centerY = (chartArea.top + chartArea.bottom) / 2;
          ctx.save();
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.font = 'bold 20px Cinzel, Inter, sans-serif';
          ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
          ctx.fillText(String(Math.round(config.total * progressoContagemGrafico(chart))), centerX, centerY - 6);
          ctx.font = '600 8.5px Inter, sans-serif';
          ctx.fillStyle = isDark ? '#64748b' : '#94a3b8';
          ctx.fillText((config.sublabel || '').toUpperCase(), centerX, centerY + 12);
          ctx.restore();
        }
      };

      // 1. Gráfico de Marcas (ranking em barras horizontais)
      const contagemMarcas = {};
      relogios.forEach(r => { const m = (r.marca || 'Outros').toUpperCase(); contagemMarcas[m] = (contagemMarcas[m] || 0) + 1; });
      const totalMarcasDistintas = Object.keys(contagemMarcas).length;
      const elTotalMarcas = document.getElementById('total-marcas');
      animarContagem('total-marcas', totalMarcasDistintas, (n) => `${n} marcas`, true);
      const marcasOrdenadas = Object.entries(contagemMarcas).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0], 'pt-BR'));
      const marcaMax = marcasOrdenadas.length ? marcasOrdenadas[0][1] : 1;
      const rotuloValorBarras = {
        id: 'rotuloValorBarras',
        afterDatasetsDraw(chart) {
          const ctx = chart.ctx;
          ctx.save();
          ctx.font = '600 10px Inter, sans-serif';
          ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          chart.getDatasetMeta(0).data.forEach((barra, i) => {
            ctx.fillText(String(Math.round(chart.data.datasets[0].data[i] * progressoContagemGrafico(chart))), barra.x + 6, barra.y);
          });
          ctx.restore();
        }
      };
      if (chartMarcasInst) chartMarcasInst.destroy();
      const ctxMarcas = document.getElementById('chartMarcas').getContext('2d');
      chartMarcasInst = new Chart(ctxMarcas, {
        type: 'bar',
        data: {
          labels: marcasOrdenadas.map(([m]) => m),
          datasets: [{
            data: marcasOrdenadas.map(([, n]) => n),
            backgroundColor: marcasOrdenadas.map(([, n]) => n > 1 ? 'rgba(197, 160, 89, 0.9)' : 'rgba(56, 189, 248, 0.75)'),
            borderRadius: 4,
            borderSkipped: false,
            barThickness: 9
          }]
        },
        plugins: [rotuloValorBarras],
        options: {
          animation: { duration: 1400, easing: 'easeOutQuart' },
          indexAxis: 'y',
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { right: 18 } },
          scales: {
            x: { display: false, beginAtZero: true, max: marcaMax + 0.4 },
            y: { grid: { display: false }, border: { display: false }, ticks: { color: textColor, font: { size: 9, family: 'Inter' }, autoSkip: false } }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: isDark ? 'rgba(11,20,36,0.95)' : 'rgba(255,255,255,0.95)',
              titleColor: isDark ? '#ffffff' : '#0f172a',
              bodyColor: isDark ? '#38bdf8' : '#0284c7',
              borderColor: isDark ? '#1e3860' : '#cbd5e1',
              borderWidth: 1,
              padding: 10,
              callbacks: { label: (c) => ` ${c.parsed.x} ${c.parsed.x === 1 ? 'peça' : 'peças'}` }
            }
          }
        }
      });

      // 2. Gráfico de Estilos e Categorias
      const contagemTipos = {};
      relogios.forEach(r => { const t = r.tipo ? r.tipo.trim() : 'Geral'; contagemTipos[t] = (contagemTipos[t] || 0) + 1; });
      const totalEstilos = Object.keys(contagemTipos).length;
        if (chartTiposInst) chartTiposInst.destroy();
      const ctxTipos = document.getElementById('chartTipos').getContext('2d');
      chartTiposInst = new Chart(ctxTipos, {
        type: 'doughnut',
        data: {
          labels: Object.keys(contagemTipos),
          datasets: [{
            data: Object.values(contagemTipos),
            backgroundColor: paletaTipos(),
            borderColor: borderColor,
            borderWidth: 2,
            hoverOffset: 5
          }]
        },
        plugins: [centerCutoutPlugin],
        options: {
          animation: { duration: 1400, easing: 'easeOutQuart' },
          responsive: true,
          maintainAspectRatio: false,
          cutout: '80%',
          layout: { padding: { bottom: Math.min(92, 26 * Math.ceil(totalEstilos / 3) + 10) } },
          plugins: {
            centerCutoutMetric: { total: totalEstilos, sublabel: 'Estilos' },
            legend: {
              display: false,
              labels: { color: textColor, boxWidth: 7, boxHeight: 7, usePointStyle: true, pointStyle: 'circle', font: { size: 10, family: 'Inter' }, padding: 10 }
            }
          }
        }
      });

      renderizarLegendaTipos(contagemTipos);

      // 3. Gráfico de Mecanismos / Calibres
      const contagemMovimentos = { 'Automático': 0, 'Quartzo': 0, 'Manual': 0, 'Outros': 0 };
      relogios.forEach(r => {
        const cal = (r.calibre || '').toLowerCase();
        if (cal.includes('autom') || cal.includes('nh34') || cal.includes('nh35') || cal.includes('miyota')) contagemMovimentos['Automático']++;
        else if (cal.includes('quart') || cal.includes('bateria')) contagemMovimentos['Quartzo']++;
        else if (cal.includes('manual') || cal.includes('corda')) contagemMovimentos['Manual']++;
        else contagemMovimentos['Outros']++;
      });
      Object.keys(contagemMovimentos).forEach(k => { if (contagemMovimentos[k] === 0) delete contagemMovimentos[k]; });
      renderizarMecanismos(contagemMovimentos, totalPecas);

      // 4. Gráfico Maiores Valores (nunca para visitante)
      if (!modoVisitante) {
      const pecasOrdenadasValor = [...relogios].filter(r => (parseFloat(r.valor) || 0) > 0).sort((a, b) => (b.valor || 0) - (a.valor || 0)).slice(0, 7);
      const coresValores = pecasOrdenadasValor.map(r => r.tipo_aquisicao === 'presente' ? 'rgba(197, 160, 89, 0.85)' : 'rgba(56, 189, 248, 0.85)');
      const bordasValores = pecasOrdenadasValor.map(r => r.tipo_aquisicao === 'presente' ? '#c5a059' : '#38bdf8');
        if (chartValoresInst) chartValoresInst.destroy();
          const ctxValores = document.getElementById('chartValores').getContext('2d');
          chartValoresInst = new Chart(ctxValores, {
          type: 'bar',
          data: {
          labels: pecasOrdenadasValor.map(r => `${r.marca} ${r.modelo}`.substring(0, 14)),
          datasets: [{
            label: 'Valor (R$)',
            data: pecasOrdenadasValor.map(r => r.valor),
            backgroundColor: coresValores,
            borderColor: bordasValores,
            borderWidth: 1,
            borderRadius: { topLeft: 5, topRight: 5 },
            barPercentage: 0.5
          }]
        },
        options: {
          animation: { duration: 1400, easing: 'easeOutQuart' },
          responsive: true,
          maintainAspectRatio: false,
          scales: {
            y: { grid: { color: gridColor, drawBorder: false }, ticks: { color: textColor, font: { size: 9 }, callback: val => `R$ ${val}` } },
            x: { grid: { display: false, drawBorder: false }, ticks: { color: textColor, font: { size: 9 } } }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: isDark ? 'rgba(11,20,36,0.95)' : 'rgba(255,255,255,0.95)',
              titleColor: isDark ? '#ffffff' : '#0f172a',
              bodyColor: isDark ? '#38bdf8' : '#0284c7',
              borderColor: isDark ? '#1e3860' : '#cbd5e1',
              borderWidth: 1,
              padding: 10,
              callbacks: {
                label: (context) => {
                  const r = pecasOrdenadasValor[context.dataIndex];
                  const tipo = (r && r.tipo_aquisicao === 'presente') ? 'Presente' : 'Compra';
                  return ` ${tipo}: R$ ${context.parsed.y.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}`;
                }
              }
            }
          }
        }
      });
      }
  // 5. Salva em cache e renderiza Linha do Tempo (com suporte a Mês / Ano)
      cacheRelogiosDashboard = relogios;
      renderizarGraficoTimeline();
      lucide.createIcons();    }

  // LÓGICA DE GALERIA ESTILO CELULAR (FLUXO GLOBAL)
    let filtroGaleriaTipo = 'todos';
    let midiasGaleriaModal = [];
    let indiceGaleriaModal = 0;
    let zoomAtivoManual = false;
    let galeriaGridSize = localStorage.getItem('mywatches_galeria_grid') || 'md';
    // Ordenação da galeria: padrão é da foto mais nova para a mais velha
    let ordemGaleria = localStorage.getItem('mywatches_galeria_ordem') || 'recentes';
    if (!['recentes', 'antigas', 'relogio'].includes(ordemGaleria)) ordemGaleria = 'recentes';
    let trocaFotoToken = 0; // evita foto antiga piscar enquanto a nova carrega
    let lastTapTempo = 0;

  // Alterna entre Mês e Ano nas pills
    function mudarModoTimeline(modo) {
    modoTimelineAtual = modo;
    const btnMes = document.getElementById('btnTimelineMes');
    const btnAno = document.getElementById('btnTimelineAno');
      if (modo === 'mes') {
        btnMes.className = 'px-2.5 py-0.5 text-xs font-semibold rounded bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 transition-colors';
        btnAno.className = 'px-2.5 py-0.5 text-xs font-semibold rounded text-slate-400 hover:text-white border border-transparent transition-colors';
    } else {
        btnAno.className = 'px-2.5 py-0.5 text-xs font-semibold rounded bg-cyan-500/20 text-cyan-400 border border-cyan-500/40 transition-colors';
        btnMes.className = 'px-2.5 py-0.5 text-xs font-semibold rounded text-slate-400 hover:text-white border border-transparent transition-colors';
    }
    renderizarGraficoTimeline();
}

// Renderiza o gráfico conforme o modo ativo
    async function renderizarGraficoTimeline() {
    if (!(await garantirChartJs())) return;
    const ctxTimeline = document.getElementById('chartTimeline')?.getContext('2d');
    if (!ctxTimeline) return;
    const mesesNomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const contagem = {};
    cacheRelogiosDashboard.forEach(r => {
        if (!r.data_compra) return;
        const partes = r.data_compra.split('-'); // Esperado: YYYY-MM-DD
        const ano = partes[0];
        const mesIdx = parseInt(partes[1], 10) - 1;
        if (!ano) return;
        if (modoTimelineAtual === 'mes') {
            const chave = `${ano}-${partes[1]}`;
            const label = `${mesesNomes[mesIdx] || partes[1]}/${ano.slice(2)}`;
            if (!contagem[chave]) contagem[chave] = { label, total: 0 };
            contagem[chave].total += 1;
        } else {
            if (!contagem[ano]) contagem[ano] = { label: ano, total: 0 };
            contagem[ano].total += 1;
        }
    });
    const chavesOrdenadas = Object.keys(contagem).sort();
    const labels = chavesOrdenadas.map(c => contagem[c].label);
    const dados = chavesOrdenadas.map(c => contagem[c].total);
    if (chartTimelineInst) chartTimelineInst.destroy();
    chartTimelineInst = new Chart(ctxTimeline, {
        type: 'bar',
        data: {
            labels: labels.length ? labels : ['Sem dados'],
            datasets: [{
                label: 'Relógios Adquiridos',
                data: dados.length ? dados : [0],
                backgroundColor: 'rgba(56, 189, 248, 0.25)',
                borderColor: '#38bdf8',
                borderWidth: 1.5,
                borderRadius: 6
            }]
        },
        options: {
            animation: { duration: 1400, easing: 'easeOutQuart' },
            responsive: true,
            maintainAspectRatio: false,
            scales: {
                y: {
                    beginAtZero: true,
                    ticks: { precision: 0, color: '#94a3b8' },
                    grid: { color: 'rgba(255, 255, 255, 0.05)' }
                },
                x: {
                    ticks: { color: '#94a3b8' },
                    grid: { display: false }
                }
            },
            plugins: {
                legend: { display: false },
                tooltip: {
                    callbacks: {
                        label: (ctx) => ` ${ctx.raw} ${ctx.raw === 1 ? 'peça adquirida' : 'peças adquiridas'}`
                    }
                }
            }
        }
    });
}

    function definirFiltroGaleriaTipo(tipo) {
      filtroGaleriaTipo = tipo;
      atualizarBotoesFiltroGaleria();
      renderizarGaleria();
    }

    function atualizarBotoesFiltroGaleria() {
      // Cada pílula tem sua cor (--c no HTML); aqui só liga/desliga o estado ativo
      const botoes = [
        { id: 'todos', el: document.getElementById('pill-gal-todos') },
        { id: 'fotos', el: document.getElementById('pill-gal-fotos') },
        { id: 'videos', el: document.getElementById('pill-gal-videos') }
      ];
      botoes.forEach(b => {
        if (!b.el) return;
        b.el.classList.toggle('ativo', b.id === filtroGaleriaTipo);
      });
    }

    function definirOrdemGaleria(evento) {
      const valor = (evento && evento.target && evento.target.value) || this.value;
      if (!['recentes', 'antigas', 'relogio'].includes(valor)) return;
      ordemGaleria = valor;
      localStorage.setItem('mywatches_galeria_ordem', valor);
      renderizarGaleria();
    }

    // Momento em que a peça foi cadastrada (o id carrega esse carimbo: rlg-<número>).
    // Serve de desempate quando dois relógios entraram na coleção no mesmo dia.
    function cadastroRelogio(id) {
      const numeros = String(id || '').match(/\d{10,}/g);
      return numeros ? Math.max(...numeros.map(Number)) : 0;
    }

    function definirTamanhoGaleria(tamanho) {
      galeriaGridSize = tamanho;
      localStorage.setItem('mywatches_galeria_grid', tamanho);
      renderizarGaleria();
    }

    function obterMidiasGaleriaFiltradas() {
      const midias = [];
      let sequencia = 0;
      (bancoDados.relogios || []).forEach(r => {
        if (filtroGaleriaTipo !== 'videos' && r.fotos) {
          r.fotos.forEach((url, fIdx) => {
            midias.push({
              tipo: 'foto',
              url: url,
              marca: r.marca,
              modelo: r.modelo,
              relogioId: r.id,
              isCapa: fIdx === 0,
              dataAquisicao: r.data_compra || '',
              cadastro: cadastroRelogio(r.id),
              seq: sequencia++
            });
          });
        }
        if (filtroGaleriaTipo !== 'fotos' && r.video) {
          midias.push({
            tipo: 'video',
            url: r.video,
            marca: r.marca,
            modelo: r.modelo,
            relogioId: r.id,
            isCapa: false,
            dataAquisicao: r.data_compra || '',
            cadastro: cadastroRelogio(r.id),
            seq: sequencia++
          });
        }
      });
      // "Mais novas/antigas" é pela data de aquisição do relógio (entrada na
      // coleção), não pela data da foto. Fotos da mesma peça ficam juntas,
      // na ordem em que foram cadastradas (capa primeiro).
      if (ordemGaleria === 'relogio') {
        midias.sort((a, b) =>
          `${a.marca} ${a.modelo}`.localeCompare(`${b.marca} ${b.modelo}`, 'pt-BR') ||
          (a.seq - b.seq));
      } else if (ordemGaleria === 'antigas') {
        midias.sort((a, b) =>
          a.dataAquisicao.localeCompare(b.dataAquisicao) ||
          (a.cadastro - b.cadastro) || (a.seq - b.seq));
      } else {
        midias.sort((a, b) =>
          b.dataAquisicao.localeCompare(a.dataAquisicao) ||
          (b.cadastro - a.cadastro) || (a.seq - b.seq));
      }
      return midias;
    }

    function abrirGaleriaRelogio(id, urlFotoEspecifica = null, retorno = null) {
      const r = bancoDados.relogios.find(item => item.id === id);
      if (!r || ((!r.fotos || r.fotos.length === 0) && !r.video)) {
        return alert("Nenhuma foto ou vídeo disponível para esta peça.");
      }
      const lista = [];
      if (r.fotos) {
        r.fotos.forEach((url, fIdx) => {
          lista.push({ tipo: 'foto', url: url, marca: r.marca, modelo: r.modelo, relogioId: r.id, isCapa: fIdx === 0 });
        });
      }
      if (r.video) {
        lista.push({ tipo: 'video', url: r.video, marca: r.marca, modelo: r.modelo, relogioId: r.id, isCapa: false });
      }
      let idxInicial = 0;
      if (urlFotoEspecifica) {
        const achou = lista.findIndex(m => m.url === urlFotoEspecifica);
        if (achou !== -1) idxInicial = achou;
      }
      iniciarVisualizadorMidas(lista, idxInicial, retorno);
    }

    function abrirGaleriaCaixa(id, retorno = null) {
      const c = bancoDados.caixas.find(item => item.id === id);
      if (!c || !c.fotos || c.fotos.length === 0) return alert("Nenhuma foto cadastrada.");
      const lista = c.fotos.map(url => ({
        tipo: 'foto',
        url: url,
        marca: 'Evolução da Caixa',
        modelo: c.nome,
        relogioId: null
      }));
      iniciarVisualizadorMidas(lista, 0, retorno);
    }

    let retornoVisualizador = null; // ficha para onde voltar ao fechar o zoom
    function iniciarVisualizadorMidas(listaMidias, indexInicial = 0, retorno = null) {
      if (!listaMidias || listaMidias.length === 0) return;
      retornoVisualizador = retorno;
      midiasGaleriaModal = listaMidias;
      indiceGaleriaModal = Math.max(0, Math.min(indexInicial, midiasGaleriaModal.length - 1));
      zoomAtivoManual = false;
      atualizarConteudoVisualizador();
      abrirModalSuave('modal-galeria');
      lucide.createIcons();
    }

    // Só mostra a foto depois que ela carregou: sem isso, o navegador mantém
    // a foto anterior na tela enquanto a nova baixa, e ela "pisca" no ampliar.
    function trocarFotoVisualizador(url) {
      const imgZoom = document.getElementById('galeria-img-zoom');
      const carregando = document.getElementById('galeria-carregando');
      if (!imgZoom) return;
      const token = ++trocaFotoToken;
      imgZoom.classList.remove('galeria-foto-pronta');
      carregando?.classList.remove('hidden');
      const mostrar = () => {
        if (token !== trocaFotoToken) return; // já trocaram de foto de novo
        imgZoom.src = url;
        carregando?.classList.add('hidden');
        requestAnimationFrame(() => {
          if (token === trocaFotoToken) imgZoom.classList.add('galeria-foto-pronta');
        });
        // Pré-carrega as vizinhas para a navegação seguinte ser instantânea
        [indiceGaleriaModal - 1, indiceGaleriaModal + 1].forEach(i => {
          const vizinha = midiasGaleriaModal[(i + midiasGaleriaModal.length) % midiasGaleriaModal.length];
          if (vizinha && vizinha.tipo === 'foto') { const pre = new Image(); pre.src = vizinha.url; }
        });
      };
      const pre = new Image();
      pre.onload = () => { if (pre.decode) pre.decode().then(mostrar).catch(mostrar); else mostrar(); };
      pre.onerror = mostrar;
      pre.src = url;
      if (pre.complete && pre.naturalWidth > 0) mostrar();
    }

    function atualizarConteudoVisualizador() {
      if (midiasGaleriaModal.length === 0) return;
      desativarZoom();
      const item = midiasGaleriaModal[indiceGaleriaModal];
      const imgZoom = document.getElementById('galeria-img-zoom');
      const vidPlayer = document.getElementById('galeria-video-player');
      const btnFicha = document.getElementById('galeria-btn-ficha-rapida');
      document.getElementById('galeria-marca').innerText = item.marca || 'Coleção';
      document.getElementById('galeria-modelo').innerText = item.modelo || '';
      if (btnFicha) {
        btnFicha.classList.toggle('hidden', !item.relogioId);
      }
      if (item.tipo === 'video') {
        trocaFotoToken++;
        imgZoom.classList.add('hidden');
        imgZoom.classList.remove('galeria-foto-pronta');
        imgZoom.removeAttribute('src');
        document.getElementById('galeria-carregando')?.classList.add('hidden');
        vidPlayer.classList.remove('hidden');
        vidPlayer.src = item.url;
        vidPlayer.play().catch(() => {});
      } else {
        if (vidPlayer) {
          vidPlayer.pause();
          vidPlayer.classList.add('hidden');
          vidPlayer.removeAttribute('src');
        }
        imgZoom.classList.remove('hidden');
        trocarFotoVisualizador(item.url);
      }
      document.getElementById('galeria-contador-fotos').innerText = `${indiceGaleriaModal + 1}/${midiasGaleriaModal.length}`;
      const variasMidias = midiasGaleriaModal.length > 1;
      document.getElementById('galeria-btn-anterior')?.classList.toggle('hidden', !variasMidias);
      document.getElementById('galeria-btn-proxima')?.classList.toggle('hidden', !variasMidias);
      document.getElementById('galeria-btn-slideshow')?.classList.toggle('hidden', !variasMidias);
      document.getElementById('galeria-contador-fotos')?.classList.toggle('hidden', !variasMidias);
      sincronizarSlideshowGaleria();
      const thumbs = document.getElementById('galeria-thumbs');
      if (thumbs) {
        thumbs.innerHTML = midiasGaleriaModal.map((m, i) => `
          <div data-action="pularParaMidiaGaleria" data-args='[${i}]' role="button" tabindex="0" aria-label="Ir para a mídia ${i + 1}" class="relative flex-shrink-0 cursor-pointer rounded-lg overflow-hidden border-2 ${i === indiceGaleriaModal ? 'border-sky-500 ring-2 ring-sky-500/40' : 'border-slate-800 opacity-60 hover:opacity-100'} w-12 h-12 bg-black">
            ${m.tipo === 'video' ? `
              <video src="${m.url}" preload="none" playsinline class="w-full h-full object-cover"></video>
              <div class="absolute inset-0 flex items-center justify-center bg-black/40"><i data-lucide="play" class="w-3.5 h-3.5 text-white"></i></div>
            ` : `
              <img src="${miniatura(m.url, 160)}" loading="lazy" decoding="async" class="w-full h-full object-cover">
            `}
          </div>
        `).join('');
        const activeThumb = thumbs.children[indiceGaleriaModal];
        if (activeThumb) activeThumb.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
      lucide.createIcons();
    }

    function pularParaMidiaGaleria(idx) {
      indiceGaleriaModal = idx;
      atualizarConteudoVisualizador();
    }

    function navegarFotoGaleria(direcao, event = null) {
      if (event) event.stopPropagation();
      if (midiasGaleriaModal.length <= 1) return;
      indiceGaleriaModal += direcao;
      if (indiceGaleriaModal < 0) indiceGaleriaModal = midiasGaleriaModal.length - 1;
      if (indiceGaleriaModal >= midiasGaleriaModal.length) indiceGaleriaModal = 0;
      atualizarConteudoVisualizador();
    }

    function abrirFichaDaMidiaAtual() {
      const item = midiasGaleriaModal[indiceGaleriaModal];
      if (!item || !item.relogioId) return;
      retornoVisualizador = null; // a ficha abre logo abaixo; sem retorno duplicado
      fecharModalGaleria();
      abrirDetalhes(item.relogioId);
    }

    function aplicarTransformZoom(scale, originX = '50%', originY = '50%') {
      zoomNivel = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, scale));
      const img = document.getElementById('galeria-img-zoom');
      if (!img) return;
      if (zoomNivel <= 1.02) {
        zoomNivel = 1;
        img.style.transform = 'scale(1)';
        img.style.transformOrigin = 'center center';
      } else {
        img.style.transformOrigin = `${originX} ${originY}`;
        img.style.transform = `scale(${zoomNivel.toFixed(2)})`;
      }
    }

    function desativarZoom() {
      aplicarTransformZoom(1);
    }

    function fecharModalGaleria() {
      pararSlideshowGaleria();
      trocaFotoToken++;
      const imgZoomFechar = document.getElementById('galeria-img-zoom');
      if (imgZoomFechar) {
        imgZoomFechar.classList.remove('galeria-foto-pronta');
        imgZoomFechar.removeAttribute('src');
      }
      document.getElementById('galeria-carregando')?.classList.add('hidden');
      const vidPlayer = document.getElementById('galeria-video-player');
      if (vidPlayer) {
        vidPlayer.pause();
        vidPlayer.currentTime = 0;
      }
      desativarZoom();
      fecharModalSuave('modal-galeria');
      const retorno = retornoVisualizador;
      retornoVisualizador = null;
      if (retorno && retorno.tipo === 'relogio') abrirDetalhes(retorno.id);
      else if (retorno && retorno.tipo === 'caixa') abrirDetalhesCaixa(retorno.id);
    }

    // Renderiza o grid da aba Galeria
    function renderizarGaleria() {
      const grid = document.getElementById('grid-galeria');
      if (!grid) return;
      grid.innerHTML = '';
      const coresTamanho = {
        sm: { ativo: 'bg-emerald-500 text-slate-950', inativo: 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15' },
        md: { ativo: 'bg-amber-400 text-slate-950', inativo: 'text-amber-600 dark:text-amber-400 hover:bg-amber-400/15' },
        lg: { ativo: 'bg-violet-500 text-white', inativo: 'text-violet-600 dark:text-violet-400 hover:bg-violet-500/15' }
      };
      ['sm', 'md', 'lg'].forEach(size => {
        const b = document.getElementById(`btn-gal-${size}`);
        if (!b) return;
        b.className = "px-2 py-1 text-[11px] rounded transition " + (size === galeriaGridSize
          ? "font-bold shadow-sm " + coresTamanho[size].ativo
          : "font-semibold " + coresTamanho[size].inativo);
      });
      const selectOrdem = document.getElementById('galeria-ordem');
      if (selectOrdem && selectOrdem.value !== ordemGaleria) selectOrdem.value = ordemGaleria;

      if (galeriaGridSize === 'sm') {
        grid.className = "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-6 lg:grid-cols-8 gap-1.5 sm:gap-2";
      } else if (galeriaGridSize === 'lg') {
        grid.className = "grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4";
      } else {
        grid.className = "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5 sm:gap-3";
      }
      let totalFotos = 0;
      let totalVideos = 0;
      (bancoDados.relogios || []).forEach(r => {
        if (r.fotos) totalFotos += r.fotos.length;
        if (r.video) totalVideos += 1;
      });
      const badgeTodos = document.getElementById('badge-gal-todos');
      const badgeFotos = document.getElementById('badge-gal-fotos');
      const badgeVideos = document.getElementById('badge-gal-videos');
        animarContagem('badge-gal-todos', totalFotos + totalVideos, (n) => `(${n})`, true, 800, true);
        animarContagem('badge-gal-fotos', totalFotos, (n) => `(${n})`, true, 800, true);
        animarContagem('badge-gal-videos', totalVideos, (n) => `(${n})`, true, 800, true);
      const midias = obterMidiasGaleriaFiltradas();
      animarContagem('galeria-contador', midias.length, (n) => n === 1 ? '1 mídia' : `${n} mídias`, true, 800, true);
        if (midias.length === 0) {
        grid.innerHTML = `<div class="col-span-full py-16 text-center text-slate-500 text-xs">Nenhuma mídia encontrada com o filtro selecionado.</div>`;
        return;
      }
      const larguraMiniatura = { sm: 240, md: 400, lg: 640 }[galeriaGridSize] || 400;
      const totalPorRelogio = {};
      if (ordemGaleria === 'relogio') {
        midias.forEach(m => { totalPorRelogio[m.relogioId] = (totalPorRelogio[m.relogioId] || 0) + 1; });
      }
      let relogioAnterior = null;
      grid.innerHTML = midias.map((m, idx) => {
        let cabecalho = '';
        if (ordemGaleria === 'relogio' && m.relogioId !== relogioAnterior) {
          relogioAnterior = m.relogioId;
          const total = totalPorRelogio[m.relogioId] || 0;
          cabecalho = `<div class="col-span-full flex items-baseline gap-2 pt-2 first:pt-0">
              <h4 class="text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-100 truncate">${m.marca} ${m.modelo}</h4>
              <span class="text-[10px] text-slate-400 font-mono flex-shrink-0">${total} ${total === 1 ? 'mídia' : 'mídias'}</span>
              <span class="flex-1 border-t border-slate-200 dark:border-[#1b2f4d]"></span>
            </div>`;
        }
        if (m.tipo === 'foto') {
          return cabecalho + `
            <div class="card-navy rounded-xl overflow-hidden aspect-square relative group cursor-pointer" data-action="abrirMidiaDaGaleriaFiltrada" data-args='[${idx}]' role="button" tabindex="0">
              <img src="${miniatura(m.url, larguraMiniatura)}" loading="lazy" decoding="async" class="w-full h-full object-cover group-hover:scale-105 transition duration-300">
              <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-2">
                <p class="text-[10px] text-white font-medium truncate">${m.marca} ${m.modelo}</p>
                <span class="text-[8px] text-sky-400 font-semibold uppercase">Foto</span>
              </div>
            </div>`;
        } else {
          return cabecalho + `
            <div class="card-navy rounded-xl overflow-hidden aspect-square relative group cursor-pointer bg-black" data-action="abrirMidiaDaGaleriaFiltrada" data-args='[${idx}]' role="button" tabindex="0">
              <video src="${m.url}" preload="none" playsinline class="w-full h-full object-cover opacity-75"></video>
              <div class="absolute inset-0 flex items-center justify-center">
                <i data-lucide="play-circle" class="w-9 h-9 text-white/90 group-hover:scale-110 transition drop-shadow-lg"></i>
              </div>
              <div class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/40 to-transparent p-2">
                <p class="text-[10px] text-white font-medium truncate">${m.marca} ${m.modelo}</p>
                <span class="text-[8px] text-purple-400 font-semibold uppercase">Vídeo</span>
              </div>
            </div>`;
        }
      }).join('');
      lucide.createIcons();
    }
  // CONTROLES DE ZOOM: PINCH, SCROLL E DOUBLE-TAP
    let zoomNivel = 1;
    const ZOOM_MIN = 1;
    const ZOOM_MAX = 4.5;
    let pinchDistInicial = 0;
    let pinchZoomInicial = 1;
    const touchArea = document.getElementById('touch-area-galeria');
    let touchStartX = 0;
    let touchStartY = 0;
      if (touchArea) {
      // 1. Zoom com Scroll do Mouse (Web/Desktop)
      touchArea.addEventListener('wheel', (e) => {
        const item = midiasGaleriaModal[indiceGaleriaModal];
        if (!item || item.tipo === 'video') return;
        e.preventDefault();
        const rect = touchArea.getBoundingClientRect();
        const originX = `${((e.clientX - rect.left) / rect.width) * 100}%`;
        const originY = `${((e.clientY - rect.top) / rect.height) * 100}%`;
        const delta = e.deltaY < 0 ? 0.35 : -0.35;
        aplicarTransformZoom(zoomNivel + delta, originX, originY);
      }, { passive: false });

      // 2. Duplo clique (Desktop)
      touchArea.addEventListener('dblclick', (e) => {
        const item = midiasGaleriaModal[indiceGaleriaModal];
        if (!item || item.tipo === 'video') return;
        const rect = touchArea.getBoundingClientRect();
        const originX = `${((e.clientX - rect.left) / rect.width) * 100}%`;
        const originY = `${((e.clientY - rect.top) / rect.height) * 100}%`;
        if (zoomNivel > 1.2) desativarZoom();
        else aplicarTransformZoom(2.5, originX, originY);
      });

      // 3. Panning ao mover o mouse com zoom ativo
      touchArea.addEventListener('mousemove', (e) => {
        if (zoomNivel <= 1) return;
        const rect = touchArea.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * 100;
        const y = ((e.clientY - rect.top) / rect.height) * 100;
        const img = document.getElementById('galeria-img-zoom');
        if (img) img.style.transformOrigin = `${x}% ${y}%`;
      });

      // 4. TouchStart: Detecta 1 dedo (swipe/tap) ou 2 dedos (pinça)
      touchArea.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          const t1 = e.touches[0];
          const t2 = e.touches[1];
          pinchDistInicial = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          pinchZoomInicial = zoomNivel;
        } else if (e.touches.length === 1) {
          touchStartX = e.touches[0].clientX;
          touchStartY = e.touches[0].clientY;
        }
      }, { passive: true });

      // 5. TouchMove: Executa o gesto de pinça
      touchArea.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2) {
          e.preventDefault();
          const t1 = e.touches[0];
          const t2 = e.touches[1];
          const distAtual = Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
          if (pinchDistInicial > 0) {
            const ratio = distAtual / pinchDistInicial;
            const centroX = (t1.clientX + t2.clientX) / 2;
            const centroY = (t1.clientY + t2.clientY) / 2;
            const rect = touchArea.getBoundingClientRect();
            const originX = `${Math.max(0, Math.min(100, ((centroX - rect.left) / rect.width) * 100))}%`;
            const originY = `${Math.max(0, Math.min(100, ((centroY - rect.top) / rect.height) * 100))}%`;
            aplicarTransformZoom(pinchZoomInicial * ratio, originX, originY);
          }
        }
      }, { passive: false });

      // 6. TouchEnd: Double-tap para zoom e Swipe para troca de foto
      touchArea.addEventListener('touchend', (e) => {
        if (e.target && e.target.tagName && e.target.tagName.toLowerCase() === 'video') return;
        const agora = Date.now();
        const diffTempo = agora - lastTapTempo;
        const item = midiasGaleriaModal[indiceGaleriaModal];
        if (e.changedTouches.length === 1 && e.touches.length === 0) {
          const diffX = e.changedTouches[0].clientX - touchStartX;
          const diffY = e.changedTouches[0].clientY - touchStartY;
          // Se não estiver com zoom, executa swipe lateral
          if (zoomNivel <= 1.05 && Math.abs(diffX) > 40 && Math.abs(diffX) > Math.abs(diffY)) {
            if (diffX < 0) navegarFotoGaleria(1);
            else navegarFotoGaleria(-1);
          } 
          // Toque duplo no mobile
          else if (Math.abs(diffX) < 15 && Math.abs(diffY) < 15) {
            if (diffTempo < 300 && diffTempo > 0 && item && item.tipo !== 'video') {
              const rect = touchArea.getBoundingClientRect();
              const touch = e.changedTouches[0];
              const originX = `${((touch.clientX - rect.left) / rect.width) * 100}%`;
              const originY = `${((touch.clientY - rect.top) / rect.height) * 100}%`;
              if (zoomNivel > 1.2) desativarZoom();
              else aplicarTransformZoom(2.5, originX, originY);
            }
          }
        }
        lastTapTempo = agora;
      });
    }

    // Ordem do DOM: o último aberto é o que está por cima
    const MODAIS_FECHAVEIS = [
      ['modal-config', 'fecharModalConfig'],
      ['modal-cadastro', 'fecharModalCadastro'],
      ['modal-caixa', 'fecharModalCaixa'],
      ['modal-galeria', 'fecharModalGaleria'],
      ['modal-sobre', 'fecharModalEditarSobre'],
      ['modal-detalhes', 'fecharModalDetalhes'],
      ['modal-ex-colecao', 'fecharModalExColecao'],
      ['modal-presente-dado', 'fecharModalPresenteDado']
    ];
    function modalEstaAberto(el) {
      return !!el && !el.classList.contains('hidden') && !el.classList.contains('modal-closed');
    }
    window.addEventListener('keydown', (e) => {
      if (modalEstaAberto(document.getElementById('modal-galeria'))) {
        if (e.key === 'ArrowRight') navegarFotoGaleria(1);
        else if (e.key === 'ArrowLeft') navegarFotoGaleria(-1);
      }
      if (e.key !== 'Escape' && e.key !== 'Tab') return;
      const abertos = MODAIS_FECHAVEIS.filter(([id]) => modalEstaAberto(document.getElementById(id)));
      if (!abertos.length) return;
      const [idTopo, fnFechar] = abertos[abertos.length - 1];
      if (e.key === 'Escape') {
        window[fnFechar]();
        return;
      }
      // Tab: mantém o foco dentro do modal
      const topo = document.getElementById(idTopo);
      const dlg = topo.querySelector('[role="dialog"]') || topo;
      const foco = Array.from(dlg.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'))
        .filter((x) => x.getClientRects().length > 0);
      if (!foco.length) { e.preventDefault(); return; }
      const primeiro = foco[0], ultimo = foco[foco.length - 1];
      if (e.shiftKey && (document.activeElement === primeiro || document.activeElement === dlg)) {
        e.preventDefault(); ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault(); primeiro.focus();
      }
    });

    function abrirDetalhes(id) {
      const r = bancoDados.relogios.find(item => item.id === id);
      if (!r) return;
      const isPresente = r.tipo_aquisicao === 'presente';
      const p = Math.max(1, Math.min(5, parseInt(r.prestigio) || 5));
      const a = Math.max(1, Math.min(5, parseInt(r.afeto) || 5));
      const v = Math.max(1, Math.min(5, parseInt(r.valor_rating) || 5));
      document.getElementById('detalhe-marca').innerText = r.marca;
      document.getElementById('detalhe-modelo').innerText = r.modelo;
      document.getElementById('detalhe-foto').src = r.fotos[0] ? miniatura(r.fotos[0], 800) : '';
      document.getElementById('btn-ver-todas-fotos').onclick = () => { fecharModalDetalhes(); abrirGaleriaRelogio(r.id, null, { tipo: 'relogio', id: r.id }); };
      const grid = document.getElementById('detalhes-grid');
      const valorLabel = isPresente ? 'Valor Atribuído' : 'Valor Investido';
      const origemLabel = isPresente ? 'Presente de' : 'Origem';
      const campos = [
        { label: 'Tipo de Aquisição', valor: isPresente ? '🎁 Presente Ganho' : '🛒 Compra Pessoal', destaqueTipo: true },
        { label: 'Numeração', valor: (r.numeracao && (r.selos || []).includes('limitada')) ? `Nº ${r.numeracao}` : '', destaque: true },
        { label: 'Selos', valor: selosDaPeca(r).filter(s => s.id !== 'presente').map(s => s.titulo || s.label).join(' · '), destaque: true },
        { label: 'Classificação', valor: `★ ${p} · ♥ ${a} · $ ${v}`, destaque: true },
        { label: 'Tipo', valor: r.tipo },
        { label: 'Maquinário / Calibre', valor: r.calibre, destaque: true },
        { label: 'Cor do Mostrador', valor: r.cor_mostrador },
        { label: 'Diâmetro da Caixa', valor: r.diametro },
        { label: 'Cor da Caixa', valor: r.cor_caixa },
        { label: 'Cor do Bisel', valor: r.cor_bisel },
        { label: 'Material da Correia', valor: r.material_correia },
        { label: 'Tipo da Correia', valor: r.tipo_correia },
        { label: 'Cor da Correia', valor: r.cor_correia },
        { label: 'Tipo de Fecho', valor: r.tipo_fecho },
        { label: origemLabel, valor: r.origem },
        { label: 'Entrou para a coleção em', valor: formatarData(r.data_compra) },
        (!modoVisitante && r.valor) ? { label: valorLabel, valor: r.valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }), destaqueVerde: true } : null
      ];

      grid.innerHTML = campos.filter(c => c && c.valor && c.valor.toString().trim() !== '').map(c => {
        let cor = 'text-slate-800 dark:text-slate-100';
        if (c.destaque) cor = 'text-sky-600 dark:text-sky-400 font-semibold';
        else if (c.destaqueVerde) cor = 'text-emerald-600 dark:text-emerald-400 font-semibold';
        else if (c.destaqueTipo) cor = c.valor.includes('Presente') ? 'text-rose-500 dark:text-rose-400 font-semibold' : 'text-sky-600 dark:text-sky-400 font-semibold';
        return `<div class="flex justify-between py-1 border-b border-slate-200 dark:border-[#14233a]"><span class="text-slate-500 dark:text-slate-400">${c.label}:</span><span class="${cor}">${c.valor}</span></div>`;
      }).join('') || '<p class="text-slate-500">Nenhum detalhe especificado.</p>';

      const boxDesc = document.getElementById('detalhe-box-descricao');
      if (r.descricao && r.descricao.trim()) { 
        document.getElementById('detalhe-descricao').innerText = r.descricao; 
        boxDesc.classList.remove('hidden'); 
      } else {
        boxDesc.classList.add('hidden');
      }

      const boxHist = document.getElementById('detalhe-box-historia');
      if (r.historia && r.historia.trim()) { 
        document.getElementById('detalhe-historia').innerText = r.historia; 
        boxHist.classList.remove('hidden'); 
      } else {
        boxHist.classList.add('hidden');
      }

      const boxVid = document.getElementById('detalhe-box-video');
      const playerVid = document.getElementById('detalhe-video-player');
      if (r.video && boxVid && playerVid) {
        playerVid.src = r.video;
        boxVid.classList.remove('hidden');
      } else if (boxVid) {
        boxVid.classList.add('hidden');
        if (playerVid) playerVid.src = '';
      }
      abrirModalSuave('modal-detalhes');
      lucide.createIcons();
    }

    function fecharModalDetalhes() {
      const player = document.getElementById('detalhe-video-player');
      if (player) { player.pause(); player.currentTime = 0; }
      fecharModalSuave('modal-detalhes');
    }
    async function processarArquivoParaBase64(file) {
  let arquivoFinal = file;

  // Se for HEIC ou HEIF (fotos de iPhone)
  const isHeic = file.name.toLowerCase().endsWith('.heic') || 
                 file.name.toLowerCase().endsWith('.heif') || 
                 file.type.toLowerCase().includes('heic') || 
                 file.type.toLowerCase().includes('heif');

  if (isHeic && await garantirHeic2Any()) {
    try {
      const blobJpg = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.85
      });
      // Converte o retorno em File (caso retorne array de blobs ou blob único)
      const blobReal = Array.isArray(blobJpg) ? blobJpg[0] : blobJpg;
      const novoNome = file.name.replace(/\.(heic|heif)$/i, '.jpg');
      arquivoFinal = new File([blobReal], novoNome, { type: 'image/jpeg' });
    } catch (e) {
      console.warn('Falha ao converter HEIC com heic2any:', e);
    }
  }

  // Prossegue para a compressão ou FileReader existente
  return await comprimirImagem(arquivoFinal);
}

async function converterHeicSeNecessario(file) {
  const isHeic = file.name.toLowerCase().endsWith('.heic') || 
                 file.name.toLowerCase().endsWith('.heif') || 
                 file.type.toLowerCase().includes('heic') || 
                 file.type.toLowerCase().includes('heif');

  if (isHeic && await garantirHeic2Any()) {
    try {
      const resultado = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.85
      });
      const blob = Array.isArray(resultado) ? resultado[0] : resultado;
      return new File([blob], file.name.replace(/\.(heic|heif)$/i, '.jpg'), { type: 'image/jpeg' });
    } catch (e) {
      console.warn("Falha na conversão HEIC:", e);
      return file;
    }
  }
  return file;
}

    async function processarArquivoFoto(file) {
  // Verifica se é HEIC (pela extensão ou mime type)
  const isHeic = file.name.toLowerCase().endsWith('.heic') || 
                 file.name.toLowerCase().endsWith('.heif') || 
                 file.type === 'image/heic' || 
                 file.type === 'image/heif';

  let arquivoParaComprimir = file;

  if (isHeic) {
    try {
      if (!(await garantirHeic2Any())) throw new Error('Conversor HEIC indisponível');
      // Converte HEIC para Blob JPEG
      const blobJpg = await heic2any({
        blob: file,
        toType: 'image/jpeg',
        quality: 0.9
      });

      // Cria um File válido a partir do blob convertido
      const novoNome = file.name.replace(/\.(heic|heif)$/i, '.jpg');
      arquivoParaComprimir = new File([blobJpg], novoNome, { type: 'image/jpeg' });
    } catch (err) {
      console.error('Erro ao converter HEIC:', err);
      alert('Não foi possível processar a foto HEIC. Tente tirar a foto em JPEG ou converter antes.');
      return null;
    }
  }

  // Agora envia para a sua função existente
  return await comprimirImagem(arquivoParaComprimir);
}

    function comprimirImagem(file, maxDimensao = 1200, qualidade = 0.82) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
          const img = new Image();
          img.onload = () => {
            let { width, height } = img;
            if (width > maxDimensao || height > maxDimensao) {
              if (width > height) { height = Math.round(height * (maxDimensao / width)); width = maxDimensao; }
              else { width = Math.round(width * (maxDimensao / height)); height = maxDimensao; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = width; canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, width, height);
            const dataUrl = canvas.toDataURL('image/jpeg', qualidade);
            resolve(dataUrl);
          };
          img.onerror = reject;
          img.src = e.target.result;
        };
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
    }

    function atualizarStatusRede() {
      const badge = document.getElementById('net-status-badge');
      const btnSync = document.getElementById('btn-sync-all');
      if (!navigator.onLine) {
        badge.classList.remove('hidden');
        badge.classList.add('flex');
        if (btnSync) btnSync.classList.add('opacity-50', 'pointer-events-none');
      } else {
        badge.classList.add('hidden');
        badge.classList.remove('flex');
        if (btnSync) btnSync.classList.remove('opacity-50', 'pointer-events-none');
      }
    }
    window.addEventListener('online', atualizarStatusRede);
    window.addEventListener('offline', atualizarStatusRede);

    function dataUrlToBlob(dataUrl) {
      const [header, base64] = dataUrl.split(',');
      const mime = header.match(/:(.*?);/)[1];
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return new Blob([bytes], { type: mime });
    }

async function chamarGemini(referencia, prompt) {
  const MODELO = 'gemini-3.5-flash-lite';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${MODELO}:generateContent`;

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': CONFIG.geminiKey
    },
    body: JSON.stringify({
      contents: [
        {
          parts: [{ text: prompt }]
        }
      ],
      generationConfig: {
        responseMimeType: "application/json",
        temperature: 0.2
      }
    })
  });

  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(errorData.error?.message || `Erro HTTP ${response.status}`);
  }

  const data = await response.json();
  const partes = data.candidates?.[0]?.content?.parts || [];
  const texto = partes.map(p => p.text || '').filter(Boolean).join('');

  if (!texto) {
    throw new Error('O Gemini não retornou texto válido. A resposta pode ter sido filtrada.');
  }

  return texto;
}

    async function chamarGroq(referencia, prompt) {
      if (!CONFIG.groqKey) throw new Error("Chave da Groq não configurada.");
      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${CONFIG.groqKey}`
        },
        body: JSON.stringify({
          model: 'openai/gpt-oss-120b',
          temperature: 0.2,
          max_tokens: 1000,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: 'Você é um especialista em relógios de luxo que responde estritamente em JSON válido.' },
            { role: 'user', content: prompt }
          ]
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.error?.message || `HTTP ${response.status}`);
      }

      const data = await response.json();
      return data.choices?.[0]?.message?.content;
    }

    async function buscarComIA() {
      const referencia = document.getElementById('busca-ia-referencia').value.trim();
      if (!referencia) {
        alert('Por favor, insira uma referência, modelo ou link do relógio.');
        return;
      }

      if (!CONFIG.geminiKey && !CONFIG.groqKey) {
        alert('Configure ao menos uma chave de IA (Gemini ou Groq) nas configurações.');
        abrirModalConfig();
        return;
      }

      const btnBuscar = document.getElementById('btn-buscar-ia');
      const boxStatus = document.getElementById('busca-ia-status-box');
      const txtStatus = document.getElementById('busca-ia-status-txt');
      const textoOriginal = btnBuscar.innerHTML;

      const setStatus = (msg) => {
        if (txtStatus) txtStatus.innerText = msg;
        if (boxStatus) {
          boxStatus.classList.remove('hidden');
          boxStatus.classList.add('flex');
        }
      };

      btnBuscar.disabled = true;
      btnBuscar.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Consultando...</span>`;
      lucide.createIcons();
      setStatus(`Consultando catálogo internacional para "${referencia}"...`);

      const prompt = `Você é um especialista em relógios de luxo. Com base na seguinte referência: "${referencia}"

Extraia o máximo de informações técnicas possíveis e retorne APENAS um JSON válido com os campos que conseguir identificar. Use exatamente estes nomes de campos (deixe string vazia se não souber):
{
  "marca": "string",
  "modelo": "string",
  "tipo": "string (ex: Cronógrafo, Diver, etc)",
  "calibre": "string (Movimento/Calibre)",
  "cor_mostrador": "string",
  "diametro": "string (ex: 40mm)",
  "cor_caixa": "string (Cor da Caixa)",
  "cor_bisel": "string",
  "material_correia": "string (ex: Aço, Borracha, Couro)",
  "tipo_correia": "string (ex: Articulada, Bracelete, Correia)",
  "cor_correia": "string",
  "tipo_fecho": "string (ex: Fivela, Dobrável)",
  "descricao": "string (Descrição Técnica)"
}
Retorne APENAS o JSON.`;

      let content = null;
      let provedorUsado = '';
      try {
        if (CONFIG.geminiKey) {
          try {
            setStatus("Conectando ao Google Gemini (analisando calibre e caixa)...");
            content = await chamarGemini(referencia, prompt);
            provedorUsado = 'Google Gemini';
          } catch (errGemini) {
            console.warn('Gemini falhou ou demorou, tentando fallback Groq...', errGemini);
            if (!CONFIG.groqKey) throw errGemini;
            setStatus("Gemini indisponível. Acionando Groq AI de alta velocidade...");
          }
        }

        if (!content && CONFIG.groqKey) {
          setStatus("Consultando base através do Groq AI...");
          content = await chamarGroq(referencia, prompt);
          provedorUsado = 'Groq AI';
        }

        if (!content) throw new Error('Nenhuma resposta recebida dos provedores de IA.');
        
        setStatus("Processando ficha técnica e preenchendo o formulário...");
        content = content.trim();
        if (content.startsWith('```')) {
          content = content.replace(/```(?:json)?\n?/g, '').replace(/```$/g, '').trim();
        }
        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (!jsonMatch) throw new Error('Nenhum JSON estruturado encontrado na resposta.');
        let jsonStr = jsonMatch[0].replace(/\\n/g, ' ').replace(/\\r/g, ' ');
        const dadosRelogio = JSON.parse(jsonStr);
        const campos = [
          'marca', 'modelo', 'tipo', 'calibre', 'cor_mostrador',
          'diametro', 'cor_caixa', 'cor_bisel', 'material_correia',
          'tipo_correia', 'cor_correia', 'tipo_fecho', 'descricao'
        ];
        let camposPreenchidos = 0;
        campos.forEach(campo => {
          if (dadosRelogio[campo] && dadosRelogio[campo].toString().trim() !== '') {
            const input = document.getElementById(campo);
            if (input) {
              input.value = dadosRelogio[campo];
              camposPreenchidos++;
            }
          }
        });

        if (camposPreenchidos === 0) {
          alert('Não foi possível extrair dados específicos deste relógio. Tente fornecer o nome da marca junto à referência.');
        } else {
          setStatus(`Ficha preenchida com sucesso via ${provedorUsado}!`);
          setTimeout(() => {
            if (boxStatus) {
              boxStatus.classList.add('hidden');
              boxStatus.classList.remove('flex');
            }
          }, 3500);
        }

      } catch (error) {
        console.error('Erro na busca com IA:', error);
        alert(`Erro na busca com IA: ${error.message}\n\nVerifique suas credenciais nas configurações.`);
        if (boxStatus) {
          boxStatus.classList.add('hidden');
          boxStatus.classList.remove('flex');
        }
      } finally {
        btnBuscar.disabled = false;
        btnBuscar.innerHTML = textoOriginal;
        lucide.createIcons();
      }
    }

    function obterDuracaoVideo(file) {
      return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        const url = URL.createObjectURL(file);
        video.src = url;
        video.onloadedmetadata = () => {
          URL.revokeObjectURL(url);
          resolve(video.duration);
        };
        video.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Formato de vídeo inválido ou não suportado."));
        };
      });
    }

    function comprimirVideoNativo(file, maxLargura = 720, targetBitrate = 2500000) {
      return new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.muted = true;
        video.playsInline = true;
        const url = URL.createObjectURL(file);
        video.src = url;
        video.onloadedmetadata = () =>
         {
          if (video.duration > 31) {
            URL.revokeObjectURL(url);
            return reject(new Error("O vídeo ultrapassa 30 segundos. Por favor, corte antes de enviar."));
          }

          let w = video.videoWidth;
          let h = video.videoHeight;
          if (w > maxLargura || h > maxLargura) {
            if (w > h) {
              h = Math.round(h * (maxLargura / w));
              w = maxLargura;
            } else {
              w = Math.round(w * (maxLargura / h));
              h = maxLargura;
            }
          }
          w = w % 2 === 0 ? w : w - 1;
          h = h % 2 === 0 ? h : h - 1;

          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          const stream = canvas.captureStream ? canvas.captureStream(24) : null;
          if (!stream) {
            URL.revokeObjectURL(url);
            return reject(new Error("Seu navegador não suporta captura de canvas para compressão."));
          }

          let mime = 'video/mp4';
          if (!MediaRecorder.isTypeSupported('video/mp4')) {
            mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8') ? 'video/webm;codecs=vp8' : 'video/webm';
          }

          let mediaRecorder;
          try {
            mediaRecorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: targetBitrate });
          } catch (e) {
            mediaRecorder = new MediaRecorder(stream);
          }

          const chunks = [];
          mediaRecorder.ondataavailable = (e) => {
            if (e.data && e.data.size > 0) chunks.push(e.data);
          };

          mediaRecorder.onstop = () => {
            URL.revokeObjectURL(url);
            stream.getTracks().forEach(track => track.stop());
            const ext = mime.includes('mp4') ? 'mp4' : 'webm';
            const blob = new Blob(chunks, { type: mime });
            const novoArquivo = new File([blob], file.name.replace(/\.[^/.]+$/, `.${ext}`), { type: mime });
            resolve(novoArquivo);
          };

          video.currentTime = 0;
          video.play().then(() => {
            mediaRecorder.start(100);
            function processarFrame() {
              if (video.paused || video.ended) {
                if (mediaRecorder.state === 'recording') mediaRecorder.stop();
                return;
              }
              ctx.drawImage(video, 0, 0, w, h);
              requestAnimationFrame(processarFrame);
            }
            processarFrame();
          }).catch(err => {
            URL.revokeObjectURL(url);
            stream.getTracks().forEach(track => track.stop());
            reject(err);
          });
        };

        video.onerror = () => {
          URL.revokeObjectURL(url);
          reject(new Error("Formato de vídeo não suportado pelo navegador."));
        };
      });
    }

    document.getElementById('video-file')?.addEventListener('change', async function(e) {
      const file = e.target.files[0];
        if (!file) return;
      const nomeContainer = document.getElementById('video-manager-nome');
      const boxContainer = document.getElementById('video-manager-container');
        if (file.size > 80 * 1024 * 1024) {
        alert("O vídeo original ultrapassa 80MB. Grave um vídeo mais curto ou reduza a resolução na câmera.");
        this.value = '';
        return;
      }
      boxContainer.classList.remove('hidden');
      nomeContainer.innerText = "Analisando duração do vídeo...";
        try {
        const duracao = await obterDuracaoVideo(file);
        if (duracao > 31) {
          alert(`O vídeo selecionado tem ${Math.round(duracao)}s. O limite máximo permitido é de 30 segundos.`);
          this.value = '';
          boxContainer.classList.add('hidden');
          return;
        }
          if (file.size > 20 * 1024 * 1024) {
            nomeContainer.innerText = `Otimizando vídeo (${(file.size / (1024 * 1024)).toFixed(1)}MB)... aguarde`;
          const videoOtimizado = await comprimirVideoNativo(file);
          videoFileParaUpload = videoOtimizado;
          nomeContainer.innerText = `Vídeo otimizado: ${(videoOtimizado.size / (1024 * 1024)).toFixed(1)}MB (${Math.round(duracao)}s)`;
        } else {
          videoFileParaUpload = file;
          nomeContainer.innerText = `Vídeo anexado: ${(file.size / (1024 * 1024)).toFixed(1)}MB (${Math.round(duracao)}s)`;
        }
      } catch (err) {
        alert("Erro ao validar vídeo: " + err.message);
        this.value = '';
        boxContainer.classList.add('hidden');
      }
    });
        // Prévia imediata de fotos ao selecionar no Relógio
    document.getElementById('fotos-files')?.addEventListener('change', async function(e) {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const dataUrlComprimido = await comprimirImagem(file);
        fotosRelogioAtual.push(dataUrlComprimido);
      }
      this.value = ''; // Limpa para permitir selecionar mais fotos se quiser
      renderGerenciadorFotosRelogio();
    });

    // Prévia imediata de fotos ao selecionar na Caixa
    document.getElementById('caixa-fotos-files')?.addEventListener('change', async function(e) {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const dataUrlComprimido = await comprimirImagem(file);
        fotosCaixaAtual.push(dataUrlComprimido);
      }
      this.value = '';
      renderGerenciadorFotosCaixa();
    });

    function removerVideoRelogio() {
      if (videoRelogioAtual) videoRelogioExcluir = videoRelogioAtual;
      videoRelogioAtual = null;
      videoFileParaUpload = null;
      const inp = document.getElementById('video-file');
      if (inp) inp.value = '';
      document.getElementById('video-manager-container').classList.add('hidden');
    }

    function abrirModalCadastro() {
      if (modoVisitante) return;
      document.getElementById('form-relogio').reset();
      document.getElementById('edit-id').value = '';
      document.getElementById('modal-form-title').innerText = "Cadastrar Novo Relógio";
      document.getElementById('btn-salvar').innerText = "Salvar Novo Relógio";
      const btnDel = document.getElementById('btn-excluir-modal-relogio');
        if (btnDel) {
        btnDel.classList.add('hidden');
        btnDel.classList.remove('flex');
      }

      fotosRelogioAtual = []; fotosRelogioExcluir = [];
      videoRelogioAtual = null; videoRelogioExcluir = null; videoFileParaUpload = null;
      document.getElementById('video-manager-container').classList.add('hidden');
      renderGerenciadorFotosRelogio();
      atualizarLabelValor();
      abrirModalSuave('modal-cadastro');
    }
    function fecharModalCadastro() { fecharModalSuave('modal-cadastro'); }
    function editarRelogio(id) {
      if (modoVisitante) return;
      const r = bancoDados.relogios.find(item => item.id === id);
        if (!r) return;
      const fileFotoInp = document.getElementById('fotos-files');
      const fileVidInp = document.getElementById('video-file');
        if (fileFotoInp) fileFotoInp.value = '';
        if (fileVidInp) fileVidInp.value = '';
      document.getElementById('modal-form-title').innerText = `Editar: ${r.marca} ${r.modelo}`;
      document.getElementById('btn-salvar').innerText = "Salvar Alterações";
      document.getElementById('edit-id').value = r.id;
      const btnDel = document.getElementById('btn-excluir-modal-relogio');
        if (btnDel) {        btnDel.classList.remove('hidden');        btnDel.classList.add('flex');      }
      document.getElementById('marca').value = r.marca || '';
      document.getElementById('modelo').value = r.modelo || '';
      document.getElementById('tipo').value = r.tipo || '';
      document.getElementById('tipo-aquisicao').value = r.tipo_aquisicao || 'compra';
      ['limitada', 'replica', 'inspirado', 'homage'].forEach(s => { const c = document.getElementById('selo-' + s); if (c) c.checked = (r.selos || []).includes(s); });
      const campoNumeracao = document.getElementById('numeracao'); if (campoNumeracao) campoNumeracao.value = r.numeracao || '';
      document.getElementById('data_compra').value = r.data_compra || '';
      document.getElementById('valor').value = r.valor || '';
      document.getElementById('origem').value = r.origem || '';
      document.getElementById('rating-prestigio').value = r.prestigio || '5';
      document.getElementById('rating-afeto').value = r.afeto || '5';
      document.getElementById('rating-valor').value = r.valor_rating || '5';
      document.getElementById('calibre').value = r.calibre || '';
      document.getElementById('cor_mostrador').value = r.cor_mostrador || '';
      document.getElementById('diametro').value = r.diametro || '';
      document.getElementById('cor_caixa').value = r.cor_caixa || '';
      document.getElementById('cor_bisel').value = r.cor_bisel || '';
      document.getElementById('material_correia').value = r.material_correia || '';
      document.getElementById('tipo_correia').value = r.tipo_correia || '';
      document.getElementById('cor_correia').value = r.cor_correia || '';
      document.getElementById('tipo_fecho').value = r.tipo_fecho || '';
      document.getElementById('descricao').value = r.descricao || '';
      document.getElementById('historia').value = r.historia || '';
      fotosRelogioAtual = [...(r.fotos || [])]; 
      fotosRelogioExcluir = [];
      videoRelogioAtual = r.video || null;
      videoRelogioExcluir = null;
      videoFileParaUpload = null;
      const vContainer = document.getElementById('video-manager-container');
        if (videoRelogioAtual) {
        document.getElementById('video-manager-nome').innerText = "Vídeo atual anexado";
        vContainer.classList.remove('hidden');
      } else {
        vContainer.classList.add('hidden');
      }
      renderGerenciadorFotosRelogio();
      atualizarLabelValor();
      abrirModalSuave('modal-cadastro');
      lucide.createIcons();
    }

    function excluirRelogioModalAtual() {
      if (modoVisitante) return;
      const id = document.getElementById('edit-id').value;
      if (!id) return;
      fecharModalCadastro();
      removerRelogio(id);
    }

    async function salvarRelogioLocal(e) {
      e.preventDefault();
      if (modoVisitante) return;
      const editId = document.getElementById('edit-id').value;
      const targetId = editId || `rlg-${Date.now()}`;
        pendingChanges.fotosParaExcluir.push(...fotosRelogioExcluir);
        if (videoRelogioExcluir) {
        pendingChanges.videosParaExcluir.push(videoRelogioExcluir);        }
        if (editId && videoFileParaUpload) {
        const relogioAntigo = bancoDados.relogios.find(r => r.id === editId);
        if (relogioAntigo && relogioAntigo.video && !pendingChanges.videosParaExcluir.includes(relogioAntigo.video)) {
          pendingChanges.videosParaExcluir.push(relogioAntigo.video);        }
      }
        if (videoFileParaUpload) {
        pendingChanges.videosParaEnviar.push({ file: videoFileParaUpload, relogioId: targetId });
        videoRelogioAtual = URL.createObjectURL(videoFileParaUpload);
      }
  // Enfileira apenas as fotos novas (base64) do relógio sem duplicar
  fotosRelogioAtual.forEach((url, i) => {
    if (url.startsWith('data:')) {
      const jaEnfileirado = pendingChanges.fotosParaEnviar.some(p => p.tempUrl === url);
      if (!jaEnfileirado) {
        pendingChanges.fotosParaEnviar.push({
          blob: dataUrlToBlob(url),
          nomeOriginal: `foto_${i}.jpg`,
          itemId: targetId,
          isCaixa: false,
          tempUrl: url
        });
      }
    }
  });

      const dadosRelogio = {
        id: targetId,
        marca: document.getElementById('marca').value.trim(),
        modelo: document.getElementById('modelo').value.trim(),
        tipo: document.getElementById('tipo').value.trim(),
        tipo_aquisicao: document.getElementById('tipo-aquisicao').value,
        selos: ['limitada', 'replica', 'inspirado', 'homage'].filter(s => { const c = document.getElementById('selo-' + s); return c && c.checked; }),
        numeracao: (document.getElementById('selo-limitada') && document.getElementById('selo-limitada').checked) ? ((document.getElementById('numeracao').value || '').trim() || undefined) : undefined,
        data_compra: document.getElementById('data_compra').value,
        valor: parseFloat(document.getElementById('valor').value) || 0,
        origem: document.getElementById('origem').value.trim(),
        prestigio: parseInt(document.getElementById('rating-prestigio').value) || 5,
        afeto: parseInt(document.getElementById('rating-afeto').value) || 5,
        valor_rating: parseInt(document.getElementById('rating-valor').value) || 5,
        calibre: document.getElementById('calibre').value.trim(),
        cor_mostrador: document.getElementById('cor_mostrador').value.trim(),
        diametro: normalizarDiametro(document.getElementById('diametro').value),
        cor_caixa: document.getElementById('cor_caixa').value.trim(),
        cor_bisel: document.getElementById('cor_bisel').value.trim(),
        material_correia: document.getElementById('material_correia').value.trim(),
        tipo_correia: document.getElementById('tipo_correia').value.trim(),
        cor_correia: document.getElementById('cor_correia').value.trim(),
        tipo_fecho: document.getElementById('tipo_fecho').value.trim(),
        descricao: document.getElementById('descricao').value.trim(),
        historia: document.getElementById('historia').value.trim(),
        fotos: fotosRelogioAtual,
        video: videoRelogioAtual
      };
        if (editId) { 
        const idx = bancoDados.relogios.findIndex(r => r.id === editId); 
        if (idx !== -1) bancoDados.relogios[idx] = dadosRelogio; 
      } else { 
        bancoDados.relogios.push(dadosRelogio); 
      }
      bancoDados.relogios.sort((a, b) => new Date(a.data_compra || 0) - new Date(b.data_compra || 0));
      fecharModalCadastro();
      atualizarStatusPendencias(true);
      renderizarTudo();
      if (abaAtiva === 'geral') carregarDashboardGeral();
      if (abaAtiva === 'galeria') renderizarGaleria();
      salvarEstadoLocalIndexedDB();
    }

async function salvarCaixaLocal(e) {
  e.preventDefault();
  if (modoVisitante) return;
  const editId = document.getElementById('edit-caixa-id').value;
  const targetId = editId || `box-${Date.now()}`;
  
  pendingChanges.fotosParaExcluir.push(...fotosCaixaExcluir);

  // Enfileira apenas as fotos novas (base64) da caixa sem duplicar
  fotosCaixaAtual.forEach((url, i) => {
    if (url.startsWith('data:')) {
      const jaEnfileirado = pendingChanges.fotosParaEnviar.some(p => p.tempUrl === url);
      if (!jaEnfileirado) {
        pendingChanges.fotosParaEnviar.push({
          blob: dataUrlToBlob(url),
          nomeOriginal: `caixa_${i}.jpg`,
          itemId: targetId,
          isCaixa: true,
          tempUrl: url
        });
      }
    }
  });

  const dadosCaixa = {
    id: targetId,
    nome: document.getElementById('caixa-nome').value.trim(),
    capacidade: parseInt(document.getElementById('caixa-capacidade').value) || 0,
    data_aquisicao: document.getElementById('caixa-data').value,
    status: document.getElementById('caixa-status').value.trim(),
    observacoes: document.getElementById('caixa-obs').value.trim(),
    fotos: fotosCaixaAtual
  };

  if (editId) { 
    const idx = bancoDados.caixas.findIndex(c => c.id === editId); 
    if (idx !== -1) bancoDados.caixas[idx] = dadosCaixa; 
  } else { 
    bancoDados.caixas.push(dadosCaixa); 
  }
  bancoDados.caixas.sort((a, b) => new Date(a.data_aquisicao || 0) - new Date(b.data_aquisicao || 0));
  fecharModalCaixa();
  atualizarStatusPendencias(true);
  renderizarTudo();
  if (abaAtiva === 'geral') carregarDashboardGeral();
  if (abaAtiva === 'galeria') renderizarGaleria();
  salvarEstadoLocalIndexedDB();
}

    function removerRelogio(id) {
      if (modoVisitante) return;
      const idx = bancoDados.relogios.findIndex(r => r.id === id);
        if (idx === -1) return;
      const relogio = bancoDados.relogios[idx];
        if (!confirm(`Remover "${relogio.modelo}" do acervo local? As mídias serão removidas ao sincronizar.`)) return;
      pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(f => f.itemId !== id);
        if (pendingChanges.videosParaEnviar) {
        pendingChanges.videosParaEnviar = pendingChanges.videosParaEnviar.filter(v => v.relogioId !== id);
      }
        if (relogio.fotos) pendingChanges.fotosParaExcluir.push(...relogio.fotos);
        if (relogio.video) {
        if (!pendingChanges.videosParaExcluir) pendingChanges.videosParaExcluir = [];
        pendingChanges.videosParaExcluir.push(relogio.video);
      }
      bancoDados.relogios.splice(idx, 1);
      atualizarStatusPendencias(true);
      renderizarTudo();
      if (abaAtiva === 'geral') carregarDashboardGeral();
      if (abaAtiva === 'galeria') renderizarGaleria();
      salvarEstadoLocalIndexedDB();
    }

    function removerCaixa(id) {
      if (modoVisitante) return;
      const idx = bancoDados.caixas.findIndex(c => c.id === id);
        if (idx === -1) return;
      const caixa = bancoDados.caixas[idx];
        if (!confirm(`Remover caixa "${caixa.nome}"? As fotos serão removidas ao sincronizar.`)) return;
      pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(f => f.itemId !== id);
        if (caixa.fotos) pendingChanges.fotosParaExcluir.push(...caixa.fotos);
      bancoDados.caixas.splice(idx, 1);
      atualizarStatusPendencias(true);
      renderizarTudo();
        if (abaAtiva === 'geral') carregarDashboardGeral();      salvarEstadoLocalIndexedDB();
    }

    async function sincronizarTudoComGithub() {
      if (modoVisitante) return;
      if (!CONFIG.token) { 
        alert("Configure seu Token do GitHub antes de sincronizar!"); 
        abrirModalConfig(); 
        return; 
      }
      
      const btnSync = document.getElementById('btn-sync-all');
      btnSync.disabled = true;
      btnSync.innerHTML = `<i data-lucide="loader-2" class="w-3.5 h-3.5 animate-spin"></i><span>Sincronizando...</span>`;
      lucide.createIcons();
      try {
        await obterShaAtual();
        const fotosExcluirUnicas = [...new Set(pendingChanges.fotosParaExcluir)];
        while (fotosExcluirUnicas.length > 0) {
          const url = fotosExcluirUnicas[0];
          await deletarArquivoFisicoGithub(url);
          fotosExcluirUnicas.shift();
          pendingChanges.fotosParaExcluir = pendingChanges.fotosParaExcluir.filter(u => u !== url);
        }

        const videosExcluirUnicos = [...new Set(pendingChanges.videosParaExcluir || [])];
        while (videosExcluirUnicos.length > 0) {
          const url = videosExcluirUnicos[0];
          await deletarArquivoFisicoGithub(url);
          videosExcluirUnicos.shift();
          pendingChanges.videosParaExcluir = pendingChanges.videosParaExcluir.filter(u => u !== url);
        }

        while (pendingChanges.fotosParaEnviar.length > 0) {
          const item = pendingChanges.fotosParaEnviar[0];
          const nomeBase = (item.nomeOriginal || item.file?.name || 'foto.jpg').replace(/\.[^/.]+$/, '');
          const nomeLimpo = nomeBase.replace(/[^a-zA-Z0-9._-]/g, '_');
          
          // CORRIGIDO: Suporte ao prefixo ex-
          let prefixo = 'watch';
          if (item.isCaixa) prefixo = 'caixa';
          else if (item.isExColecao) prefixo = 'ex';
          else if (item.isPresenteDado) prefixo = 'presente';

          const nomeArquivo = `images/${prefixo}-${Date.now()}-${nomeLimpo}.jpg`;
          const blobParaEnviar = item.blob || item.file;
          const base64Content = await toBase64(blobParaEnviar);
          const res = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/${nomeArquivo}`, {
            method: 'PUT', 
            headers: { Authorization: `token ${CONFIG.token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ message: `upload: ${nomeLimpo}.jpg`, content: base64Content })
          });
          if (!res.ok) {
            const errJson = await res.json().catch(() => ({}));
            throw new Error(`Falha no upload da foto (${nomeLimpo}): ` + tratarErroHttpGithub(res, errJson));
          }
          const imgData = await res.json();
          const githubUrl = imgData.content.download_url;

          if (item.isCaixa) {
            const caixaAlvo = bancoDados.caixas.find(c => c.id === item.itemId);
            if (caixaAlvo && caixaAlvo.fotos) { 
              const idxFoto = caixaAlvo.fotos.indexOf(item.tempUrl); 
              if (idxFoto !== -1) caixaAlvo.fotos[idxFoto] = githubUrl; 
            }
          } else if (item.isPresenteDado) {
            const pdAlvo = (bancoDados.presentes_dados || []).find(x => String(x.id) === String(item.itemId));
            if (pdAlvo && pdAlvo.foto === item.tempUrl) pdAlvo.foto = githubUrl;
          } else if (item.isExColecao) {
            const exAlvo = (bancoDados.ex_colecao || []).find(x => String(x.id) === String(item.itemId));
            if (exAlvo && exAlvo.foto === item.tempUrl) {
              exAlvo.foto = githubUrl;
            }
          } else {
            const relogioAlvo = bancoDados.relogios.find(r => r.id === item.itemId);
            if (relogioAlvo && relogioAlvo.fotos) { 
              const idxFoto = relogioAlvo.fotos.indexOf(item.tempUrl); 
              if (idxFoto !== -1) relogioAlvo.fotos[idxFoto] = githubUrl; 
            }
          }
          pendingChanges.fotosParaEnviar.shift();
        }

            if (pendingChanges.videosParaEnviar) {
            while (pendingChanges.videosParaEnviar.length > 0) {
            const itemVid = pendingChanges.videosParaEnviar[0];
            const ext = itemVid.file.type?.includes('webm') ? 'webm' : 'mp4';
            const base64Vid = await toBase64(itemVid.file);
            const nomeVid = `videos/video-${itemVid.relogioId}-${Date.now()}.${ext}`;
            const resVid = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/${nomeVid}`, {
              method: 'PUT',
              headers: { Authorization: `token ${CONFIG.token}`, 'Content-Type': 'application/json' },
              body: JSON.stringify({ message: `upload video: ${itemVid.relogioId}`, content: base64Vid })
            });
              if (!resVid.ok) {
            const errJson = await resVid.json().catch(() => ({}));
              throw new Error(`Falha no upload do vídeo: ` + tratarErroHttpGithub(resVid, errJson));
            }
            const vidData = await resVid.json();
            const rAlvo = bancoDados.relogios.find(r => r.id === itemVid.relogioId);
              if (rAlvo) rAlvo.video = vidData.content.download_url;
            pendingChanges.videosParaEnviar.shift();
          }
        }
        const shaEsperado = await salvarJsonGithub("chore: sincronização em lote de relógios e caixas");
        await limparEstadoLocalIndexedDB();
        atualizarStatusPendencias(false);
        iniciarVerificacaoDeploy(shaEsperado);
      } catch (err) {
        alert("Erro na sincronização: " + err.message);
        btnSync.disabled = false;
        btnSync.innerHTML = `<i data-lucide="cloud-upload" class="w-3.5 h-3.5"></i><span>Sincronizar</span>`;
        lucide.createIcons();
      }
    }
   
    async function salvarJsonGithub(mensagemCommit) {
      const updatedJsonContent = btoa(unescape(encodeURIComponent(JSON.stringify(bancoDados, null, 2))));
      const shaEsperado = await calcularShaEsperado(updatedJsonContent);
      const res = await fetch(`https://api.github.com/repos/${CONFIG.user}/${CONFIG.repo}/contents/relogios.json`, {
        method: 'PUT', 
        headers: { Authorization: `token ${CONFIG.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: mensagemCommit, content: updatedJsonContent, sha: fileSha })
      });
        if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error("Erro ao salvar relogios.json: " + tratarErroHttpGithub(res, errJson));
      }
      const resData = await res.json();
      if (resData.content && resData.content.sha) {
        fileSha = resData.content.sha;
      }
      return shaEsperado;
    }

    function tratarErroHttpGithub(res, corpoErro = {}) {
      if (res.status === 401) {
        return "Token do GitHub inválido, revogado ou expirado. Verifique as configurações.";
      }
      if (res.status === 403) {
        const remaining = res.headers.get('x-ratelimit-remaining');
        if (remaining === '0') {
          const resetTime = new Date(res.headers.get('x-ratelimit-reset') * 1000).toLocaleTimeString();
          return `Limite de requisições do GitHub excedido! O limite será liberado às ${resetTime}.`;
        }
        return "Acesso proibido (403). Seu Token PAT precisa de permissão de escrita ('repo' ou 'contents:write').";
      }
      if (res.status === 404) {
        return "Repositório ou arquivo não encontrado. Verifique Usuário e Nome do Repositório nas configurações.";
      }
      if (res.status === 409) {
        return "Conflito de versão (409): o arquivo no GitHub foi alterado recentemente. Tente sincronizar novamente.";
      }
      return corpoErro.message || `Erro HTTP ${res.status}`;
    }

    async function calcularShaEsperado(conteudoBase64) {
      const conteudoRaw = Uint8Array.from(atob(conteudoBase64), c => c.charCodeAt(0));
      const header = new TextEncoder().encode(`blob ${conteudoRaw.length}\0`);
      const combined = new Uint8Array(header.length + conteudoRaw.length);
      combined.set(header);
      combined.set(conteudoRaw, header.length);
      const hashBuffer = await crypto.subtle.digest('SHA-1', combined);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    }

    function iniciarVerificacaoDeploy(shaEsperado) {
      const modal = document.getElementById('modal-deploy');
      const countdown = document.getElementById('deploy-countdown');
      const progressBar = document.getElementById('deploy-progress-bar');
      const ponteiroRelogio = document.getElementById('deploy-clock-hand');
        if (modal) modal.classList.remove('hidden');
        if (countdown) countdown.textContent = 'Publicando...';
        if (progressBar) progressBar.style.width = '0%';
        if (ponteiroRelogio) ponteiroRelogio.style.transform = 'rotate(0deg)';
      const maxTentativas = 60;
      const intervaloMs = 5000;
      let tentativa = 0;
      
      async function verificar() {
        tentativa++;
        const percentual = Math.min((tentativa / maxTentativas) * 100, 100);
          if (progressBar) progressBar.style.width = `${percentual}%`;
          if (countdown) countdown.textContent = `Verificando... ${tentativa}/${maxTentativas}`;
          if (ponteiroRelogio) {
          ponteiroRelogio.style.transform = `rotate(${tentativa * 6}deg)`;
        }
        try {
          const respostaRaw = await fetch(`relogios.json?t=${Date.now()}`, {
            cache: 'no-store'
          });
          if (!respostaRaw.ok) {
            throw new Error(`HTTP ${respostaRaw.status}`);
          }
          const textoJson = await respostaRaw.text();
          const base64Json = btoa(unescape(encodeURIComponent(textoJson)));
          const shaPublicado = await calcularShaEsperado(base64Json);
            if (shaPublicado === shaEsperado) {
            if (countdown) countdown.textContent = 'Publicado! Recarregando...';
            if (progressBar) progressBar.style.width = '100%';
            if (ponteiroRelogio) ponteiroRelogio.style.transform = 'rotate(360deg)';
              setTimeout(() => {
              location.reload();
            }, 1000);
            return;
          }
        
          console.log(`[DeployCheck] tentativa ${tentativa}: SHA não corresponde.`);
          
        } catch (erro) {
          console.warn(`[DeployCheck] tentativa ${tentativa}: ${erro.message}`);
        }
        
        if (tentativa < maxTentativas) {
          setTimeout(verificar, intervaloMs);
        } else {
          if (countdown) countdown.textContent = 'Tempo esgotado. Recarregando...';
          if (progressBar) progressBar.style.width = '100%';
          setTimeout(() => {
            location.reload();
          }, 1000);
        }
      }
      verificar();
    }

    function definirFiltroPill(pill) {
      filtroPillAtivo = pill;
      renderizarPillsFiltros();
      aplicarFiltrosEOrdem();
    }

    function renderizarPillsFiltros() {
      const container = document.getElementById('pills-filtros');
        if (!container) return;
      const totalTodos = bancoDados.relogios.length;
      const totalPres = bancoDados.relogios.filter(r => r.tipo_aquisicao === 'presente').length;
      const contarSelo = (id) => bancoDados.relogios.filter(r => (r.selos || []).includes(id)).length;
      const totalAut = bancoDados.relogios.filter(r => (r.calibre || '').toLowerCase().match(/autom|nh3|miyota/)).length;
      const totalQtz = bancoDados.relogios.filter(r => (r.calibre || '').toLowerCase().match(/quart|bateria/)).length;
      const totalCrono = bancoDados.relogios.filter(r => (r.tipo || '').toLowerCase().includes('cron')).length;
      const totalDiver = bancoDados.relogios.filter(r => (r.tipo || '').toLowerCase().includes('diver')).length;
      const pills = [
        { id: 'todos', label: `Todos (${totalTodos})`, icon: 'layers' },
        { id: 'presente', label: `Presentes (${totalPres})`, icon: 'gift' },
        { id: 'limitada', label: `Limitadas (${contarSelo('limitada')})`, icon: 'gem' },
        { id: 'replica', label: `Réplicas (${contarSelo('replica')})`, icon: 'copy' },
        { id: 'inspirado', label: `Inspirados (${contarSelo('inspirado')})`, icon: 'lightbulb' },
        { id: 'homage', label: `Homage (${contarSelo('homage')})`, icon: 'award' },
        { id: 'automatico', label: `Automáticos (${totalAut})`, icon: 'cog' },
        { id: 'quartzo', label: `Quartzo (${totalQtz})`, icon: 'zap' },
        { id: 'cronografo', label: `Cronógrafos (${totalCrono})`, icon: 'timer' },
        { id: 'diver', label: `Diver (${totalDiver})`, icon: 'anchor' }
      ];

      setTimeout(() => pills.forEach(p => { const m = p.label.match(/^(.*) \((\d+)\)$/); if (m) animarContagem('pill-' + p.id, parseInt(m[2], 10), (n) => `${m[1]} (${n})`, true, 800, true); }), 0);
      container.innerHTML = pills.map(p => {
        const ativo = filtroPillAtivo === p.id;
        const cls = ativo
          ? "pill-filtro ativo font-semibold shadow-sm"
          : "pill-filtro";
        return `
          <button type="button" style="--c: ${corPill(p.id)}" data-action="definirFiltroPill" data-args='["${p.id}"]' class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full whitespace-nowrap transition text-[11px] ${cls}">
            <i data-lucide="${p.icon}" class="w-3 h-3 flex-shrink-0"></i>
            <span id="pill-${p.id}">${p.label}</span>
          </button>
        `;
      }).join('');
      lucide.createIcons();
    }

    function aplicarFiltrosEOrdem() {
      const termo = (document.getElementById('search').value || '').toLowerCase();
      const criterio = document.getElementById('sort-select').value;
        let filtrados = bancoDados.relogios.filter(r => {
      const atendeBusca = (r.marca && r.marca.toLowerCase().includes(termo)) ||
          (r.modelo && r.modelo.toLowerCase().includes(termo)) ||
          (r.tipo && r.tipo.toLowerCase().includes(termo)) ||
          (r.calibre && r.calibre.toLowerCase().includes(termo)) ||
          (r.cor_mostrador && r.cor_mostrador.toLowerCase().includes(termo)) ||
          selosDaPeca(r).some(s => (s.titulo || s.label).toLowerCase().includes(termo));
        if (!atendeBusca) return false;
        if (filtroPillAtivo === 'todos') return true;
        if (filtroPillAtivo === 'presente') return r.tipo_aquisicao === 'presente';
        if (['limitada', 'replica', 'inspirado', 'homage'].includes(filtroPillAtivo)) return (r.selos || []).includes(filtroPillAtivo);
        const cal = (r.calibre || '').toLowerCase();
        if (filtroPillAtivo === 'automatico') return cal.includes('autom') || cal.includes('nh3') || cal.includes('miyota');
        if (filtroPillAtivo === 'quartzo') return cal.includes('quart') || cal.includes('bateria');
        const tip = (r.tipo || '').toLowerCase();
        if (filtroPillAtivo === 'diver') return tip.includes('diver');
        if (filtroPillAtivo === 'cronografo') return tip.includes('cron');
        return true;
      });

      filtrados.sort((a, b) => {
        if (criterio === 'data_asc') return new Date(a.data_compra || 0) - new Date(b.data_compra || 0);
        if (criterio === 'data_desc') return new Date(b.data_compra || 0) - new Date(a.data_compra || 0);
        if (criterio === 'valor_desc') return (b.valor || 0) - (a.valor || 0);
        if (criterio === 'valor_asc') return (a.valor || 0) - (b.valor || 0);
        if (criterio === 'marca_asc') return (a.marca || '').localeCompare(b.marca || '');
        return new Date(b.data_compra || 0) - new Date(a.data_compra || 0);
      });
      renderRelogios(filtrados);
    }

    document.getElementById('search').addEventListener('input', () => {
      clearTimeout(debounceSearchTimer);
      debounceSearchTimer = setTimeout(aplicarFiltrosEOrdem, 300);
    });

    function toBase64(fileOrBlob) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          const res = reader.result;
          resolve(res.split(',')[1]);
        };
        reader.onerror = reject;
        reader.readAsDataURL(fileOrBlob);
      });
    }

    // ================= GERENCIADOR DE FOTOS: RELÓGIOS =================
    function renderGerenciadorFotosRelogio() {
      const container = document.getElementById('fotos-manager-container');
      const list = document.getElementById('fotos-manager-list');
      if (!container || !list) return;

      if (fotosRelogioAtual.length === 0) {
        container.classList.add('hidden');
        list.innerHTML = '';
        return;
      }

      container.classList.remove('hidden');
      list.innerHTML = fotosRelogioAtual.map((url, idx) => `
        <div class="relative group rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-black aspect-square flex items-center justify-center">
          <img src="${miniatura(url, 320)}" loading="lazy" decoding="async" class="w-full h-full object-cover">
          
          ${idx === 0 
            ? '<span class="absolute top-1 left-1 bg-sky-500 text-slate-950 font-bold text-[9px] px-1.5 py-0.5 rounded shadow z-10 flex items-center gap-0.5">★ Capa</span>' 
            : `<button type="button" data-action="definirCapaRelogio" data-args='[${idx}]' title="Tornar Capa Principal" class="absolute top-1 left-1 bg-black/70 hover:bg-sky-500 text-white hover:text-slate-950 p-1 rounded transition text-[10px] font-bold z-10 shadow">
                 <i data-lucide="star" class="w-3 h-3"></i>
               </button>`
          }

          <div class="absolute bottom-1 inset-x-1 flex items-center justify-between gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition z-10">
            <div class="flex gap-1">
              ${idx > 0 ? `
                <button type="button" data-action="moverFotoRelogio" data-args='[${idx},-1]' title="Mover para esquerda" class="bg-black/80 hover:bg-slate-800 text-white p-1 rounded shadow">
                  <i data-lucide="chevron-left" class="w-3 h-3"></i>
                </button>
              ` : ''}
              ${idx < fotosRelogioAtual.length - 1 ? `
                <button type="button" data-action="moverFotoRelogio" data-args='[${idx},1]' title="Mover para direita" class="bg-black/80 hover:bg-slate-800 text-white p-1 rounded shadow">
                  <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </button>
              ` : ''}
            </div>
            <button type="button" data-action="excluirFotoGerenciadorRelogio" data-args='[${idx}]' title="Excluir Foto" class="bg-red-600/90 hover:bg-red-500 text-white p-1 rounded shadow ml-auto">
              <i data-lucide="trash-2" class="w-3 h-3"></i>
            </button>
          </div>
        </div>
      `).join('');
      lucide.createIcons();
    }

    function definirCapaRelogio(idx) {
      if (idx <= 0 || idx >= fotosRelogioAtual.length) return;
      const foto = fotosRelogioAtual.splice(idx, 1)[0];
      fotosRelogioAtual.unshift(foto);
      renderGerenciadorFotosRelogio();
    }

    function moverFotoRelogio(idx, direcao) {
      const novoIdx = idx + direcao;
      if (novoIdx < 0 || novoIdx >= fotosRelogioAtual.length) return;
      const temp = fotosRelogioAtual[idx];
      fotosRelogioAtual[idx] = fotosRelogioAtual[novoIdx];
      fotosRelogioAtual[novoIdx] = temp;
      renderGerenciadorFotosRelogio();
    }

function excluirFotoGerenciadorRelogio(idx) {
  const removida = fotosRelogioAtual.splice(idx, 1)[0];
  if (removida) {
    if (removida.startsWith('data:')) {
      // Remove da fila pendente se ainda não subiu
      pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(p => p.tempUrl !== removida);
    } else {
      fotosRelogioExcluir.push(removida);
    }
  }
  renderGerenciadorFotosRelogio();
}

    // ================= GERENCIADOR DE FOTOS: CAIXAS =================
    function renderGerenciadorFotosCaixa() {
      const container = document.getElementById('caixa-fotos-container');
      const list = document.getElementById('caixa-fotos-list');
      if (!container || !list) return;

      if (fotosCaixaAtual.length === 0) {
        container.classList.add('hidden');
        list.innerHTML = '';
        return;
      }

      container.classList.remove('hidden');
      list.innerHTML = fotosCaixaAtual.map((url, idx) => `
        <div class="relative group rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-black aspect-square flex items-center justify-center">
          <img src="${miniatura(url, 320)}" loading="lazy" decoding="async" class="w-full h-full object-cover">

          ${idx === 0 
            ? '<span class="absolute top-1 left-1 bg-amber-500 text-slate-950 font-bold text-[9px] px-1.5 py-0.5 rounded shadow z-10 flex items-center gap-0.5">★ Capa</span>' 
            : `<button type="button" data-action="definirCapaCaixa" data-args='[${idx}]' title="Tornar Capa Principal" class="absolute top-1 left-1 bg-black/70 hover:bg-amber-500 text-white hover:text-slate-950 p-1 rounded transition text-[10px] font-bold z-10 shadow">
                 <i data-lucide="star" class="w-3 h-3"></i>
               </button>`
          }

          <div class="absolute bottom-1 inset-x-1 flex items-center justify-between gap-1 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition z-10">
            <div class="flex gap-1">
              ${idx > 0 ? `
                <button type="button" data-action="moverFotoCaixa" data-args='[${idx},-1]' title="Mover para esquerda" class="bg-black/80 hover:bg-slate-800 text-white p-1 rounded shadow">
                  <i data-lucide="chevron-left" class="w-3 h-3"></i>
                </button>
              ` : ''}
              ${idx < fotosCaixaAtual.length - 1 ? `
                <button type="button" data-action="moverFotoCaixa" data-args='[${idx},1]' title="Mover para direita" class="bg-black/80 hover:bg-slate-800 text-white p-1 rounded shadow">
                  <i data-lucide="chevron-right" class="w-3 h-3"></i>
                </button>
              ` : ''}
            </div>
            <button type="button" data-action="excluirFotoGerenciadorCaixa" data-args='[${idx}]' title="Excluir Foto" class="bg-red-600/90 hover:bg-red-500 text-white p-1 rounded shadow ml-auto">
              <i data-lucide="trash-2" class="w-3 h-3"></i>
            </button>
          </div>
        </div>
      `).join('');
      lucide.createIcons();
    }

    function definirCapaCaixa(idx) {
      if (idx <= 0 || idx >= fotosCaixaAtual.length) return;
      const foto = fotosCaixaAtual.splice(idx, 1)[0];
      fotosCaixaAtual.unshift(foto);
      renderGerenciadorFotosCaixa();
    }

    function moverFotoCaixa(idx, direcao) {
      const novoIdx = idx + direcao;
      if (novoIdx < 0 || novoIdx >= fotosCaixaAtual.length) return;
      const temp = fotosCaixaAtual[idx];
      fotosCaixaAtual[idx] = fotosCaixaAtual[novoIdx];
      fotosCaixaAtual[novoIdx] = temp;
      renderGerenciadorFotosCaixa();
    }

function excluirFotoGerenciadorCaixa(idx) {
  const removida = fotosCaixaAtual.splice(idx, 1)[0];
  if (removida) {
    if (removida.startsWith('data:')) {
      pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(p => p.tempUrl !== removida);
    } else {
      fotosCaixaExcluir.push(removida);
    }
  }
  renderGerenciadorFotosCaixa();
}
// Estado padrão caso não exista ainda no JSON
const SOBRE_PADRAO = {
  titulo: "Tempo, Memórias & Legado",
  conteudo: "Esta coleção não é sobre contagem de horas ou peças guardadas em caixas.\n\nÉ o registro dos caminhos percorridos, das vitórias comemoradas, dos presentes recebidos e dos marcos da vida. Cada relógio guarda o eco de um dia especial.\n\nQue quem ler estas palavras encontre nelas não apenas mostradores e engrenagens, mas um pedaço vivo da minha história.",
  atualizado_em: "04/11/2026"
};

function renderizarSobre() {
  // Ajustado: usa bancoDados em vez de dadosApp
  const dadosSobre = bancoDados?.sobre || SOBRE_PADRAO;
  
  const elTitulo = document.getElementById('sobre-titulo-view');
  const elData = document.getElementById('sobre-data-view');
  const elConteudo = document.getElementById('sobre-conteudo-view');
  const elAdminAction = document.getElementById('admin-sobre-actions');

  if (elTitulo) {
    elTitulo.textContent = '';
    const textoTitulo = document.createElement('span');
    textoTitulo.className = 'titulo-texto';
    textoTitulo.textContent = dadosSobre.titulo || SOBRE_PADRAO.titulo;
    const penaTitulo = document.createElement('span');
    penaTitulo.className = 'titulo-pena';
    penaTitulo.setAttribute('aria-hidden', 'true');
    penaTitulo.innerHTML = '<i data-lucide="feather"></i>';
    elTitulo.appendChild(textoTitulo);
    elTitulo.appendChild(penaTitulo);
  }
  if (elData) elData.innerText = `Última atualização: ${dadosSobre.atualizado_em || '--/--/----'}`;
  if (elConteudo) elConteudo.innerText = dadosSobre.conteudo || SOBRE_PADRAO.conteudo;

  // Ajustado: usa modoVisitante (variável real do seu código)
  if (elAdminAction) {
    if (modoVisitante) {
      elAdminAction.classList.add('hidden');
    } else {
      elAdminAction.classList.remove('hidden');
    }
  }

  if (window.lucide) lucide.createIcons();
}

function abrirModalEditarSobre() {
  if (modoVisitante) return;
  const dadosSobre = bancoDados?.sobre || SOBRE_PADRAO;
  document.getElementById('input-sobre-titulo').value = dadosSobre.titulo || '';
  document.getElementById('input-sobre-conteudo').value = dadosSobre.conteudo || '';
  abrirModalSuave('modal-sobre');
  if (window.lucide) lucide.createIcons();
}

function fecharModalEditarSobre() {
  fecharModalSuave('modal-sobre');
}

async function salvarSobre() {
  if (modoVisitante) return;
  const titulo = document.getElementById('input-sobre-titulo').value.trim();
  const conteudo = document.getElementById('input-sobre-conteudo').value.trim();
  const hoje = new Date().toLocaleDateString('pt-BR');

  if (!bancoDados.sobre) bancoDados.sobre = {};
  bancoDados.sobre.titulo = titulo || SOBRE_PADRAO.titulo;
  bancoDados.sobre.conteudo = conteudo;
  bancoDados.sobre.atualizado_em = hoje;

  atualizarStatusPendencias(true);
  await salvarEstadoLocalIndexedDB();

  fecharModalEditarSobre();
  renderizarSobre();
}
  
    // ================= RENDERIZAR ARQUIVO / EX-COLEÇÃO =================
    // ================= RENDERIZAR ARQUIVO / EX-COLEÇÃO =================
    function renderizarExColecao() {
      sincronizarSubAbasArquivo();
      renderizarPresentesDados();
      const grid = document.getElementById('grid-ex-colecao');
      if (!grid) return;

      const lista = bancoDados.ex_colecao || [];

      if (lista.length === 0) {
        grid.innerHTML = `
          <div class="col-span-full py-16 text-center text-slate-500">
            <i data-lucide="archive" class="w-10 h-10 mx-auto mb-2 opacity-40"></i>
            <p>Nenhuma peça no arquivo histórico.</p>
            <button data-action="abrirModalExColecao" class="mt-2 text-sky-400 hover:underline text-xs">Adicionar a primeira peça</button>
          </div>`;
        if (window.lucide) lucide.createIcons();
        return;
      }

      grid.innerHTML = lista.map(item => {
        const fotoCapa = miniatura((item.fotos && item.fotos[0]) || item.foto, 800) || 'https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto';

        return `
          <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between border border-slate-200/50 dark:border-[#132238]">
            <div class="relative h-52 sm:h-56 bg-slate-900 overflow-hidden flex items-center justify-center group">
              <img src="${fotoCapa}" loading="lazy" decoding="async" alt="${item.modelo}" 
                   class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300" 
                   data-action="abrirGaleriaExColecao" data-args='["${item.id}"]' role="button" tabindex="0" 
                   onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
              <span class="absolute top-2.5 right-2.5 bg-black/80 backdrop-blur border border-slate-700/60 px-2 py-0.5 rounded text-[10px] font-mono text-slate-300">
                Saída: ${item.anoSaida || 'N/A'}
              </span>
              ${item.motivo ? `<span class="absolute bottom-2.5 left-2.5 bg-rose-500/80 text-white text-[10px] px-2 py-0.5 rounded font-medium">${item.motivo}</span>` : ''}
            </div>
            <div class="p-3.5 sm:p-4 flex-1 flex flex-col justify-between">
              <div>
                <div class="flex justify-between items-baseline">
                  <p class="text-[11px] uppercase tracking-widest text-slate-500 dark:text-slate-400 font-bold">${item.marca}</p>
                  <span class="text-[10px] text-slate-400 font-mono">${item.movimento || ''}</span>
                </div>
                <h3 class="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">${item.modelo}</h3>
                ${item.notas ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed bg-slate-100/50 dark:bg-slate-900/50 p-2.5 rounded-lg border border-slate-200/40 dark:border-slate-800/80 italic">"${item.notas}"</p>` : ''}
              </div>

              <div class="mt-3 pt-2 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-end">
                ${!modoVisitante ? `
                  <button data-action="editarExColecao" data-args='["${item.id}"]' title="Editar Peça do Arquivo" class="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex items-center gap-1 text-[11px]">
                    <i data-lucide="edit-3" class="w-3.5 h-3.5"></i>
                    <span>Editar</span>
                  </button>
                ` : ''}
              </div>
            </div>
          </div>
        `;
      }).join('');

      if (window.lucide) lucide.createIcons();
    }

    // ================= VISUALIZADOR DE FOTOS (MESMO MODAL DE RELÓGIOS E CAIXAS) =================
    function abrirGaleriaExColecao(id) {
      const item = (bancoDados.ex_colecao || []).find(x => String(x.id) === String(id));
      if (!item) return;

      // Suporta tanto array de fotos quanto foto única
      const fotos = Array.isArray(item.fotos) && item.fotos.length > 0
        ? item.fotos
        : (item.foto ? [item.foto] : []);

      if (fotos.length === 0) {
        return alert("Nenhuma foto cadastrada para esta peça.");
      }

      const lista = fotos.map(url => ({
        tipo: 'foto',
        url: url,
        marca: item.marca || 'Arquivo Histórico',
        modelo: item.modelo || '',
        relogioId: null
      }));

      iniciarVisualizadorMidas(lista, 0);
    }

    // ================= CRUD: ARQUIVO / EX-COLEÇÃO =================
    let fotoExColecaoAtual = '';

    document.getElementById('ex-foto-file')?.addEventListener('change', async function(e) {
      const file = e.target.files[0];
      if (!file) return;
      const dataUrl = await comprimirImagem(file);
      fotoExColecaoAtual = dataUrl;
      const prevBox = document.getElementById('ex-foto-preview-box');
      const prevImg = document.getElementById('ex-foto-preview');
      if (prevBox && prevImg) {
        prevImg.src = dataUrl;
        prevBox.classList.remove('hidden');
        prevBox.classList.add('flex');
      }
    });

    function abrirModalExColecao() {
      if (modoVisitante) return;
      document.getElementById('form-ex-colecao').reset();
      document.getElementById('edit-ex-id').value = '';
      document.getElementById('modal-ex-colecao-title').innerText = "Adicionar Peça Histórica";
      const btnDel = document.getElementById('btn-excluir-modal-ex');
      if (btnDel) {
        btnDel.classList.add('hidden');
        btnDel.classList.remove('flex');
      }
      fotoExColecaoAtual = '';
      const prevBox = document.getElementById('ex-foto-preview-box');
      if (prevBox) prevBox.classList.add('hidden');
      abrirModalSuave('modal-ex-colecao');
    }

    function fecharModalExColecao() {
      fecharModalSuave('modal-ex-colecao');
    }

    function editarExColecao(id) {
      if (modoVisitante) return;
      const item = (bancoDados.ex_colecao || []).find(x => String(x.id) === String(id));
      if (!item) return;

      document.getElementById('modal-ex-colecao-title').innerText = `Editar: ${item.marca} ${item.modelo}`;
      document.getElementById('edit-ex-id').value = item.id;
      document.getElementById('ex-marca').value = item.marca || '';
      document.getElementById('ex-modelo').value = item.modelo || '';
      document.getElementById('ex-movimento').value = item.movimento || '';
      document.getElementById('ex-ano-saida').value = item.anoSaida || '';
      document.getElementById('ex-motivo').value = item.motivo || '';
      document.getElementById('ex-notas').value = item.notas || '';

      const btnDel = document.getElementById('btn-excluir-modal-ex');
      if (btnDel) {
        btnDel.classList.remove('hidden');
        btnDel.classList.add('flex');
      }

      fotoExColecaoAtual = item.foto || '';
      const prevBox = document.getElementById('ex-foto-preview-box');
      const prevImg = document.getElementById('ex-foto-preview');
      if (item.foto && prevBox && prevImg) {
        prevImg.src = item.foto;
        prevBox.classList.remove('hidden');
        prevBox.classList.add('flex');
      } else if (prevBox) {
        prevBox.classList.add('hidden');
      }

      abrirModalSuave('modal-ex-colecao');
      if (window.lucide) lucide.createIcons();
    }

    function excluirExColecaoModalAtual() {
      if (modoVisitante) return;
      const id = document.getElementById('edit-ex-id').value;
      if (!id) return;
      fecharModalExColecao();
      removerExColecao(id);
    }

    async function salvarExColecaoLocal(e) {
      e.preventDefault();
      if (modoVisitante) return;
      const editId = document.getElementById('edit-ex-id').value;
      const targetId = editId || `ex-${Date.now()}`;

      let fotoFinal = fotoExColecaoAtual;

      // Se editou e trocou a foto antiga remota, agenda exclusão da anterior no GitHub
      if (editId) {
        const itemAntigo = (bancoDados.ex_colecao || []).find(x => String(x.id) === String(editId));
        if (itemAntigo && itemAntigo.foto && itemAntigo.foto !== fotoFinal && !itemAntigo.foto.startsWith('data:')) {
          pendingChanges.fotosParaExcluir.push(itemAntigo.foto);
        }
      }

      // Se for imagem local base64 nova, enfileira para upload
      if (fotoFinal && fotoFinal.startsWith('data:')) {
        const jaEnfileirado = pendingChanges.fotosParaEnviar.some(p => p.tempUrl === fotoFinal);
        if (!jaEnfileirado) {
          pendingChanges.fotosParaEnviar.push({
            blob: dataUrlToBlob(fotoFinal),
            nomeOriginal: `ex_${Date.now()}.jpg`,
            itemId: targetId,
            isExColecao: true,
            tempUrl: fotoFinal
          });
        }
      }

      const itemHistorico = {
        id: targetId,
        marca: document.getElementById('ex-marca').value.trim(),
        modelo: document.getElementById('ex-modelo').value.trim(),
        movimento: document.getElementById('ex-movimento').value.trim(),
        anoSaida: document.getElementById('ex-ano-saida').value.trim(),
        motivo: document.getElementById('ex-motivo').value.trim(),
        foto: fotoFinal,
        notas: document.getElementById('ex-notas').value.trim()
      };

      if (!bancoDados.ex_colecao) bancoDados.ex_colecao = [];

      if (editId) {
        const idx = bancoDados.ex_colecao.findIndex(x => String(x.id) === String(editId));
        if (idx !== -1) bancoDados.ex_colecao[idx] = itemHistorico;
      } else {
        bancoDados.ex_colecao.push(itemHistorico);
      }

      fecharModalExColecao();
      atualizarStatusPendencias(true);
      renderizarTudo();
      salvarEstadoLocalIndexedDB();
    }

    function removerExColecao(id) {
      if (modoVisitante) return;
      if (!bancoDados.ex_colecao) return;
      const idx = bancoDados.ex_colecao.findIndex(x => String(x.id) === String(id));
      if (idx === -1) return;

      const item = bancoDados.ex_colecao[idx];
      if (!confirm(`Remover "${item.modelo}" do arquivo histórico?`)) return;

      pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(f => f.itemId !== id);

      if (item.foto && !item.foto.startsWith('data:') && !item.foto.startsWith('blob:')) {
        pendingChanges.fotosParaExcluir.push(item.foto);
      }

      bancoDados.ex_colecao.splice(idx, 1);
      atualizarStatusPendencias(true);
      renderizarTudo();
      salvarEstadoLocalIndexedDB();
    }

window.onload = carregarDados;


// Usada pelos cards da aba Galeria (substitui o onclick que chamava duas funções)
function abrirMidiaDaGaleriaFiltrada(idx) {
  iniciarVisualizadorMidas(obterMidiasGaleriaFiltradas(), idx);
}


// ===== Miniaturas das fotos (cards e grades) =====
// Fotos do GitHub passam por um redimensionador (wsrv.nl) e saem menores, em WebP.
// Fotos novas ainda não enviadas (data:) e placeholders ficam como estão.
function miniatura(url, largura = 800) {
  if (!url || typeof url !== 'string') return url;
  if (!url.startsWith('https://raw.githubusercontent.com/')) return url;
  return 'https://wsrv.nl/?url=' + encodeURIComponent(url) + '&w=' + largura + '&we&output=webp&q=75';
}

// Se a miniatura falhar, tenta a foto original antes de mostrar o placeholder
document.addEventListener('error', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || !img.src.startsWith('https://wsrv.nl/')) return;
  if (img.dataset.semMiniatura) return;
  img.dataset.semMiniatura = '1';
  const original = new URL(img.src).searchParams.get('url');
  if (original) {
    e.stopPropagation();
    img.src = original;
  }
}, true);

// Garante o formato "44mm" (aceita "44", "44mm", "44 mm", "44,5")
function normalizarDiametro(v) {
  const t = String(v || '').trim();
  if (/^\d+([.,]\d+)?\s*(mm)?$/i.test(t)) return t.replace(/\s*mm$/i, '').replace(',', '.') + 'mm';
  return t;
}

// ===== Contagem animada (cards, abas, rosquinhas e gráficos) =====
function formatarMoeda(n) {
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

// id: elemento | valorFinal: número | formatar: monta o texto (ou null) | inteiro: true para contagens
// duracao: em ms | acumular: true = parte do último valor mostrado, em vez de zero
function animarContagem(id, valorFinal, formatar, inteiro = false, duracao = 1500, acumular = false) {
  const el = document.getElementById(id);
  if (!el) return;
  const fmt = formatar || String;
  animarContagem._ativos = animarContagem._ativos || new Map();
  animarContagem._ultimo = animarContagem._ultimo || {};
  el.classList.add('tabular-nums');
  const alvo = isFinite(valorFinal) ? valorFinal : 0;
  const origem = acumular ? (animarContagem._ultimo[id] || 0) : 0;
  animarContagem._ultimo[id] = alvo;
  const reduzirMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduzirMovimento || alvo === origem) {
    animarContagem._ativos.delete(id);
    el.innerText = fmt(alvo);
    return;
  }
  // Um único requestAnimationFrame cuida de todos os contadores da tela:
  // menos trabalho por quadro = animação lisa no celular.
  animarContagem._ativos.set(id, { el, fmt, inteiro, origem, alvo, duracao, inicio: performance.now(), ultimoTexto: null });
  if (!animarContagem._rodando) {
    animarContagem._rodando = true;
    const passoGeral = (agora) => {
      animarContagem._ativos.forEach((a, chave) => {
        const t = Math.min(1, (agora - a.inicio) / a.duracao);
        const suave = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // acelera e desacelera
        const atual = a.origem + (a.alvo - a.origem) * suave;
        // Durante a contagem, moeda anda em reais inteiros; os centavos entram no fim.
        const texto = a.fmt(t < 1 ? Math.round(atual) : a.alvo);
        if (texto !== a.ultimoTexto) { a.ultimoTexto = texto; a.el.innerText = texto; }
        if (t >= 1) animarContagem._ativos.delete(chave);
      });
      if (animarContagem._ativos.size) requestAnimationFrame(passoGeral);
      else animarContagem._rodando = false;
    };
    requestAnimationFrame(passoGeral);
  }
}

// Progresso (0 a 1) da contagem dentro dos gráficos. Sem forçar redesenho:
// quem chama é a própria animação do Chart.js, no mesmo ritmo das barras.
function progressoContagemGrafico(chart, duracao = 1400) {
  if (chart._t0 === undefined) chart._t0 = performance.now();
  const reduzirMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t = reduzirMovimento ? 1 : Math.min(1, (performance.now() - chart._t0) / duracao);
  return 1 - Math.pow(1 - t, 4);
}

// Recomeça do zero os contadores das abas e dos filtros (chamada quando a tela de abertura some)
function animarContadoresAbas() {
  animarContagem._ultimo = {};
  animarContagem('badge-count-relogios', bancoDados.relogios.length, null, true, 900);
  animarContagem('badge-count-caixas', bancoDados.caixas.length, null, true, 900);
  animarContagem('badge-count-ex-colecao', (bancoDados.ex_colecao || []).length, null, true, 900);
  renderizarPillsFiltros();
}


// ===== Selos das peças =====
// "Presente" vem do tipo de aquisição. Os demais ficam em r.selos, marcados no cadastro.
function definicaoSelos() {
  return [
    { id: 'presente', label: 'Presente', titulo: 'Presente', icone: 'gift', cor: 'bg-rose-500/90 text-white' },
    { id: 'limitada', label: 'Limitada', titulo: 'Edição Limitada', icone: 'gem', cor: 'bg-amber-400/95 text-slate-950' },
    { id: 'replica', label: 'Réplica', titulo: 'Réplica', icone: 'copy', cor: 'bg-violet-500/90 text-white' },
    { id: 'inspirado', label: 'Inspirado', titulo: 'Inspirado', icone: 'lightbulb', cor: 'bg-teal-400/95 text-slate-950' },
    { id: 'homage', label: 'Homage', titulo: 'Homage', icone: 'award', cor: 'bg-sky-400/95 text-slate-950' }
  ];
}

function selosDaPeca(r) {
  const ativos = [];
  if (r.tipo_aquisicao === 'presente') ativos.push('presente');
  (Array.isArray(r.selos) ? r.selos : []).forEach(s => { if (!ativos.includes(s)) ativos.push(s); });
  return definicaoSelos().filter(d => ativos.includes(d.id));
}

// modo: 'completo' (1 coluna), 'icone' (2 colunas), 'mini' (3 colunas), 'lista'
function renderSelos(r, modo) {
  const selos = selosDaPeca(r);
  if (!selos.length) return '';
  if (modo === 'completo') {
    return '<div class="absolute top-2.5 left-2.5 flex flex-wrap gap-1 max-w-[62%] z-10">' + selos.map(s =>
      `<span class="${s.cor} text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 shadow" title="${s.titulo}"><i data-lucide="${s.icone}" class="w-3 h-3"></i> ${s.id === 'limitada' && r.numeracao ? s.label + ' · ' + r.numeracao : s.label}</span>`).join('') + '</div>';
  }
  if (modo === 'icone') {
    return '<div class="absolute top-1.5 left-1.5 flex flex-wrap gap-1 max-w-[55%] z-10">' + selos.map(s =>
      `<span class="${s.cor} p-1 rounded-full flex items-center justify-center shadow" title="${s.titulo}"><i data-lucide="${s.icone}" class="w-3 h-3"></i></span>`).join('') + '</div>';
  }
  if (modo === 'mini') {
    return '<div class="absolute top-1 left-1 flex flex-wrap gap-0.5 max-w-[50%] z-10">' + selos.map(s =>
      `<span class="${s.cor} p-0.5 rounded-full flex items-center justify-center shadow" title="${s.titulo}"><i data-lucide="${s.icone}" class="w-2.5 h-2.5"></i></span>`).join('') + '</div>';
  }
  return selos.map(s =>
    `<span class="${s.cor} text-[8px] font-bold px-1 py-0.5 rounded flex items-center gap-0.5 shadow flex-shrink-0" title="${s.titulo}"><i data-lucide="${s.icone}" class="w-2.5 h-2.5"></i></span>`).join('');
}


// ===== Tela de abertura: mensagens de status reais =====
const SPLASH_TEMPO_MINIMO_MENSAGEM = 250; // ms que cada mensagem fica na tela

// Mostra uma nova mensagem (espera a anterior ficar o tempo mínimo) e move a barra de progresso
async function splashStatus(texto, progresso) {
  const el = document.getElementById('splash-status');
  if (!el) return;
  splashStatus._ultima = splashStatus._ultima || 0;
  const espera = SPLASH_TEMPO_MINIMO_MENSAGEM - (Date.now() - splashStatus._ultima);
  if (splashStatus._ultima && espera > 0) await new Promise(r => setTimeout(r, espera));
  el.style.opacity = '0';
  await new Promise(r => setTimeout(r, 150));
  splashAtualizar(texto, progresso);
  el.style.opacity = '1';
  splashStatus._ultima = Date.now();
}

// Atualiza texto e barra na hora (usado nos avanços rápidos, como "fotos 3/6")
function splashAtualizar(texto, progresso) {
  const el = document.getElementById('splash-status');
  if (el && texto) el.innerText = texto;
  const barra = document.getElementById('splash-progress');
  if (barra && progresso !== undefined) {
    barra.style.width = progresso + '%';
    const caixa = document.getElementById('splash-progress-box');
    if (caixa) caixa.setAttribute('aria-valuenow', String(Math.round(progresso)));
  }
}

// Baixa as imagens e avisa o andamento; desiste depois de limiteMs para nunca travar a abertura
function precarregarImagens(urls, aoProgredir, limiteMs = 4000) {
  return new Promise((resolve) => {
    if (!urls.length) return resolve(0);
    let feitas = 0, encerrado = false;
    const encerrar = () => { if (!encerrado) { encerrado = true; clearTimeout(timer); resolve(feitas); } };
    const timer = setTimeout(encerrar, limiteMs);
    urls.forEach((u) => {
      const img = new Image();
      const fim = () => {
        if (encerrado) return;
        feitas++;
        if (aoProgredir) aoProgredir(feitas, urls.length);
        if (feitas >= urls.length) encerrar();
      };
      img.onload = fim;
      img.onerror = fim;
      img.src = u;
    });
  });
}

// Últimas etapas da abertura: fotos dos primeiros cards e mensagem final
async function finalizarSplash() {
  try {
    if (!bancoDados.relogios.length) {
      await splashStatus('Nenhum dado carregado', 100);
      return;
    }
    const urls = [...bancoDados.relogios]
      .sort((a, b) => new Date(b.data_compra || 0) - new Date(a.data_compra || 0))
      .slice(0, 3)
      .map(r => r.fotos && r.fotos[0])
      .filter(Boolean)
      .map(u => miniatura(u, 640));
    await splashStatus(`Carregando fotos (0/${urls.length}) ...`, 55);
    await precarregarImagens(urls, (n, total) => {
      splashAtualizar(`Carregando fotos (${n}/${total}) ...`, 55 + (n / total) * 40);
    }, 1800);
    await splashStatus('Tudo pronto!', 100);
  } catch (e) {
    console.warn('Etapas finais da abertura:', e);
  }
}


// ===== Classificação por ícones (prestígio, afeto e valor) =====
// Os <select> continuam existindo (escondidos) e guardam o valor; os ícones só os controlam.
function renderizarRating(idSelect) {
  const select = document.getElementById(idSelect);
  const grupo = document.querySelector('.rating-grupo[data-rating-de="' + idSelect + '"]');
  if (!select || !grupo) return;
  const valor = Math.max(1, Math.min(5, parseInt(select.value) || 5));
  if (!grupo.dataset.pronto) {
    const glifo = grupo.dataset.glifo || '★';
    const tipo = grupo.dataset.tipo || 'estrela';
    grupo.innerHTML = [1, 2, 3, 4, 5].map(n =>
      `<button type="button" role="radio" class="rating-btn ${tipo}" data-action="definirRating" data-args='["${idSelect}",${n}]' aria-label="${n} de 5">${glifo}</button>`
    ).join('') + '<span class="rating-valor"></span>';
    grupo.dataset.pronto = '1';
  }
  grupo.querySelectorAll('.rating-btn').forEach((b, i) => {
    b.classList.toggle('ativo', i < valor);
    b.setAttribute('aria-checked', i + 1 === valor ? 'true' : 'false');
  });
  const rotulo = grupo.querySelector('.rating-valor');
  if (rotulo) rotulo.innerText = valor + '/5';
}

function definirRating(idSelect, valor) {
  const select = document.getElementById(idSelect);
  if (!select) return;
  select.value = String(valor);
  renderizarRating(idSelect);
}

function sincronizarRatings() {
  ['rating-prestigio', 'rating-afeto', 'rating-valor'].forEach(renderizarRating);
}


// ===== Anel de cor por selo nos cards =====
function coresDosSelos() {
  return { presente: '#fb7185', limitada: '#fbbf24', replica: '#8b5cf6', inspirado: '#2dd4bf', homage: '#38bdf8' };
}

// Depois de desenhar a lista, pinta o anel de cada card conforme os selos da peça
function aplicarAneisSelos() {
  const grid = document.getElementById('grid-relogios');
  if (!grid) return;
  const cores = coresDosSelos();
  Array.from(grid.children).forEach((card) => {
    const alvo = card.querySelector('[data-action="abrirDetalhes"]');
    if (!alvo) return;
    let id;
    try { id = JSON.parse(alvo.getAttribute('data-args'))[0]; } catch (_) { return; }
    const r = bancoDados.relogios.find(x => x.id === id);
    if (!r) return;
    const selos = selosDaPeca(r);
    card.classList.remove('card-selo', 'card-limitada');
    card.style.removeProperty('--anel');
    if (!selos.length) return;
    const lista = selos.map(s => cores[s.id]);
    card.style.setProperty('--anel', lista.length === 1 ? lista[0] : 'linear-gradient(135deg, ' + lista.join(', ') + ')');
    card.classList.add('card-selo');
    if (selos.some(s => s.id === 'limitada')) card.classList.add('card-limitada');
  });
}

// Etiqueta dourada com a numeração (só para Edição Limitada)
function etiquetaNumeracao(r) {
  if (!r.numeracao || !(r.selos || []).includes('limitada')) return '';
  const texto = String(r.numeracao).replace(/[<>&"]/g, '');
  return `<span class="etiqueta-num" title="Edição Limitada">Nº ${texto}</span>`;
}

// Mostra o campo de numeração no cadastro quando "Edição Limitada" está marcada
function atualizarCampoNumeracao() {
  const marcada = document.getElementById('selo-limitada');
  const caixa = document.getElementById('numeracao-box');
  if (caixa) caixa.classList.toggle('hidden', !(marcada && marcada.checked));
}

// ===== Cores dos filtros =====
function corPill(id) {
  const cores = {
    todos: '129,140,248', presente: '251,113,133', limitada: '251,191,36', replica: '167,139,250',
    inspirado: '45,212,191', homage: '56,189,248', automatico: '52,211,153', quartzo: '251,146,60',
    cronografo: '232,121,249', diver: '96,165,250'
  };
  return cores[id] || '148,163,184';
}

// ===== Dashboard =====
function paletaTipos() {
  return ['#c5a059', '#38bdf8', '#34d399', '#a78bfa', '#fb923c', '#f472b6', '#2dd4bf', '#facc15', '#94a3b8', '#60a5fa'];
}

// Legenda do gráfico de Estilos em etiquetas com número
function renderizarLegendaTipos(contagem) {
  const el = document.getElementById('legenda-tipos');
  if (!el) return;
  const cores = paletaTipos();
  const nomes = Object.keys(contagem);
  el.innerHTML = nomes.map((nome, i) =>
    `<span class="chip-legenda"><i style="background:${cores[i % cores.length]}"></i>${nome} <b id="leg-tipo-${i}">0</b></span>`
  ).join('');
  nomes.forEach((nome, i) => animarContagem('leg-tipo-' + i, contagem[nome], null, true, 1000));
}

// Mecanismos: uma barra única dividida em segmentos, com legenda e porcentagem
function renderizarMecanismos(contagem, total) {
  const barra = document.getElementById('barra-mecanismos');
  const legenda = document.getElementById('legenda-mecanismos');
  if (!barra || !legenda) return;
  const cores = { 'Automático': '#34d399', 'Quartzo': '#38bdf8', 'Manual': '#c5a059', 'Outros': '#94a3b8' };
  const nomes = Object.keys(contagem);
  const soma = nomes.reduce((acc, n) => acc + contagem[n], 0) || 1;
  animarContagem('mov-total', total, null, true, 1000);
  barra.innerHTML = nomes.map((n, i) =>
    `<div class="seg-mec" data-pct="${(contagem[n] / soma) * 100}" style="background:${cores[n] || '#94a3b8'}" title="${n}: ${contagem[n]}"></div>`
  ).join('');
  legenda.innerHTML = nomes.map((n, i) => `
    <div class="flex items-center gap-2 text-xs">
      <i class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background:${cores[n] || '#94a3b8'}"></i>
      <span class="flex-1 text-slate-700 dark:text-slate-300">${n}</span>
      <b id="mec-n-${i}" class="tabular-nums text-slate-900 dark:text-white">0</b>
      <span id="mec-p-${i}" class="w-10 text-right text-slate-500 tabular-nums">0%</span>
    </div>`).join('');
  nomes.forEach((n, i) => {
    animarContagem('mec-n-' + i, contagem[n], null, true, 1000);
    animarContagem('mec-p-' + i, Math.round((contagem[n] / soma) * 100), (v) => v + '%', true, 1000);
  });
  requestAnimationFrame(() => requestAnimationFrame(() => {
    barra.querySelectorAll('.seg-mec').forEach(seg => { seg.style.width = seg.dataset.pct + '%'; });
  }));
}

// ===== Fotos: a imagem entra com fade quando termina de carregar =====
document.addEventListener('load', (e) => {
  const img = e.target;
  if (!img || img.tagName !== 'IMG' || img.getAttribute('loading') !== 'lazy') return;
  img.classList.remove('carregada');
  void img.offsetWidth; // reinicia a animação a cada foto nova
  img.classList.add('carregada');
}, true);


// ===== Carrossel: tempos e estado =====
const CARROSSEL = { slideshowMs: 5000, cardsMs: 5000, pausaAposToqueMs: 6000, deslocamentoSegundoCardMs: 2500 };
const slideshowGaleria = { ativo: false, timer: null };

// ===== Galeria em tela cheia: apresentação automática =====
function reiniciarFadeGaleria(img) {
  img.classList.remove('galeria-fade');
  void img.offsetWidth;
  img.classList.add('galeria-fade');
}

function atualizarBotaoSlideshow() {
  const btn = document.getElementById('galeria-btn-slideshow');
  const play = document.getElementById('galeria-ico-play');
  const pause = document.getElementById('galeria-ico-pause');
  if (play) play.classList.toggle('hidden', slideshowGaleria.ativo);
  if (pause) pause.classList.toggle('hidden', !slideshowGaleria.ativo);
  if (btn) {
    btn.setAttribute('aria-pressed', slideshowGaleria.ativo ? 'true' : 'false');
    btn.setAttribute('aria-label', slideshowGaleria.ativo ? 'Pausar apresentação' : 'Iniciar apresentação');
    btn.classList.toggle('text-sky-400', slideshowGaleria.ativo);
  }
}

function agendarProximoSlide() {
  clearTimeout(slideshowGaleria.timer);
  const barra = document.getElementById('galeria-progresso');
  const vid = document.getElementById('galeria-video-player');
  const item = midiasGaleriaModal[indiceGaleriaModal];
  if (barra) { barra.style.transition = 'none'; barra.style.width = '0%'; }
  if (!slideshowGaleria.ativo || !item) return;
  if (item.tipo === 'video') {
    // vídeo: espera terminar uma vez e só então passa para o próximo
    if (vid) { vid.loop = false; vid.onended = () => { if (slideshowGaleria.ativo) navegarFotoGaleria(1); }; }
    return;
  }
  if (vid) vid.onended = null;
  if (barra) {
    void barra.offsetWidth;
    barra.style.transition = 'width ' + CARROSSEL.slideshowMs + 'ms linear';
    barra.style.width = '100%';
  }
  slideshowGaleria.timer = setTimeout(() => {
    if (!slideshowGaleria.ativo) return;
    if (zoomNivel > 1 || document.hidden) { agendarProximoSlide(); return; } // não troca enquanto há zoom
    navegarFotoGaleria(1);
  }, CARROSSEL.slideshowMs);
}

function iniciarSlideshowGaleria() {
  if (midiasGaleriaModal.length <= 1) return;
  slideshowGaleria.ativo = true;
  atualizarBotaoSlideshow();
  agendarProximoSlide();
}

function pararSlideshowGaleria() {
  slideshowGaleria.ativo = false;
  clearTimeout(slideshowGaleria.timer);
  const barra = document.getElementById('galeria-progresso');
  if (barra) { barra.style.transition = 'none'; barra.style.width = '0%'; }
  const vid = document.getElementById('galeria-video-player');
  if (vid) { vid.loop = true; vid.onended = null; }
  atualizarBotaoSlideshow();
}

function alternarSlideshowGaleria() {
  if (slideshowGaleria.ativo) pararSlideshowGaleria(); else iniciarSlideshowGaleria();
}

// Chamada a cada troca de mídia: mostra/esconde o botão e reinicia os 5 segundos
function sincronizarSlideshowGaleria() {
  const btn = document.getElementById('galeria-btn-slideshow');
  const varias = midiasGaleriaModal.length > 1;
  if (btn) btn.classList.toggle('hidden', !varias);
  if (!varias && slideshowGaleria.ativo) pararSlideshowGaleria();
  else if (slideshowGaleria.ativo) agendarProximoSlide();
}

// ===== Cards: rotação automática das fotos só nos cards em foco =====
const rotacaoCards = { timers: new Map(), hover: null, avaliando: null };

function cardDoElemento(el) {
  const grid = el && el.closest ? el.closest('#grid-relogios, #grid-caixas') : null;
  if (!grid) return null;
  let card = el;
  while (card && card.parentElement !== grid) card = card.parentElement;
  return card || null;
}

function algumModalAberto() {
  return MODAIS_FECHAVEIS.some(([id]) => modalEstaAberto(document.getElementById(id)));
}

function rotacaoPermitida() {
  const reduz = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const economia = navigator.connection && navigator.connection.saveData;
  return !reduz && !economia && !document.hidden;
}

// Troca a foto do card carregando antes a próxima (sem piscar)
function avancarFotoAutomatica(card) {
  const img = card.querySelector('img[id^="card-img-"], img[id^="caixa-card-img-"]');
  if (!img) return;
  const ehCaixa = img.id.indexOf('caixa-') === 0;
  const id = img.id.replace(ehCaixa ? 'caixa-card-img-' : 'card-img-', '');
  const item = (ehCaixa ? bancoDados.caixas : bancoDados.relogios).find(x => x.id === id);
  if (!item || !item.fotos || item.fotos.length <= 1) return;
  const proximo = ((parseInt(img.dataset.idx || '0', 10) || 0) + 1) % item.fotos.length;
  const url = miniatura(item.fotos[proximo], 800);
  const pre = new Image();
  pre.onload = () => {
    if (!document.contains(img)) return;
    img.src = url;
    img.dataset.idx = proximo;
    const contador = document.getElementById((ehCaixa ? 'caixa-card-photo-idx-' : 'card-photo-idx-') + id);
    if (contador) contador.innerText = (proximo + 1) + '/' + item.fotos.length;
  };
  pre.src = url;
}

function agendarRotacaoCard(card, atraso) {
  clearTimeout(rotacaoCards.timers.get(card));
  const t = setTimeout(() => {
    if (!rotacaoCards.timers.has(card) || !document.contains(card)) return;
    const parado = !rotacaoPermitida() || algumModalAberto() || rotacaoCards.hover === card;
    if (!parado) avancarFotoAutomatica(card);
    agendarRotacaoCard(card, parado ? 1500 : CARROSSEL.cardsMs);
  }, atraso);
  rotacaoCards.timers.set(card, t);
}

function pararRotacaoCards() {
  rotacaoCards.timers.forEach(t => clearTimeout(t));
  rotacaoCards.timers.clear();
}

// Escolhe os cards em foco (os mais perto do centro da tela) e liga/desliga os timers
function reavaliarRotacaoCards() {
  const maximo = { 'grid-1': 1, 'grid-2': 2 }[modoVisualizacao] || 0;
  if (!maximo || !rotacaoPermitida()) { pararRotacaoCards(); return; }
  const candidatos = [];
  ['grid-relogios', 'grid-caixas'].forEach((gid) => {
    const grid = document.getElementById(gid);
    if (!grid || grid.offsetParent === null) return;
    Array.from(grid.children).forEach((card) => {
      if (!card.querySelector('[data-action="mudarFotoCard"], [data-action="mudarFotoCardCaixa"]')) return; // só quem tem mais de 1 foto
      const r = card.getBoundingClientRect();
      const visivel = Math.min(r.bottom, window.innerHeight) - Math.max(r.top, 0);
      if (r.height <= 0 || visivel / r.height < 0.5) return;
      candidatos.push({ card, dist: Math.abs((r.top + r.bottom) / 2 - window.innerHeight / 2), x: r.left });
    });
  });
  const foco = candidatos.sort((a, b) => a.dist - b.dist).slice(0, maximo).sort((a, b) => a.x - b.x).map(c => c.card);
  Array.from(rotacaoCards.timers.keys()).forEach((card) => {
    if (!foco.includes(card)) { clearTimeout(rotacaoCards.timers.get(card)); rotacaoCards.timers.delete(card); }
  });
  foco.forEach((card, i) => {
    if (!rotacaoCards.timers.has(card)) agendarRotacaoCard(card, CARROSSEL.cardsMs + i * CARROSSEL.deslocamentoSegundoCardMs);
  });
}

function agendarReavaliacaoCards() {
  clearTimeout(rotacaoCards.avaliando);
  rotacaoCards.avaliando = setTimeout(reavaliarRotacaoCards, 150);
}

// Tocou ou clicou no card: a próxima troca automática só vem depois da pausa
document.addEventListener('pointerdown', (e) => {
  const card = cardDoElemento(e.target);
  if (card && rotacaoCards.timers.has(card)) agendarRotacaoCard(card, CARROSSEL.pausaAposToqueMs);
}, { passive: true, capture: true });

// Mouse em cima do card: pausa (só em aparelhos com mouse)
if (window.matchMedia && window.matchMedia('(hover: hover)').matches) {
  document.addEventListener('mouseover', (e) => { rotacaoCards.hover = cardDoElemento(e.target); }, { passive: true });
  document.addEventListener('mouseout', (e) => {
    if (!e.relatedTarget || cardDoElemento(e.relatedTarget) !== rotacaoCards.hover) rotacaoCards.hover = null;
  }, { passive: true });
}

document.addEventListener('scroll', agendarReavaliacaoCards, { passive: true, capture: true });
window.addEventListener('resize', agendarReavaliacaoCards);
document.addEventListener('visibilitychange', agendarReavaliacaoCards);
setInterval(() => { if (!document.hidden) reavaliarRotacaoCards(); }, 2000); // garante a escolha após trocas de aba ou de modal


// ===== Título da carta: escrita com pena e floreio =====
// Baixa a fonte caligráfica em segundo plano para a primeira escrita não piscar
if (document.fonts && document.fonts.load) document.fonts.load("1em 'Pinyon Script'").catch(() => {});

// Título da carta sempre em uma linha: a fonte cresce em telas largas
// e encolhe no celular até caber inteiro, com espaço para a pena.
function ajustarTituloSobreUmaLinha(titulo) {
  const texto = titulo.querySelector('.titulo-texto');
  const pai = titulo.parentElement;
  if (!texto || !pai) return;
  const disponivel = pai.clientWidth - 40; // reserva o espaço da pena
  let tamanho = Math.min(48, Math.max(20, pai.clientWidth * 0.115));
  titulo.style.fontSize = tamanho + 'px';
  while (texto.scrollWidth > disponivel && tamanho > 15) {
    tamanho -= 1;
    titulo.style.fontSize = tamanho + 'px';
  }
}
let tituloSobreResizeTimer = null;
window.addEventListener('resize', () => {
  clearTimeout(tituloSobreResizeTimer);
  tituloSobreResizeTimer = setTimeout(() => {
    const titulo = document.getElementById('sobre-titulo-view');
    if (titulo && titulo.offsetParent !== null) ajustarTituloSobreUmaLinha(titulo);
  }, 150);
});

function animarTituloSobre() {
  const titulo = document.getElementById('sobre-titulo-view');
  const floreio = document.querySelector('#view-sobre .floreio-titulo');
  if (!titulo) return;
  const itens = [titulo, floreio].filter(Boolean);
  itens.forEach(el => el.classList.remove('escrevendo', 'preparando'));
  const reduzirMovimento = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduzirMovimento) return; // sem animação: o título aparece pronto
  itens.forEach(el => el.classList.add('preparando')); // esconde até a fonte estar pronta
  const fonte = (document.fonts && document.fonts.load) ? document.fonts.load("1em 'Pinyon Script'") : Promise.resolve();
  const limite = new Promise(r => setTimeout(r, 1200));
  Promise.race([fonte, limite]).then(() => {
    requestAnimationFrame(() => {
      ajustarTituloSobreUmaLinha(titulo);
      itens.forEach(el => {
        el.classList.remove('preparando');
        void el.offsetWidth;
        el.classList.add('escrevendo');
      });
    });
  });
}


// ===== Arquivo: "Peças que tive" e "Presentes que dei" (presentes ficam fora da coleção) =====
// Os presentes ficam em bancoDados.presentes_dados e não entram em totais, gráficos, filtros nem caixas.
const arquivoEstado = { sub: 'pecas' };
const pdEstado = { foto: '' };

function escaparTexto(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function alternarSubAbaArquivo(qual) {
  arquivoEstado.sub = (qual === 'presentes' && !modoVisitante) ? 'presentes' : 'pecas';
  sincronizarSubAbasArquivo();
  renderizarPresentesDados();
}

function sincronizarSubAbasArquivo() {
  const botaoPecas = document.getElementById('arq-sub-pecas');
  const botaoPresentes = document.getElementById('arq-sub-presentes');
  const grid = document.getElementById('grid-ex-colecao');
  const bloco = document.getElementById('bloco-presentes-dados');
  if (modoVisitante) {
    arquivoEstado.sub = 'pecas';
    if (botaoPresentes) botaoPresentes.classList.add('hidden'); // privacidade: visitante não vê os presentes
    if (bloco) bloco.classList.add('hidden');
  }
  if (botaoPecas) botaoPecas.classList.toggle('ativo', arquivoEstado.sub === 'pecas');
  if (botaoPresentes) botaoPresentes.classList.toggle('ativo', arquivoEstado.sub === 'presentes');
  if (grid) grid.classList.toggle('hidden', arquivoEstado.sub !== 'pecas');
  if (bloco && !modoVisitante) bloco.classList.toggle('hidden', arquivoEstado.sub !== 'presentes');
  animarContagem('arq-n-pecas', (bancoDados.ex_colecao || []).length, null, true, 800, true);
  animarContagem('arq-n-presentes', (bancoDados.presentes_dados || []).length, null, true, 800, true);
  const rotulo = document.getElementById('label-btn-adicionar');
  if (rotulo && abaAtiva === 'ex-colecao') rotulo.innerText = arquivoEstado.sub === 'presentes' ? 'Adicionar presente' : 'Adicionar ao Arquivo';
}

function cardPresenteDado(p) {
  const entregue = p.status === 'entregue';
  const foto = miniatura(p.foto, 800) || 'https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto';
  const dataTxt = p.data ? formatarData(p.data) : '';
  const statusPill = entregue
    ? '<span class="absolute bottom-2.5 left-2.5 bg-emerald-400/95 text-slate-950 text-[10px] px-2 py-0.5 rounded font-bold flex items-center gap-1"><i data-lucide="check-circle-2" class="w-3 h-3"></i> Entregue</span>'
    : '<span class="absolute bottom-2.5 left-2.5 bg-amber-400/95 text-slate-950 text-[10px] px-2 py-0.5 rounded font-bold flex items-center gap-1"><i data-lucide="package" class="w-3 h-3"></i> Para entregar</span>';
  return `
    <div class="card-navy rounded-xl overflow-hidden flex flex-col justify-between border border-slate-200/50 dark:border-[#132238]">
      <div class="relative h-52 sm:h-56 bg-slate-900 overflow-hidden flex items-center justify-center group">
        <img src="${foto}" loading="lazy" decoding="async" alt="${escaparTexto(p.modelo)}"
             class="w-full h-full object-cover cursor-pointer hover:scale-105 transition duration-300"
             data-action="abrirGaleriaPresenteDado" data-args='["${p.id}"]' role="button" tabindex="0"
             onerror="this.src='https://placehold.co/600x600/0a1322/38bdf8?text=Sem+Foto'">
        ${p.ocasiao ? `<span class="absolute top-2.5 left-2.5 bg-rose-500/90 text-white text-[10px] px-2 py-0.5 rounded font-bold flex items-center gap-1"><i data-lucide="gift" class="w-3 h-3"></i> ${escaparTexto(p.ocasiao)}</span>` : ''}
        ${dataTxt ? `<span class="absolute top-2.5 right-2.5 bg-black/80 backdrop-blur border border-slate-700/60 px-2 py-0.5 rounded text-[10px] font-mono text-slate-300">${dataTxt}</span>` : ''}
        ${statusPill}
      </div>
      <div class="p-3.5 sm:p-4 flex-1 flex flex-col justify-between">
        <div>
          <div class="flex justify-between items-baseline">
            <p class="text-[11px] uppercase tracking-widest text-slate-500 dark:text-slate-400 font-bold">${escaparTexto(p.marca)}</p>
            <span class="text-[10px] text-slate-400 font-mono">${escaparTexto(p.movimento || '')}</span>
          </div>
          <h3 class="text-sm font-semibold text-slate-900 dark:text-white mt-0.5">${escaparTexto(p.modelo)}</h3>
          <p class="text-xs text-sky-500 dark:text-sky-300 mt-1.5 flex items-center gap-1.5"><i data-lucide="user-round" class="w-3.5 h-3.5"></i> Para <b>${escaparTexto(p.para_quem)}</b></p>
          ${p.valor ? `<p class="text-xs text-emerald-500 dark:text-emerald-400 mt-1 font-mono">${formatarMoeda(parseFloat(p.valor))}</p>` : ''}
          ${p.notas ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-2 leading-relaxed bg-slate-100/50 dark:bg-slate-900/50 p-2.5 rounded-lg border border-slate-200/40 dark:border-slate-800/80 italic">"${escaparTexto(p.notas)}"</p>` : ''}
        </div>
        <div class="mt-3 pt-2 border-t border-slate-200/80 dark:border-[#132238] flex items-center justify-between gap-2">
          <button data-action="alternarStatusPresenteDado" data-args='["${p.id}"]' class="px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1.5 transition ${entregue ? 'text-slate-400 hover:text-amber-300' : 'text-emerald-400 hover:bg-emerald-500/10'}">
            <i data-lucide="${entregue ? 'undo-2' : 'check-circle-2'}" class="w-3.5 h-3.5"></i>
            <span>${entregue ? 'Voltar para "a entregar"' : 'Marcar como entregue'}</span>
          </button>
          <button data-action="editarPresenteDado" data-args='["${p.id}"]' title="Editar presente" class="p-1.5 rounded-lg text-slate-400 hover:text-sky-400 hover:bg-slate-100 dark:hover:bg-[#0c182b] transition flex items-center gap-1 text-[11px]">
            <i data-lucide="edit-3" class="w-3.5 h-3.5"></i><span>Editar</span>
          </button>
        </div>
      </div>
    </div>`;
}

function renderizarPresentesDados() {
  if (modoVisitante) return;
  const grid = document.getElementById('grid-presentes-dados');
  if (!grid) return;
  const lista = [...(bancoDados.presentes_dados || [])].sort((a, b) => {
    const pa = a.status === 'entregue' ? 1 : 0, pb = b.status === 'entregue' ? 1 : 0;
    return pa - pb || String(b.data || '').localeCompare(String(a.data || '')) || String(b.id).localeCompare(String(a.id));
  });
  const pendentes = lista.filter(p => p.status !== 'entregue').length;
  const investido = lista.reduce((soma, p) => soma + (parseFloat(p.valor) || 0), 0);
  animarContagem('pd-resumo-total', lista.length, null, true, 800, true);
  animarContagem('pd-resumo-pendentes', pendentes, null, true, 800, true);
  animarContagem('pd-resumo-valor', investido, formatarMoeda, false, 900, true);
  if (!lista.length) {
    grid.innerHTML = `
      <div class="col-span-full py-12 text-center text-slate-500">
        <i data-lucide="gift" class="w-10 h-10 mx-auto mb-2 opacity-40"></i>
        <p>Nenhum presente cadastrado.</p>
        <button data-action="abrirModalPresenteDado" class="mt-2 text-sky-400 hover:underline text-xs">Cadastrar o primeiro presente</button>
      </div>`;
  } else {
    grid.innerHTML = lista.map(cardPresenteDado).join('');
  }
  if (window.lucide) lucide.createIcons();
}

function abrirGaleriaPresenteDado(id) {
  const item = (bancoDados.presentes_dados || []).find(x => String(x.id) === String(id));
  if (!item || !item.foto) return;
  iniciarVisualizadorMidas([{ tipo: 'foto', url: item.foto, marca: item.marca || 'Presente', modelo: item.modelo || '', relogioId: null }], 0);
}

document.getElementById('pd-foto-file')?.addEventListener('change', async function (e) {
  const file = e.target.files[0];
  if (!file) return;
  const dataUrl = await comprimirImagem(file);
  pdEstado.foto = dataUrl;
  const caixa = document.getElementById('pd-foto-preview-box');
  const img = document.getElementById('pd-foto-preview');
  if (caixa && img) { img.src = dataUrl; caixa.classList.remove('hidden'); caixa.classList.add('flex'); }
});

function abrirModalPresenteDado() {
  if (modoVisitante) return;
  document.getElementById('form-presente-dado').reset();
  document.getElementById('edit-pd-id').value = '';
  document.getElementById('modal-presente-dado-title').innerText = 'Novo presente';
  const apagar = document.getElementById('btn-excluir-modal-pd');
  if (apagar) { apagar.classList.add('hidden'); apagar.classList.remove('flex'); }
  pdEstado.foto = '';
  const caixa = document.getElementById('pd-foto-preview-box');
  if (caixa) caixa.classList.add('hidden');
  abrirModalSuave('modal-presente-dado');
}

function fecharModalPresenteDado() {
  fecharModalSuave('modal-presente-dado');
}

function editarPresenteDado(id) {
  if (modoVisitante) return;
  const p = (bancoDados.presentes_dados || []).find(x => String(x.id) === String(id));
  if (!p) return;
  document.getElementById('modal-presente-dado-title').innerText = `Editar: ${p.marca} ${p.modelo}`;
  document.getElementById('edit-pd-id').value = p.id;
  document.getElementById('pd-marca').value = p.marca || '';
  document.getElementById('pd-modelo').value = p.modelo || '';
  document.getElementById('pd-movimento').value = p.movimento || '';
  document.getElementById('pd-valor-pago').value = p.valor || '';
  document.getElementById('pd-para').value = p.para_quem || '';
  document.getElementById('pd-ocasiao').value = p.ocasiao || 'Natal';
  document.getElementById('pd-data').value = p.data || '';
  document.getElementById('pd-status').value = p.status === 'entregue' ? 'entregue' : 'a_entregar';
  document.getElementById('pd-notas').value = p.notas || '';
  const apagar = document.getElementById('btn-excluir-modal-pd');
  if (apagar) { apagar.classList.remove('hidden'); apagar.classList.add('flex'); }
  pdEstado.foto = p.foto || '';
  const caixa = document.getElementById('pd-foto-preview-box');
  const img = document.getElementById('pd-foto-preview');
  if (p.foto && caixa && img) { img.src = p.foto; caixa.classList.remove('hidden'); caixa.classList.add('flex'); }
  else if (caixa) caixa.classList.add('hidden');
  abrirModalSuave('modal-presente-dado');
}

function excluirPresenteDadoModalAtual() {
  if (modoVisitante) return;
  const id = document.getElementById('edit-pd-id').value;
  if (!id) return;
  fecharModalPresenteDado();
  removerPresenteDado(id);
}

async function salvarPresenteDadoLocal(e) {
  e.preventDefault();
  if (modoVisitante) return;
  const editId = document.getElementById('edit-pd-id').value;
  const alvoId = editId || `pd-${Date.now()}`;
  const fotoFinal = pdEstado.foto;
  if (editId) {
    const antigo = (bancoDados.presentes_dados || []).find(x => String(x.id) === String(editId));
    if (antigo && antigo.foto && antigo.foto !== fotoFinal && !antigo.foto.startsWith('data:')) pendingChanges.fotosParaExcluir.push(antigo.foto);
  }
  if (fotoFinal && fotoFinal.startsWith('data:') && !pendingChanges.fotosParaEnviar.some(f => f.tempUrl === fotoFinal)) {
    pendingChanges.fotosParaEnviar.push({ blob: dataUrlToBlob(fotoFinal), nomeOriginal: `pd_${Date.now()}.jpg`, itemId: alvoId, isPresenteDado: true, tempUrl: fotoFinal });
  }
  const valorNumero = parseFloat(String(document.getElementById('pd-valor-pago').value).replace(',', '.'));
  const item = {
    id: alvoId,
    marca: document.getElementById('pd-marca').value.trim(),
    modelo: document.getElementById('pd-modelo').value.trim(),
    movimento: document.getElementById('pd-movimento').value.trim(),
    para_quem: document.getElementById('pd-para').value.trim(),
    ocasiao: document.getElementById('pd-ocasiao').value,
    data: document.getElementById('pd-data').value,
    valor: (isFinite(valorNumero) && valorNumero > 0) ? valorNumero : undefined,
    status: document.getElementById('pd-status').value,
    foto: fotoFinal,
    notas: document.getElementById('pd-notas').value.trim()
  };
  if (!bancoDados.presentes_dados) bancoDados.presentes_dados = [];
  if (editId) {
    const idx = bancoDados.presentes_dados.findIndex(x => String(x.id) === String(editId));
    if (idx !== -1) bancoDados.presentes_dados[idx] = item;
  } else {
    bancoDados.presentes_dados.push(item);
  }
  fecharModalPresenteDado();
  atualizarStatusPendencias(true);
  renderizarTudo();
  salvarEstadoLocalIndexedDB();
}

function alternarStatusPresenteDado(id) {
  if (modoVisitante) return;
  const p = (bancoDados.presentes_dados || []).find(x => String(x.id) === String(id));
  if (!p) return;
  p.status = p.status === 'entregue' ? 'a_entregar' : 'entregue';
  atualizarStatusPendencias(true);
  renderizarTudo();
  salvarEstadoLocalIndexedDB();
}

function removerPresenteDado(id) {
  if (modoVisitante) return;
  if (!bancoDados.presentes_dados) return;
  const idx = bancoDados.presentes_dados.findIndex(x => String(x.id) === String(id));
  if (idx === -1) return;
  const p = bancoDados.presentes_dados[idx];
  if (!confirm(`Remover o presente "${p.modelo}" para ${p.para_quem}?`)) return;
  pendingChanges.fotosParaEnviar = pendingChanges.fotosParaEnviar.filter(f => f.itemId !== id);
  if (p.foto && !p.foto.startsWith('data:') && !p.foto.startsWith('blob:')) pendingChanges.fotosParaExcluir.push(p.foto);
  bancoDados.presentes_dados.splice(idx, 1);
  atualizarStatusPendencias(true);
  renderizarTudo();
  salvarEstadoLocalIndexedDB();
}
