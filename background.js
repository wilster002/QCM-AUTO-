// background.js - Service Worker d'arrière-plan haute performance avec logs & multi-clés

const FALLBACK_MODELS = [
  'gemini-2.0-flash',       // Principal Google ultra-rapide (~200ms)
  'gemini-2.0-flash-lite',  // Version Lite ultra-légère, haute disponibilité
  'gemini-1.5-flash',       // Référence la plus stable, zéro timeout
  'gemini-1.5-flash-8b',    // Ultra-rapide pour formulaires et QCM
  'gemini-2.5-flash'        // Nouvelle génération
];

// Cache des modèles par clé pour éliminer les requêtes HTTP superflues
const modelsCache = new Map();
// Mémorisation du meilleur modèle opérationnel par clé pour réponse ultra-rapide
const bestModelPerKey = new Map();

/**
 * Score de rapidité pour privilégier les bêtes de course Flash stables et éliminer les modèles lents
 */
function scoreModelForSpeed(name) {
  if (!name) return 0;
  const n = name.toLowerCase();
  if (n.includes('pro')) return -100;
  if (n.includes('thinking')) return -80;
  if (n.includes('exp')) return -50;
  if (n.includes('preview')) return -20;
  if (n === 'gemini-2.0-flash') return 100;
  if (n === 'gemini-2.0-flash-lite') return 95;
  if (n === 'gemini-1.5-flash') return 90;
  if (n === 'gemini-1.5-flash-8b') return 85;
  if (n.includes('2.0-flash')) return 80;
  if (n.includes('1.5-flash')) return 75;
  if (n.includes('flash')) return 60;
  return 10;
}

// Initialisation au démarrage
chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({
    autopilotActive: false,
    autopilotCount: 0,
    autopilotStatus: 'Inactif',
    activeKeyIndex: 0,
    lastLatencyMs: null,
    lastModelUsed: null
  });
  chrome.action.setBadgeText({ text: '' });
});

// Écoute des messages venant du Popup ou du Content Script
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.action === 'START_AUTOPILOT') {
    startAutopilot(request.tabId, request.delayMs)
      .then(res => sendResponse({ success: true, ...res }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'STOP_AUTOPILOT') {
    stopAutopilot()
      .then(() => sendResponse({ success: true }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'GET_AUTOPILOT_STATE') {
    chrome.storage.local.get([
      'autopilotActive',
      'autopilotTabId',
      'autopilotCount',
      'autopilotStatus',
      'geminiApiKeys',
      'lastLatencyMs',
      'lastModelUsed',
      'currentKeyUsed'
    ], (data) => {
      sendResponse({
        success: true,
        state: {
          active: !!data.autopilotActive,
          tabId: data.autopilotTabId || null,
          questionsCount: data.autopilotCount || 0,
          status: data.autopilotStatus || 'Inactif',
          keysCount: Array.isArray(data.geminiApiKeys) ? data.geminiApiKeys.length : 1,
          lastLatencyMs: data.lastLatencyMs || null,
          lastModelUsed: data.lastModelUsed || null,
          currentKeyUsed: data.currentKeyUsed || 1
        }
      });
    });
    return true;
  }

  if (request.action === 'GEMINI_RESOLVE_QCM') {
    handleGeminiResolution(request.qcmData, request.model)
      .then(result => sendResponse({ success: true, result }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'BENCHMARK_KEYS') {
    benchmarkAllKeys(request.keys)
      .then(report => sendResponse({ success: true, report }))
      .catch(err => sendResponse({ success: false, error: err.message }));
    return true;
  }

  if (request.action === 'QUESTION_COMPLETED') {
    chrome.storage.local.get(['autopilotCount'], async (data) => {
      const nextCount = (data.autopilotCount || 0) + 1;
      await chrome.storage.local.set({
        autopilotCount: nextCount,
        autopilotStatus: `Question #${nextCount} traitée`
      });
      chrome.action.setBadgeText({ text: '' });
      sendResponse({ success: true, count: nextCount });
    });
    return true;
  }
});

// Reprise lors du rechargement complet d'une page
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    const data = await chrome.storage.local.get(['autopilotActive', 'autopilotTabId', 'autopilotCount', 'autopilotDelayMs']);
    if (data.autopilotActive && data.autopilotTabId === tabId) {
      console.log('[PERF] Page actualisée. Reprise immédiate...');
      setTimeout(() => {
        triggerStepInTab(tabId, data.autopilotCount || 0, data.autopilotDelayMs || 3500);
      }, 1000);
    }
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  const data = await chrome.storage.local.get(['autopilotActive', 'autopilotTabId']);
  if (data.autopilotActive && data.autopilotTabId === tabId) {
    stopAutopilot();
  }
});

async function startAutopilot(tabId, delayMs = 3500) {
  await chrome.storage.local.set({
    autopilotActive: true,
    autopilotTabId: tabId,
    autopilotCount: 0,
    autopilotDelayMs: delayMs,
    autopilotStatus: 'En cours d\'exécution'
  });

  chrome.action.setBadgeText({ text: '' });

  setTimeout(() => {
    triggerStepInTab(tabId, 0, delayMs);
  }, 200);

  return { active: true, count: 0 };
}

async function stopAutopilot() {
  const data = await chrome.storage.local.get(['autopilotTabId']);
  const tabId = data.autopilotTabId;

  await chrome.storage.local.set({
    autopilotActive: false,
    autopilotTabId: null,
    autopilotStatus: 'Arrêté'
  });

  chrome.action.setBadgeText({ text: '' });

  if (tabId) {
    try {
      await chrome.tabs.sendMessage(tabId, { action: 'AUTOPILOT_STOPPED' });
    } catch (e) {}
  }
}

async function triggerStepInTab(tabId, count, delayMs) {
  const data = await chrome.storage.local.get(['autopilotActive', 'autopilotTabId']);
  if (!data.autopilotActive || data.autopilotTabId !== tabId) return;

  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js']
    }).catch(() => {});

    await new Promise(r => setTimeout(r, 150));

    await chrome.tabs.sendMessage(tabId, {
      action: 'AUTOPILOT_RUN_STEP',
      count: count,
      delayMs: delayMs
    });
  } catch (err) {
    console.warn('[PERF] Cycle en attente:', err.message);
  }
}

