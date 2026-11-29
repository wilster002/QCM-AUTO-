// popup.js - Contrôleur de l'extension QCM Solver

document.addEventListener('DOMContentLoaded', async () => {
  // Vues principales
  const setupView = document.getElementById('setupView');
  const activeDashboardView = document.getElementById('activeDashboardView');

  // En-tête statut global
  const globalStatusPill = document.getElementById('globalStatusPill');
  const globalStatusText = document.getElementById('globalStatusText');

  // Éléments du tableau de bord actif
  const dashQuestionsCount = document.getElementById('dashQuestionsCount');
  const dashStatusFooter = document.getElementById('dashStatusFooter');
  const dashKeysPool = document.getElementById('dashKeysPool');
  const dashTabTitle = document.getElementById('dashTabTitle');
  const dashCadence = document.getElementById('dashCadence');
  const dashLatency = document.getElementById('dashLatency');
  const btnStopAutopilotDash = document.getElementById('btnStopAutopilotDash');

  // Éléments du formulaire de configuration
  const apiKeysInput = document.getElementById('apiKeys');
  const keysCountBadge = document.getElementById('keysCountBadge');
  const keySaveStatus = document.getElementById('keySaveStatus');
  const modelSelect = document.getElementById('modelSelect');
  const customModelInput = document.getElementById('customModelInput');
  const delaySelect = document.getElementById('delaySelect');
  const autoNextCheckbox = document.getElementById('autoNext');
  const btnStartAutopilot = document.getElementById('btnStartAutopilot');
  const btnBenchmark = document.getElementById('btnBenchmark');
  const btnSolveSingle = document.getElementById('btnSolveSingle');
  const benchmarkContainer = document.getElementById('benchmarkContainer');
  const benchmarkList = document.getElementById('benchmarkList');
  const benchmarkAvg = document.getElementById('benchmarkAvg');
  const statusBanner = document.getElementById('statusBanner');
  const statusBannerText = document.getElementById('statusBannerText');

  // 1. Initialisation de l'état
  const stored = await chrome.storage.local.get([
    'geminiApiKeys',
    'geminiApiKey',
    'selectedModel',
    'customModel',
    'autoNext',
    'clickDelay',
    'autopilotActive',
    'autopilotCount',
    'autopilotStatus',
    'autopilotDelayMs',
    'lastLatencyMs',
    'lastModelUsed',
    'currentKeyUsed'
  ]);

  let initialKeys = [];
  if (Array.isArray(stored.geminiApiKeys) && stored.geminiApiKeys.length > 0) {
    initialKeys = stored.geminiApiKeys;
  } else if (stored.geminiApiKey) {
    initialKeys = [stored.geminiApiKey];
  }

  if (initialKeys.length > 0) {
    apiKeysInput.value = initialKeys.join('\n');
    keysCountBadge.textContent = `${initialKeys.length} clé${initialKeys.length > 1 ? 's' : ''}`;
    keySaveStatus.textContent = `${initialKeys.length} clé${initialKeys.length > 1 ? 's' : ''} enregistrée${initialKeys.length > 1 ? 's' : ''}`;
    keySaveStatus.style.color = '#10b981';
    populateModelsDropdown(initialKeys[0]);
  }

  if (stored.selectedModel) {
    modelSelect.value = stored.selectedModel;
    if (stored.selectedModel === 'custom') {
      customModelInput.classList.remove('hidden');
    }
  }

  if (stored.customModel) {
    customModelInput.value = stored.customModel;
  }

  if (stored.autoNext !== undefined) {
    autoNextCheckbox.checked = stored.autoNext;
  }

  if (stored.clickDelay && delaySelect) {
    delaySelect.value = stored.clickDelay;
  }

  // Vérifier et appliquer la vue selon l'état actuel de l'automatisation
  await refreshActiveState(stored);

  // Écouter les mises à jour en temps réel venant de l'arrière-plan
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') {
      if (changes.autopilotActive !== undefined) {
        setUIMode(changes.autopilotActive.newValue);
      }
      if (changes.autopilotCount !== undefined && dashQuestionsCount) {
        dashQuestionsCount.textContent = changes.autopilotCount.newValue;
      }
      if (changes.autopilotStatus !== undefined && dashStatusFooter) {
        dashStatusFooter.textContent = changes.autopilotStatus.newValue;
      }
      if (changes.currentKeyUsed !== undefined && dashKeysPool) {
        chrome.storage.local.get(['geminiApiKeys'], (d) => {
          const total = Array.isArray(d.geminiApiKeys) ? d.geminiApiKeys.length : 1;
          dashKeysPool.textContent = `Clé #${changes.currentKeyUsed.newValue} / ${total} (alternance active)`;
        });
      }
      if (changes.lastLatencyMs !== undefined && dashLatency) {
        chrome.storage.local.get(['lastModelUsed'], (d) => {
          dashLatency.textContent = `${changes.lastLatencyMs.newValue} ms (${d.lastModelUsed || 'flash'})`;
        });
      }
    }
  });

  // 2. Gestion des vues
  async function refreshActiveState(data) {
    const isActive = !!data.autopilotActive;
    setUIMode(isActive);

    if (isActive) {
      dashQuestionsCount.textContent = data.autopilotCount || 0;
      dashStatusFooter.textContent = data.autopilotStatus || 'En cours d\'exécution';
      const delay = (data.autopilotDelayMs || 3500) / 1000;
      dashCadence.textContent = `${delay.toFixed(1)} secondes`;

      const keys = Array.isArray(data.geminiApiKeys) ? data.geminiApiKeys : (data.geminiApiKey ? [data.geminiApiKey] : []);
      if (dashKeysPool) {
        const current = data.currentKeyUsed || 1;
        dashKeysPool.textContent = keys.length > 1 
          ? `Clé #${current} / ${keys.length} (alternance active)`
          : `1 clé configurée`;
      }

      if (data.lastLatencyMs && dashLatency) {
        dashLatency.textContent = `${data.lastLatencyMs} ms (${data.lastModelUsed || 'flash'})`;
      } else if (dashLatency) {
        dashLatency.textContent = 'En attente';
      }

      try {
        const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (tab && tab.title) {
          dashTabTitle.textContent = tab.title.substring(0, 24) + (tab.title.length > 24 ? '...' : '');
        }
      } catch (e) {}
    }
  }

  function setUIMode(isActive) {
    if (isActive) {
      setupView.classList.add('hidden');
      activeDashboardView.classList.remove('hidden');
      globalStatusPill.classList.add('active');
      globalStatusText.textContent = 'En cours';
    } else {
      activeDashboardView.classList.add('hidden');
      setupView.classList.remove('hidden');
      globalStatusPill.classList.remove('active');
      globalStatusText.textContent = 'Inactif';
    }
  }

  // 3. Sauvegarde automatique des clés API (Pool multi-clés)
  let saveTimeout;
  apiKeysInput.addEventListener('input', () => {
    clearTimeout(saveTimeout);
    saveTimeout = setTimeout(async () => {
      const raw = apiKeysInput.value;
      const keys = raw.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
      await chrome.storage.local.set({
        geminiApiKeys: keys,
        geminiApiKey: keys[0] || ''
      });
      if (keys.length > 0) {
        keysCountBadge.textContent = `${keys.length} clé${keys.length > 1 ? 's' : ''}`;
        keySaveStatus.textContent = `${keys.length} clé${keys.length > 1 ? 's' : ''} enregistrée${keys.length > 1 ? 's' : ''} (rotation active)`;
        keySaveStatus.style.color = '#10b981';
        populateModelsDropdown(keys[0]);
      } else {
        keysCountBadge.textContent = '';
        keySaveStatus.textContent = 'Aucune clé API';
        keySaveStatus.style.color = '#f59e0b';
      }
    }, 350);
  });

  modelSelect.addEventListener('change', async () => {
    if (modelSelect.value === 'custom') {
      customModelInput.classList.remove('hidden');
      customModelInput.focus();
    } else {
      customModelInput.classList.add('hidden');
    }
    await chrome.storage.local.set({ selectedModel: modelSelect.value });
  });

  customModelInput.addEventListener('input', async () => {
    await chrome.storage.local.set({ customModel: customModelInput.value.trim() });
  });

  delaySelect.addEventListener('change', async () => {
    await chrome.storage.local.set({ clickDelay: delaySelect.value });
  });

  autoNextCheckbox.addEventListener('change', async () => {
    await chrome.storage.local.set({ autoNext: autoNextCheckbox.checked });
  });

  // 4. Lancement de l'automatisation en arrière-plan
  btnStartAutopilot.addEventListener('click', async () => {
    const raw = apiKeysInput.value;
    const keys = raw.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      showBanner('error', 'Veuillez saisir au moins une clé API Gemini.');
      apiKeysInput.focus();
      return;
    }

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) {
        throw new Error("Onglet actif introuvable.");
      }

      btnStartAutopilot.disabled = true;
      showBanner('success', 'Démarrage en arrière-plan...');

      const delay = parseInt(delaySelect?.value || '3500', 10);
      const res = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({
          action: 'START_AUTOPILOT',
          tabId: tab.id,
          delayMs: delay
        }, response => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          resolve(response);
        });
      });

      if (!res || !res.success) {
        throw new Error(res?.error || "Impossible d'initialiser l'automatisation.");
      }

      // Passer immédiatement au tableau de bord actif
      setUIMode(true);
      dashQuestionsCount.textContent = '0';
      dashStatusFooter.textContent = 'Résolution en cours...';

      // Fermeture automatique et discrète du popup
      setTimeout(() => {
        window.close();
      }, 750);

    } catch (err) {
      btnStartAutopilot.disabled = false;
      showBanner('error', err.message || String(err));
    }
  });

  // Arrêt depuis le tableau de bord
  btnStopAutopilotDash.addEventListener('click', async () => {
    try {
      await new Promise(resolve => chrome.runtime.sendMessage({ action: 'STOP_AUTOPILOT' }, resolve));
      setUIMode(false);
      btnStartAutopilot.disabled = false;
      showBanner('success', 'Automatisation arrêtée.');
    } catch (e) {
      console.error(e);
    }
  });

  // 5. Test de performance et de santé des clés API
  btnBenchmark.addEventListener('click', async () => {
    const raw = apiKeysInput.value;
    const keys = raw.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      showBanner('error', 'Veuillez renseigner au moins une clé API à tester.');
      apiKeysInput.focus();
      return;
    }

    btnBenchmark.disabled = true;
    btnBenchmark.textContent = 'Mesure de latence en cours...';
    benchmarkContainer.classList.remove('hidden');
    benchmarkList.innerHTML = '<span style="color:var(--text-dim);">Envoi des requêtes de test en parallèle...</span>';
    benchmarkAvg.textContent = '';

    try {
      const res = await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ action: 'BENCHMARK_KEYS', keys }, response => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          resolve(response);
        });
      });

      if (!res || !res.success || !res.report) {
        throw new Error(res?.error || "Échec du test de performance.");
      }

      benchmarkList.innerHTML = '';
      let totalLatency = 0;
      let okCount = 0;

      res.report.forEach(item => {
        const row = document.createElement('div');
        row.style.display = 'flex';
        row.style.justifyContent = 'space-between';
        row.style.alignItems = 'center';
        row.style.padding = '3px 0';
        row.style.borderBottom = '1px solid rgba(255,255,255,0.03)';

        if (item.status === 'ok') {
          totalLatency += item.latency;
          okCount++;
          row.innerHTML = `
            <span><strong style="color:#f3f4f6;">Clé #${item.index}</strong> <span style="color:#6b7280;">(${item.keySnippet})</span></span>
            <span style="color:#10b981; font-weight:600;">${item.latency} ms (OK)</span>
          `;
        } else {
          row.innerHTML = `
            <div style="display:flex; flex-direction:column; gap:2px; width:100%;">
              <div style="display:flex; justify-content:space-between;">
                <span><strong style="color:#f3f4f6;">Clé #${item.index}</strong> <span style="color:#6b7280;">(${item.keySnippet})</span></span>
                <span style="color:#ef4444; font-weight:600;">Échec (${item.latency}ms)</span>
              </div>
              <div style="font-size:10px; color:#f87171; word-break:break-word;">${item.error || 'Erreur inconnue'}</div>
            </div>
          `;
        }
        benchmarkList.appendChild(row);
      });

      if (okCount > 0) {
        const avg = Math.round(totalLatency / okCount);
        benchmarkAvg.textContent = `Moyenne : ${avg} ms`;
        showBanner('success', `${okCount}/${res.report.length} clé(s) opérationnelle(s).`);
      } else {
        showBanner('error', 'Toutes les clés ont échoué au test.');
      }

    } catch (err) {
      showBanner('error', err.message || String(err));
      benchmarkList.innerHTML = `<span style="color:#ef4444;">Erreur : ${err.message}</span>`;
    } finally {
      btnBenchmark.disabled = false;
      btnBenchmark.textContent = 'Tester la performance des clés';
    }
  });

  // 6. Résolution d'une seule question manuellement
  btnSolveSingle.addEventListener('click', async () => {
    const raw = apiKeysInput.value;
    const keys = raw.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
    if (keys.length === 0) {
      showBanner('error', 'Veuillez renseigner au moins une clé API Gemini.');
      apiKeysInput.focus();
      return;
    }

    btnSolveSingle.disabled = true;
    showBanner('success', 'Analyse du formulaire en cours...');

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || !tab.id) throw new Error("Onglet introuvable.");

      const extractResponse = await sendTabMessageWithRetry(tab.id, { action: 'EXTRACT_QCM' });
      if (!extractResponse || !extractResponse.success || !extractResponse.data) {
        throw new Error(extractResponse?.error || "Aucun questionnaire détecté sur cette page.");
      }

      showBanner('success', 'Interrogation de l\'IA...');
      const model = modelSelect.value === 'custom' ? customModelInput.value.trim() : modelSelect.value;
      const aiResponse = await sendBackgroundMessage({
        action: 'GEMINI_RESOLVE_QCM',
        qcmData: extractResponse.data,
        model
      });

      if (!aiResponse || !aiResponse.success || !aiResponse.result?.answers) {
        throw new Error(aiResponse?.error || "Réponse IA non exploitable.");
      }

      showBanner('success', 'Cochage des options...');
      const checkResponse = await sendTabMessageWithRetry(tab.id, {
        action: 'CHECK_ANSWERS',
        answers: aiResponse.result.answers
      });

      if (autoNextCheckbox.checked) {
        const delay = parseInt(delaySelect?.value || '2500', 10);
        await sendTabMessageWithRetry(tab.id, { action: 'CLICK_NEXT', delayMs: delay });
        showBanner('success', `${checkResponse.clickedCount || 1} option(s) cochée(s). Question suivante.`);
      } else {
        showBanner('success', `${checkResponse.clickedCount || 1} option(s) cochée(s).`);
      }

    } catch (err) {
      let msg = err.message || String(err);
      if (msg.includes('Could not establish connection') || msg.includes('Receiving end does not exist')) {
        msg = "Actualisez la page du QCM (F5). Sur fichier local (file:///), autorisez l'accès aux URL de fichier dans les extensions.";
      }
      showBanner('error', msg);
    } finally {
      btnSolveSingle.disabled = false;
    }
  });

  // Helpers
  function showBanner(type, message) {
    statusBanner.className = `status-banner ${type}`;
    statusBannerText.textContent = message;
    statusBanner.classList.remove('hidden');
  }

  async function populateModelsDropdown(apiKey) {
    if (!apiKey || apiKey.length < 15) return;
    try {
      const cleanKey = apiKey.trim();
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey
        }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (!data.models || !Array.isArray(data.models)) return;

      function scoreModelForSpeed(name) {
        if (!name) return 0;
        const n = name.toLowerCase().replace(/^models\//, '');
        if (n.includes('pro') || n.includes('tts') || n.includes('image') || n.includes('deep-research') || n.includes('antigravity') || n.includes('robotics') || n.includes('lyria')) return -100;
        if (n.includes('thinking')) return -70;
        if (n.includes('preview')) return -30;
        if (n.includes('gemma')) return -20;

        if (n === 'gemini-3.8-flash') return 100;
        if (n === 'gemini-flash-latest') return 98;
        if (n === 'gemini-flash-lite-latest') return 96;
        if (n === 'gemini-3.5-flash-lite') return 94;
        if (n === 'gemini-3.5-flash') return 92;
        if (n === 'gemini-3.6-flash') return 90;
        if (n === 'gemini-2.5-flash-lite') return 88;
        if (n === 'gemini-2.5-flash') return 85;
        if (n === 'gemini-4-hydrogen') return 80;
        if (n.includes('flash-lite')) return 75;
        if (n.includes('flash')) return 70;
        return 10;
      }

      const live = data.models
        .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
        .map(m => m.name.replace(/^models\//, ''))
        .sort((a, b) => scoreModelForSpeed(b) - scoreModelForSpeed(a));

      if (live.length > 0) {
        const currentVal = modelSelect.value;
        modelSelect.innerHTML = `
          <option value="auto">Détection automatique (${live[0]})</option>
          ${live.slice(0, 5).map(m => `<option value="${m}">${m}</option>`).join('')}
          <option value="custom">Personnalisé...</option>
        `;
        if (live.includes(currentVal) || currentVal === 'auto' || currentVal === 'custom') {
          modelSelect.value = currentVal;
        }
      }
    } catch (e) {}
  }

  async function sendTabMessageWithRetry(tabId, message, retries = 2) {
    try {
      return await chrome.tabs.sendMessage(tabId, message);
    } catch (err) {
      if (retries > 0) {
        try {
          await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
        } catch (e) {}
        await new Promise(r => setTimeout(r, 200));
        return await sendTabMessageWithRetry(tabId, message, retries - 1);
      }
      throw err;
    }
  }

  function sendBackgroundMessage(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        resolve(response);
      });
    });
  }
});
