// src/background/autopilot.js - Gestion du pilote automatique séquentiel 1 par 1

async function startAutopilot(tabId, delayMs = 3500) {
  await chrome.storage.local.set({
    autopilotActive: true,
    autopilotTabId: tabId,
    autopilotCount: 0,
    autopilotDelayMs: delayMs,
    autopilotStatus: "En cours d'exécution"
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
    // Ré-injecter les modules content script séquentiels
    await chrome.scripting.executeScript({
      target: { tabId },
      files: [
        'src/content/utils.js',
        'src/content/extractor-moodle.js',
        'src/content/extractor-generic.js',
        'src/content/clicker.js',
        'src/content/autopilot-runner.js',
        'src/content/content-main.js'
      ]
    }).catch(() => {});

    await new Promise(r => setTimeout(r, 150));

    await chrome.tabs.sendMessage(tabId, {
      action: 'AUTOPILOT_RUN_STEP',
      count: count,
      delayMs: delayMs
    });
  } catch (err) {
    console.warn('[Autopilot] Cycle en attente:', err.message);
  }
}
