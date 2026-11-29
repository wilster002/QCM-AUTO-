// src/content/content-main.js - Point d'entrée du content script (guard + écouteur de messages)
// Chargé en DERNIER par manifest.json (après utils, extractors, clicker, autopilot-runner)

(function () {
  // Guard : empêcher la double initialisation si le script est ré-injecté
  if (window.__QCM_SOLVER_INITIALIZED__) {
    console.log('[QCM Solver] Déjà initialisé — ignorer la ré-injection.');
    return;
  }
  window.__QCM_SOLVER_INITIALIZED__ = true;

  console.log('[QCM Solver] Content script v2 initialisé (Architecture modulaire Moodle & Multi-plateformes).');

  // Arrêt d'urgence : touche Échap
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && isAutopilotRunning()) {
      console.log('[QCM Solver] Arrêt d\'urgence par touche Échap.');
      chrome.runtime.sendMessage({ action: 'STOP_AUTOPILOT' });
      stopLocalAutopilot();
    }
  });

  // Écouteur principal des messages venant du popup ou du background service worker
  chrome.runtime.onMessage.addListener(function (request, sender, sendResponse) {
    try {
      if (request.action === 'EXTRACT_QCM') {
        const data = extractQCMData();
        console.log('[QCM Solver] EXTRACT_QCM →', data.optionsList ? data.optionsList.length : 0, 'option(s), isMoodle:', data.isMoodle);
        sendResponse({ success: true, data });

      } else if (request.action === 'CHECK_ANSWERS') {
        const result = checkAnswers(request.answers || []);
        sendResponse({ success: true, clickedCount: result.clickedCount, details: result.details });

      } else if (request.action === 'CLICK_NEXT') {
        clickNextButton(request.delayMs || 1200)
          .then(function (found) { sendResponse({ success: found }); })
          .catch(function (err) { sendResponse({ success: false, error: err.message }); });
        return true; // async

      } else if (request.action === 'AUTOPILOT_RUN_STEP') {
        runAutopilotStep(request.count || 0, request.delayMs || 3500);
        sendResponse({ success: true });

      } else if (request.action === 'AUTOPILOT_STOPPED') {
        stopLocalAutopilot();
        sendResponse({ success: true });

      } else if (request.action === 'UPDATE_BANNER_TEXT') {
        // Mode furtif : aucun affichage dans la page
        sendResponse({ success: true });
      }
    } catch (err) {
      console.error('[QCM Solver] Erreur dans le gestionnaire de messages:', err);
      sendResponse({ success: false, error: err.message || String(err) });
    }
    return true; // Keep channel open for async responses
  });

})();