/**
 * Moteur Multi-Clés Haute Performance avec Round-Robin et Mesure de Latence
 */
async function handleGeminiResolution(qcmData, preferredModel) {
  const stored = await chrome.storage.local.get([
    'geminiApiKeys',
    'geminiApiKey',
    'selectedModel',
    'customModel',
    'activeKeyIndex'
  ]);

  let keys = [];
  if (Array.isArray(stored.geminiApiKeys) && stored.geminiApiKeys.length > 0) {
    keys = stored.geminiApiKeys.map(k => k.trim()).filter(Boolean);
  } else if (stored.geminiApiKey) {
    keys = stored.geminiApiKey.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
  }

  if (keys.length === 0) {
    throw new Error("Aucune clé API Gemini renseignée.");
  }

  let model = preferredModel || stored.selectedModel || 'auto';
  if (model === 'custom' && stored.customModel) {
    model = stored.customModel;
  }

  const startIndex = (stored.activeKeyIndex || 0) % keys.length;
  let lastError = null;

  for (let i = 0; i < keys.length; i++) {
    const keyIdx = (startIndex + i) % keys.length;
    const apiKey = keys[keyIdx];
    const tStart = performance.now();

    try {
      const result = await callGeminiWithFastFallback(apiKey, model, qcmData, keys.length > 1);
      const latencyMs = Math.round(performance.now() - tStart);

      console.log(`%c[PERF SUCCÈS] Clé #${keyIdx + 1}/${keys.length} | Modèle: ${result.modelUsed} | Latence: ${latencyMs}ms`, 'color: #10b981; font-weight: bold;');

      // Mémoriser le modèle le plus rapide pour cette clé
      bestModelPerKey.set(apiKey, result.modelUsed);

      // Alternance Round-Robin pour la question suivante
      const nextIndex = (keyIdx + 1) % keys.length;
      await chrome.storage.local.set({
        activeKeyIndex: nextIndex,
        currentKeyUsed: keyIdx + 1,
        lastLatencyMs: latencyMs,
        lastModelUsed: result.modelUsed
      });

      return result.parsed;
    } catch (err) {
      const failTime = Math.round(performance.now() - tStart);
      console.warn(`%c[PERF ÉCHEC] Clé #${keyIdx + 1} (${failTime}ms): ${err.message}`, 'color: #ef4444;');
      lastError = err;
    }
  }

  throw new Error(`Toutes les clés API ont échoué (${keys.length} clé(s)). ${lastError?.message || ''}`);
}

/**
 * Appel ultra-rapide avec priorité directe Flash (sans requête réseau préalable inutile)
 */
