// src/content/autopilot-runner.js - Résolution séquentielle 1 par 1 (Mode ultra-stable)

var _qcmAutopilotRunning = false;
var _qcmAutopilotTimer = null;

function setAutopilotRunning(val) { _qcmAutopilotRunning = val; }
function isAutopilotRunning() { return _qcmAutopilotRunning; }

function sendBackgroundMessage(msg) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(msg, response => {
      if (chrome.runtime.lastError) {
        return reject(new Error(chrome.runtime.lastError.message));
      }
      resolve(response);
    });
  });
}

function stopLocalAutopilot() {
  _qcmAutopilotRunning = false;
  if (_qcmAutopilotTimer) clearTimeout(_qcmAutopilotTimer);
  _qcmAutopilotTimer = null;
}

/**
 * Traite une question unique, coche la réponse, puis passe à la suivante
 */
async function runAutopilotStep(questionNumber, delayMs) {
  _qcmAutopilotRunning = true;

  try {
    await new Promise(r => setTimeout(r, 150));

    // 1. Extraire les données du QCM sur la page courante
    const t0 = performance.now();
    const qcmData = extractQCMData();
    const tExtract = Math.round(performance.now() - t0);

    console.log(`[QCM Solver] Extraction (${tExtract}ms) — Question #${questionNumber + 1}`);
    console.log('[QCM Solver] Énoncé:', qcmData.questionContext?.substring(0, 80));

    // Détection de fin de questionnaire si aucune option n'est présente
    if (!qcmData.optionsList || qcmData.optionsList.length === 0) {
      const finishedText = (document.body.innerText || '').match(
        /(terminé|résumé de la tentative|tout envoyer et terminer|félicitations|score|résultat|bravo|merci)/i
      );
      if (finishedText) {
        console.log('[QCM Solver] Fin du questionnaire détectée — arrêt du pilote.');
        stopLocalAutopilot();
        chrome.runtime.sendMessage({ action: 'STOP_AUTOPILOT' });
        return;
      }
      console.warn('[QCM Solver] Aucune option détectée. Nouvelle tentative dans 2s...');
      if (_qcmAutopilotRunning) {
        _qcmAutopilotTimer = setTimeout(() => { runAutopilotStep(questionNumber, delayMs); }, 2000);
      }
      return;
    }

    const currentQuestionSignature = (qcmData.questionContext || '').substring(0, 100);

    // 2. Appel direct et synchrone à Gemini
    console.log('[QCM Solver] Envoi de la question à Gemini...');
    const tAI = performance.now();
    const aiResponse = await sendBackgroundMessage({
      action: 'GEMINI_RESOLVE_QCM',
      qcmData
    });
    const latencyAI = Math.round(performance.now() - tAI);

    if (!aiResponse || !aiResponse.success || !aiResponse.result?.answers) {
      throw new Error(aiResponse?.error || "Pas de réponse valide de l'IA.");
    }

    console.log(`[QCM Solver] Réponse Gemini (${latencyAI}ms):`, aiResponse.result.answers);

    // 3. Cochage chirurgical dans le DOM
    const tClick = performance.now();
    const checkResult = checkAnswers(aiResponse.result.answers);
    const clickDuration = Math.round(performance.now() - tClick);
    console.log(`[QCM Solver] Cochage (${clickDuration}ms) : ${checkResult.clickedCount} option(s) cochée(s)`);

    // Notifier le badge et le compteur
    chrome.runtime.sendMessage({ action: 'QUESTION_COMPLETED' });

    // 4. Délai d'attente avant de passer à la question suivante
    console.log(`[QCM Solver] Attente de ${delayMs}ms avant passage à la question suivante...`);
    await new Promise(r => setTimeout(r, delayMs));

    if (!_qcmAutopilotRunning) return;

    // 5. Clic sur le bouton "Page suivante"
    const nextFound = await clickNextButton(150);
    if (!nextFound) {
      console.log('[QCM Solver] Aucun bouton "Suivant" trouvé — fin du questionnaire.');
      stopLocalAutopilot();
      return;
    }

    // 6. Attendre que la question suivante apparaisse avant de relancer l'étape
    waitForNextQuestionOrReload(currentQuestionSignature, questionNumber + 1, delayMs);

  } catch (err) {
    console.error('[QCM Solver] Erreur lors du traitement de la question:', err);
    if (_qcmAutopilotRunning) {
      _qcmAutopilotTimer = setTimeout(() => {
        runAutopilotStep(questionNumber, delayMs);
      }, 4000);
    }
  }
}

/**
 * Surveille le DOM pour détecter l'apparition de la nouvelle question
 */
function waitForNextQuestionOrReload(oldQuestionSignature, nextNumber, delayMs) {
  let attempts = 0;
  const maxAttempts = 30;

  const checkInterval = setInterval(() => {
    if (!_qcmAutopilotRunning) {
      clearInterval(checkInterval);
      return;
    }

    attempts++;
    const currentData = extractQCMData();
    const currentSignature = (currentData.questionContext || '').substring(0, 100);

    // Détection immédiate si la page de fin / score s'affiche
    const finishedText = (document.body.innerText || '').match(
      /(terminé|résumé de la tentative|tout envoyer et terminer|félicitations|score|résultat|bravo|merci)/i
    );
    if (finishedText && (!currentData.optionsList || currentData.optionsList.length === 0)) {
      clearInterval(checkInterval);
      console.log('[QCM Solver] Page de résultats affichée — fin du questionnaire.');
      stopLocalAutopilot();
      chrome.runtime.sendMessage({ action: 'STOP_AUTOPILOT' });
      return;
    }

    // Nouvelle question détectée dans le DOM
    if (currentSignature && currentSignature !== oldQuestionSignature && currentData.optionsList.length > 0) {
      clearInterval(checkInterval);
      console.log(`[QCM Solver] Nouvelle question prête (#${nextNumber + 1}). Démarrage résolution...`);
      setTimeout(() => {
        runAutopilotStep(nextNumber, delayMs);
      }, 300);
    } else if (attempts >= maxAttempts) {
      clearInterval(checkInterval);
      console.warn('[QCM Solver] Timeout attente nouvelle question (15s).');
    }
  }, 400);
}
