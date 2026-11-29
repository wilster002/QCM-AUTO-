// background.js - Service Worker principal QCM Auto Solver AI v2
// Architecture modulaire: les modules sont chargés via importScripts

importScripts(
  'src/background/model-manager.js',
  'src/background/gemini-client.js',
  'src/background/autopilot.js',
  'src/background/benchmark.js'
);

// Initialisation au démarrage/installation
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
  console.log('[QCM Solver] Extension installée/mise à jour. Service Worker prêt.');
});

// Routeur de messages principal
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
      'autopilotActive', 'autopilotTabId', 'autopilotCount', 'autopilotStatus',
      'geminiApiKeys', 'lastLatencyMs', 'lastModelUsed', 'currentKeyUsed'
    ], data => {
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
    chrome.storage.local.get(['autopilotCount'], async data => {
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

// Reprise automatique après rechargement de page (navigation Moodle)
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete') {
    const data = await chrome.storage.local.get(['autopilotActive', 'autopilotTabId', 'autopilotCount', 'autopilotDelayMs']);
    if (data.autopilotActive && data.autopilotTabId === tabId) {
      console.log('[QCM Solver] Page rechargée. Reprise du pilote automatique dans 1s...');
      setTimeout(() => {
        triggerStepInTab(tabId, data.autopilotCount || 0, data.autopilotDelayMs || 3500);
      }, 1000);
    }
  }
});

// Nettoyage si l'onglet est fermé
chrome.tabs.onRemoved.addListener(async tabId => {
  const data = await chrome.storage.local.get(['autopilotActive', 'autopilotTabId']);
  if (data.autopilotActive && data.autopilotTabId === tabId) {
    stopAutopilot();
  }
});