async function callGeminiWithFastFallback(apiKey, requestedModel, qcmData, hasMultipleKeys = false) {
  let modelsToTry = [];

  if (requestedModel && requestedModel !== 'auto' && requestedModel !== 'custom') {
    modelsToTry.push(requestedModel);
  }

  // Modèles Flash par défaut (ultra-rapides, ~300ms)
  for (const m of FALLBACK_MODELS) {
    if (!modelsToTry.includes(m)) modelsToTry.push(m);
  }

  // Si on a des modèles en cache pour cette clé, les ajouter en réserve
  const cached = modelsCache.get(apiKey);
  if (cached) {
    for (const m of cached) {
      if (!modelsToTry.includes(m)) modelsToTry.push(m);
    }
  }

  let lastError = null;
  for (const model of modelsToTry) {
    try {
      const parsed = await executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys);
      return { parsed, modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err.message.toLowerCase();

      // Clé invalide → inutile d'essayer d'autres modèles
      if (msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('clé invalide')) {
        throw new Error("Clé API invalide.");
      }
      // Quota 429 → passer à la clé suivante directement
      if (err.message.includes('RATE_LIMIT') && hasMultipleKeys) {
        throw err;
      }
      // Surcharge serveur → pause 1s avant de tenter le modèle suivant
      if (msg.includes('high demand') || msg.includes('overloaded') || msg.includes('503')) {
        console.warn(`[PERF] Surcharge sur ${model}, bascule modèle dans 1s...`);
        await new Promise(r => setTimeout(r, 1000));
      }
      // Modèle déprécié ou indisponible → passer directement au suivant (pas de pause)
    }
  }

  // En cas d'échec total sur les modèles par défaut, interroger l'API pour mettre à jour le cache
  try {
    const live = await fetchAndCacheModels(apiKey);
    for (const model of live) {
      if (!modelsToTry.includes(model)) {
        try {
          const parsed = await executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys);
          return { parsed, modelUsed: model };
        } catch (e) {
          lastError = e;
        }
      }
    }
  } catch (e) {}

  throw new Error(`Modèles épuisés pour cette clé: ${lastError?.message || ''}`);
}

async function fetchAndCacheModels(apiKey) {
  if (modelsCache.has(apiKey)) return modelsCache.get(apiKey);
  try {
    const cleanKey = apiKey.trim();
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cleanKey)}`, {
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey
      }
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!data.models || !Array.isArray(data.models)) return [];

    const list = data.models
      .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .sort((a, b) => (a.includes('flash') ? -1 : 1) - (b.includes('flash') ? -1 : 1));

    modelsCache.set(apiKey, list);
    return list;
  } catch (e) {
    return [];
  }
}

async function executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys = false) {
  const cleanKey = apiKey.trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cleanKey)}`;

  const promptText = `
Tu es un assistant expert pour résoudre des QCM et formulaires à choix multiples en ligne.
Voici les données extraites de la page web actuelle :

Titre de la page : ${qcmData.pageTitle || 'Non spécifié'}

Texte de la question et contexte :
"""
${qcmData.questionContext || qcmData.pageText}
"""

Options / Choix possibles détectés dans la page :
${JSON.stringify(qcmData.optionsList, null, 2)}

INSTRUCTIONS STRICTES :
1. Analyse minutieusement la question et les options fournies.
2. Identifie la ou les BONNES réponses.
3. Pour chaque bonne réponse, renvoie soit le texte exact (champ "text" ou champ "fullText"), soit la lettre correspondante (champ "letter") telle qu'elle figure dans les options détectées.
4. Si aucune option spécifique n'est listée mais que le texte brut contient des choix, renvoie la phrase exacte de la bonne réponse.
5. Renvoie UNIQUEMENT un objet JSON valide conforme au schéma suivant :
{
  "answers": ["Texte exact de la bonne réponse 1", "Texte exact de la bonne réponse 2 (si choix multiple)"],
  "explanation": "Explication courte en une phrase"
}
`;

  const requestBody = {
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: {
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: 200,
      thinkingConfig: {
        thinkingBudget: 0
      }
    }
  };

  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 4500);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cleanKey
      },
      body: JSON.stringify(requestBody)
    });
  } catch (e) {
    clearTimeout(tid);
    if (e.name === 'AbortError') throw new Error('Timeout réseau (>4.5s)');
    throw e;
  }
  clearTimeout(tid);

  if (response.status === 429) {
    if (hasMultipleKeys) {
      throw new Error("RATE_LIMIT: Quota 429 atteint sur cette clé.");
    }
    await new Promise(r => setTimeout(r, 2000));
    const ctrl2 = new AbortController();
    const tid2 = setTimeout(() => ctrl2.abort(), 4500);
    try {
      response = await fetch(url, {
        method: 'POST',
        signal: ctrl2.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': cleanKey
        },
        body: JSON.stringify(requestBody)
      });
    } catch (e) {
      clearTimeout(tid2);
      if (e.name === 'AbortError') throw new Error('Timeout réseau retry (>12s)');
      throw e;
    }
    clearTimeout(tid2);
  }

  if (!response.ok) {
    const errText = await response.text();
    let msg = `HTTP ${response.status}`;
    try {
      msg = JSON.parse(errText)?.error?.message || msg;
    } catch (e) {}
    throw new Error(`[${model}] ${msg}`);
  }

  const data = await response.json();
  const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!candidateText) throw new Error("Aucune réponse générée.");

  let parsed;
  try {
    parsed = JSON.parse(candidateText);
  } catch (e) {
    parsed = JSON.parse(candidateText.replace(/```json/g, '').replace(/```/g, '').trim());
  }

  if (!parsed || !Array.isArray(parsed.answers) || parsed.answers.length === 0) {
    throw new Error("Format JSON d'options invalide.");
  }

  return parsed;
}

/**
 * Outil de Test de performance et santé de chaque clé API du pool
 */
async function benchmarkAllKeys(keysList) {
  if (!Array.isArray(keysList) || keysList.length === 0) {
    throw new Error("Aucune clé fournie pour le test.");
  }

  const BENCH_MODELS = [...FALLBACK_MODELS]; // même liste que l'autopilote
  const TIMEOUT_MS = 10000;
  const MAX_RETRIES = 2;

  async function fetchWithTimeout(url, options) {
    const ctrl = new AbortController();
    const tid = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...options, signal: ctrl.signal });
      clearTimeout(tid);
      return res;
    } catch (e) {
      clearTimeout(tid);
      if (e.name === 'AbortError') throw new Error(`Timeout (>${TIMEOUT_MS / 1000}s)`);
      throw e;
    }
  }

  const report = [];

  for (let i = 0; i < keysList.length; i++) {
    const key = keysList[i].trim();
    if (!key) continue;

    const t0 = performance.now();
    let lastError = null;
    let success = false;

    for (const testModel of BENCH_MODELS) {
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 2000));

        try {
          const genUrl = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(testModel)}:generateContent?key=${encodeURIComponent(key)}`;
          const genRes = await fetchWithTimeout(genUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify({
              contents: [{ parts: [{ text: "1+1=?" }] }],
              generationConfig: { maxOutputTokens: 4 }
            })
          });

          const latency = Math.round(performance.now() - t0);

          if (genRes.ok) {
            report.push({ index: i + 1, status: 'ok', latency, keySnippet: key.substring(0, 10) + '...', model: testModel });
            success = true;
            break;
          }

          const errJson = await genRes.json().catch(() => ({}));
          let msg = errJson?.error?.message || `HTTP ${genRes.status}`;
          const msgLow = msg.toLowerCase();

          if (msgLow.includes('api key not valid') || msgLow.includes('api_key_invalid') || msgLow.includes('permission_denied')) {
            report.push({ index: i + 1, status: 'error', error: 'Clé invalide.', latency, keySnippet: key.substring(0, 10) + '...' });
            success = true;
            break;
          }
          if (msgLow.includes('no longer available') || msgLow.includes('not found')) {
            lastError = `${testModel} indisponible`;
            break; // essaie le modèle suivant directement
          }
          if (msgLow.includes('high demand') || msgLow.includes('overloaded') || genRes.status === 503) {
            lastError = `Serveur surchargé (${testModel})`;
            continue; // retry même modèle
          }

          if (msg.length > 90) msg = msg.substring(0, 90) + '…';
          lastError = msg;
          break;

        } catch (err) {
          lastError = err.message;
          break;
        }
      }

      if (success) break;
    }

    if (!success) {
      const latency = Math.round(performance.now() - t0);
      report.push({ index: i + 1, status: 'error', error: lastError || 'Échec inconnu.', latency, keySnippet: key.substring(0, 10) + '...' });
    }
  }

  return report;
}
