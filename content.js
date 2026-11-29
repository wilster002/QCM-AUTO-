// content.js - Script injecté pour l'extraction chirurgicale, le cochage et le Pilote Automatique

(function() {
  if (window.__QCM_SOLVER_INITIALIZED__) {
    return;
  }
  window.__QCM_SOLVER_INITIALIZED__ = true;

  console.log('[QCM Solver] Content script initialisé (Mode Chirurgical Moodle & Multi-plateformes).');

  let isAutopilotRunningLocally = false;
  let autopilotTimer = null;

  // Écouteur de messages venant du popup ou du background service worker
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    try {
      if (request.action === 'EXTRACT_QCM') {
        const data = extractQCMData();
        sendResponse({ success: true, data });
      } else if (request.action === 'CHECK_ANSWERS') {
        const result = checkAnswers(request.answers || []);
        sendResponse({ success: true, clickedCount: result.clickedCount, details: result.details });
      } else if (request.action === 'CLICK_NEXT') {
        clickNextButton(request.delayMs || 1200)
          .then(found => sendResponse({ success: found }))
          .catch(err => sendResponse({ success: false, error: err.message }));
        return true;
      } else if (request.action === 'AUTOPILOT_RUN_STEP') {
        runAutopilotStep(request.count || 0, request.delayMs || 3500);
        sendResponse({ success: true });
      } else if (request.action === 'AUTOPILOT_STOPPED') {
        stopLocalAutopilot();
        sendResponse({ success: true });
      } else if (request.action === 'UPDATE_BANNER_TEXT') {
        updateBannerStatus(request.text);
        sendResponse({ success: true });
      }
    } catch (err) {
      console.error('[QCM Solver] Erreur dans le content script:', err);
      sendResponse({ success: false, error: err.message || String(err) });
    }
    return true;
  });

  /**
   * =============================================================
   * MODULE PILOTE AUTOMATIQUE 100% INVISIBLE (MODE FURTIF)
   * =============================================================
   */
  async function runAutopilotStep(questionNumber, delayMs) {
    isAutopilotRunningLocally = true;
    document.getElementById('qcm-solver-autopilot-banner')?.remove();
    document.getElementById('qcm-solver-style')?.remove();

    try {
      const t0 = performance.now();
      await new Promise(r => setTimeout(r, 120));

      const qcmData = extractQCMData();
      const tExtract = Math.round(performance.now() - t0);
      const currentQuestionSignature = (qcmData.questionContext || '').substring(0, 100);

      if (!qcmData.optionsList || qcmData.optionsList.length === 0) {
        const finishedText = (document.body.innerText || '').match(/(terminé|résumé de la tentative|tout envoyer et terminer|félicitations|score|résultat|bravo|merci)/i);
        if (finishedText) {
          console.log('[QCM Solver] Fin du questionnaire détectée.');
          stopLocalAutopilot(true);
          return;
        }
      }

      // 1. Résolution IA en arrière-plan
      const aiResponse = await sendBackgroundMessage({
        action: 'GEMINI_RESOLVE_QCM',
        qcmData
      });

      if (!aiResponse || !aiResponse.success || !aiResponse.result?.answers) {
        throw new Error(aiResponse?.error || "Pas de réponse de l'IA.");
      }

      // 2. Cochage dans le DOM (sans bordure ni surlignage)
      const tClickStart = performance.now();
      const checkResult = checkAnswers(aiResponse.result.answers);
      const tClick = Math.round(performance.now() - tClickStart);

      console.log(`[PERF Page] Extraction chirurgicale: ${tExtract}ms | Clics: ${tClick}ms | Cochées: ${checkResult.clickedCount}`);

      // 3. Notifier le compteur de question
      chrome.runtime.sendMessage({ action: 'QUESTION_COMPLETED' });

      // Vérifier s'il reste d'autres questions non répondues sur la même page (ex: QCM avec 5 questions par page)
      if (hasRemainingUnansweredQuestions()) {
        console.log('[QCM Solver] Question suivante sur la même page détectée...');
        await new Promise(r => setTimeout(r, Math.min(delayMs, 1000)));
        if (!isAutopilotRunningLocally) return;
        runAutopilotStep(questionNumber + 1, delayMs);
        return;
      }

      // 4. Attente du délai configuré
      await new Promise(r => setTimeout(r, delayMs));

      if (!isAutopilotRunningLocally) return;

      // 5. Clic sur "Page suivante"
      const nextFound = await clickNextButton(200);
      if (!nextFound) {
        console.log('[QCM Solver] Aucun bouton "Suivant" détecté, fin du test.');
        stopLocalAutopilot(true);
        return;
      }

      // 6. Enchaînement question suivante
      waitForNextQuestionOrReload(currentQuestionSignature, questionNumber + 1, delayMs);

    } catch (err) {
      console.error('[QCM Solver]:', err);
      if (isAutopilotRunningLocally) {
        autopilotTimer = setTimeout(() => {
          runAutopilotStep(questionNumber, delayMs);
        }, 5000);
      }
    }
  }

  function waitForNextQuestionOrReload(oldQuestionSignature, nextNumber, delayMs) {
    let attempts = 0;
    const maxAttempts = 30;
    const checkInterval = setInterval(() => {
      if (!isAutopilotRunningLocally) {
        clearInterval(checkInterval);
        return;
      }

      attempts++;
      const currentData = extractQCMData();
      const currentSignature = (currentData.questionContext || '').substring(0, 100);

      if (currentSignature && currentSignature !== oldQuestionSignature && currentData.optionsList.length > 0) {
        clearInterval(checkInterval);
        setTimeout(() => {
          runAutopilotStep(nextNumber, delayMs);
        }, 1000);
      } else if (attempts >= maxAttempts) {
        clearInterval(checkInterval);
      }
    }, 500);
  }

  function sendBackgroundMessage(msg) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage(msg, (response) => {
        if (chrome.runtime.lastError) {
          return reject(new Error(chrome.runtime.lastError.message));
        }
        resolve(response);
      });
    });
  }

  function stopLocalAutopilot(isFinished = false) {
    isAutopilotRunningLocally = false;
    if (autopilotTimer) clearTimeout(autopilotTimer);
    document.getElementById('qcm-solver-autopilot-banner')?.remove();
    document.getElementById('qcm-solver-style')?.remove();
  }

  function updateBannerStatus(text) {
    // Mode furtif : aucun affichage dans la page
  }

  // Raccourci d'arrêt d'urgence : touche Échap (Escape)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isAutopilotRunningLocally) {
      console.log('[QCM Solver] Arrêt d\'urgence par touche Échap.');
      chrome.runtime.sendMessage({ action: 'STOP_AUTOPILOT' });
      stopLocalAutopilot(false);
    }
  });

  /**
   * =============================================================
   * MODULE D'EXTRACTION CHIRURGICALE (MOODLE & GÉNÉRIQUE)
   * =============================================================
   */

  /**
   * Détecte et renvoie la question Moodle active (élément .que)
   */
  function getActiveMoodleQuestion() {
    const allQue = document.querySelectorAll('.que');
    if (allQue.length === 0) return null;
    if (allQue.length === 1) return allQue[0];

    // Si plusieurs questions sur la même page, renvoyer la première non encore cochée
    for (const que of allQue) {
      const checked = que.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked');
      if (!checked) {
        return que;
      }
    }
    return allQue[0];
  }

  /**
   * Vérifie s'il reste d'autres questions Moodle non encore répondues sur la page courante
   */
  function hasRemainingUnansweredQuestions() {
    const allQue = document.querySelectorAll('.que');
    if (allQue.length <= 1) return false;
    for (const que of allQue) {
      const checked = que.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked');
      if (!checked) return true;
    }
    return false;
  }

  /**
   * Extraction chirurgicale d'un bloc de question Moodle (.que)
   */
  function extractMoodleQuestion(queEl) {
    if (!queEl) return null;

    // 1. Numéro / intitulé de la question (ex: "Question 4")
    const noEl = queEl.querySelector('.info .no, .info .qno');
    const questionNumber = noEl ? noEl.innerText.trim() : '';

    // 2. Énoncé exact : .formulation .qtext
    const qtextEl = queEl.querySelector('.formulation .qtext, .qtext');
    let questionContext = '';
    if (qtextEl) {
      const clone = qtextEl.cloneNode(true);
      // Retirer les textes cachés d'accessibilité (ex: "Texte de la question")
      clone.querySelectorAll('.accesshide, script, style').forEach(el => el.remove());
      questionContext = clone.innerText.trim();
    }

    // 3. Options de réponses chirurgicales
    const items = [];
    const inputs = queEl.querySelectorAll('.ablock input[type="radio"], .ablock input[type="checkbox"], .answer input[type="radio"], .answer input[type="checkbox"]');

    inputs.forEach((input, idx) => {
      // Ignorer tout champ "Effacer mon choix" ou reset
      if (input.name && input.name.includes('clearchoice')) return;
      if (input.id && input.id.includes('clearchoice')) return;

      let label = null;
      if (input.id) {
        try {
          label = queEl.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        } catch (e) {}
      }
      if (!label) {
        label = input.closest('label') || input.parentElement;
      }

      let rawText = '';
      let letter = '';
      let cleanText = '';

      if (label) {
        // Dans Moodle, la lettre (ex: "a. ", "b. ") est souvent dans <span class="answernumber">
        const numSpan = label.querySelector('.answernumber');
        if (numSpan) {
          letter = numSpan.innerText.replace(/[\.\s\)\:]/g, '').trim();
        }
        const labelClone = label.cloneNode(true);
        labelClone.querySelectorAll('.accesshide, script, style').forEach(el => el.remove());
        rawText = labelClone.innerText.trim();
      } else {
        rawText = (input.value || input.getAttribute('aria-label') || '').trim();
      }

      // Filtrer explicitement "Effacer mon choix" / "Clear my choice"
      if (/effacer mon choix|clear my choice/i.test(rawText)) return;

      if (!letter) {
        const match = rawText.match(/^([a-zA-Z0-9])[\.\-\)\:]\s*(.*)$/);
        if (match) {
          letter = match[1];
          cleanText = match[2].trim();
        } else {
          cleanText = rawText;
        }
      } else {
        cleanText = rawText.replace(new RegExp(`^${letter}[\\.\\-\\)\\:]\\s*`, 'i'), '').trim();
      }

      items.push({
        id: idx,
        element: input,
        clickableElement: label || input,
        letter: letter,
        text: cleanText || rawText,
        fullText: rawText,
        type: input.type
      });
    });

    return {
      questionNumber,
      questionContext,
      optionsList: items,
      rawBlockText: queEl.innerText.substring(0, 2000)
    };
  }

  /**
   * Pour les pages hors Moodle, trouve le conteneur racine le plus précis
   */
  function findGenericQCMContainer() {
    const inputs = document.querySelectorAll('input[type="radio"], input[type="checkbox"], [role="radio"], [role="checkbox"]');
    if (inputs.length === 0) return document.body;

    let container = inputs[0].closest('form, fieldset, [role="form"], [role="main"], article, .quiz-container, .question-container, main');
    if (!container) {
      container = inputs[0].parentElement;
      while (container && container !== document.body && container.querySelectorAll('input[type="radio"], input[type="checkbox"]').length < inputs.length) {
        container = container.parentElement;
      }
    }
    return container || document.body;
  }

  /**
   * Point d'entrée principal pour l'extraction chirurgicale
   */
  function extractQCMData() {
    const pageTitle = document.title || '';

    // 1. Détection chirurgicale pour Moodle (classe .que)
    const moodleQue = getActiveMoodleQuestion();
    if (moodleQue) {
      const moodleData = extractMoodleQuestion(moodleQue);
      return {
        pageTitle,
        questionNumber: moodleData.questionNumber,
        questionContext: moodleData.questionContext,
        optionsList: moodleData.optionsList.map(item => ({
          id: item.id,
          letter: item.letter,
          text: item.text,
          fullText: item.fullText,
          type: item.type
        })),
        // En Moodle : UNIQUEMENT le texte du bloc de question (.que), zéro ligne de menu navigation !
        pageText: moodleData.rawBlockText,
        isMoodle: true
      };
    }

    // 2. Détection générique avec conteneur racine isolé
    const container = findGenericQCMContainer();
    const visibleElements = getVisibleOptionElements();

    const optionsList = visibleElements.map((item, index) => ({
      id: index,
      letter: item.letter || '',
      text: item.text,
      fullText: item.fullText || item.text,
      type: item.type
    }));

    const questionContext = extractQuestionContext(container);

    return {
      pageTitle,
      questionContext,
      optionsList,
      pageText: container !== document.body ? container.innerText.substring(0, 2500) : document.body.innerText.substring(0, 2500)
    };
  }

  function extractQuestionContext(container = document.body) {
    const questionSelectors = [
      '.qtext',
      '.formulation',
      '.question-title',
      '.quiz-question-title',
      'div[role="listitem"] [role="heading"]',
      '.freebirdFormviewerComponentsQuestionBaseHeader',
      '.question_text',
      'fieldset legend',
      '.question'
    ];

    for (const sel of questionSelectors) {
      const el = container.querySelector(sel) || document.querySelector(sel);
      if (el && isElementVisible(el)) {
        const text = el.innerText?.trim();
        if (text && text.length > 5) {
          return text;
        }
      }
    }

    const paragraphs = Array.from(container.querySelectorAll('p, div, span'))
      .filter(el => isElementVisible(el) && el.innerText && el.innerText.length > 15 && el.innerText.length < 500)
      .slice(0, 5)
      .map(el => el.innerText.trim());

    return paragraphs.join('\n\n') || container.innerText.substring(0, 1500);
  }

  function getVisibleOptionElements() {
    // 1. Si Moodle, renvoyer les options chirurgicales directes
    const moodleQue = getActiveMoodleQuestion();
    if (moodleQue) {
      const moodleData = extractMoodleQuestion(moodleQue);
      if (moodleData && moodleData.optionsList.length > 0) {
        return moodleData.optionsList;
      }
    }

    // 2. Fallback générique dans le conteneur racine
    const items = [];
    const seenElements = new Set();
    const container = findGenericQCMContainer();

    const inputs = container.querySelectorAll('input[type="radio"], input[type="checkbox"]');
    inputs.forEach((input, index) => {
      if (!isElementVisible(input) && !isParentVisible(input)) return;
      if (input.name && input.name.includes('clearchoice')) return;

      const label = findLabelForInput(input);
      const text = (label ? label.innerText : (input.value || input.getAttribute('aria-label') || '')).trim();

      if (text && !/effacer mon choix|clear my choice/i.test(text)) {
        let letter = '';
        let clean = cleanOptionText(text);
        const match = text.match(/^([a-zA-Z0-9])[\.\-\)\:]\s*(.*)$/);
        if (match) {
          letter = match[1];
          clean = match[2].trim();
        }

        items.push({
          id: index,
          element: input,
          clickableElement: label || input,
          letter: letter,
          text: clean,
          fullText: text,
          type: input.type
        });
        seenElements.add(input);
        if (label) seenElements.add(label);
      }
    });

    const ariaRoles = container.querySelectorAll('[role="radio"], [role="checkbox"]');
    ariaRoles.forEach(el => {
      if (seenElements.has(el) || !isElementVisible(el)) return;
      const text = (el.innerText || el.getAttribute('aria-label') || '').trim();
      if (text && !/effacer mon choix|clear my choice/i.test(text)) {
        items.push({
          id: items.length,
          element: el,
          clickableElement: el,
          letter: '',
          text: cleanOptionText(text),
          fullText: text,
          type: el.getAttribute('role')
        });
        seenElements.add(el);
      }
    });

    return items;
  }

  function findLabelForInput(input) {
    const parentLabel = input.closest('label');
    if (parentLabel) return parentLabel;

    if (input.id) {
      try {
        const explicitLabel = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
        if (explicitLabel) return explicitLabel;
      } catch (e) {}
    }

    const wrapper = input.closest('.docssharedWizToggleLabeledContainer, .form-check, .custom-control, .answer, li');
    if (wrapper) return wrapper;

    let next = input.nextElementSibling;
    if (next && (next.tagName === 'LABEL' || next.tagName === 'SPAN' || next.tagName === 'DIV')) {
      return next;
    }

    return null;
  }

  /**
   * =============================================================
   * COCHAGE CHIRURGICAL ET NAVIGATION
   * =============================================================
   */
  function checkAnswers(aiAnswers) {
    if (!aiAnswers || aiAnswers.length === 0) {
      return { clickedCount: 0, details: [] };
    }

    const availableOptions = getVisibleOptionElements();
    let clickedCount = 0;
    const details = [];

    aiAnswers.forEach(answer => {
      const cleanTarget = normalizeText(answer);
      if (!cleanTarget) return;

      let bestMatch = null;
      let highestScore = 0;

      for (const opt of availableOptions) {
        const cleanOpt = normalizeText(opt.text);
        const cleanFull = normalizeText(opt.fullText || '');
        const cleanLetter = normalizeText(opt.letter || '');

        // 1. Correspondance directe par lettre (ex: Gemini renvoie "b", "b)", "b.")
        if (cleanLetter && (cleanTarget === cleanLetter || cleanTarget === cleanLetter + '.' || cleanTarget === cleanLetter + ')')) {
          bestMatch = opt;
          highestScore = 2.0;
          break;
        }

        // 2. Correspondance exacte sur le texte ou texte complet
        if (cleanOpt === cleanTarget || cleanFull === cleanTarget) {
          bestMatch = opt;
          highestScore = 1.5;
          break;
        }

        // 3. Inclusion / Similarité forte
        if (cleanOpt && (cleanOpt.includes(cleanTarget) || cleanTarget.includes(cleanOpt))) {
          const score = Math.min(cleanOpt.length, cleanTarget.length) / Math.max(cleanOpt.length, cleanTarget.length);
          if (score > highestScore && score >= 0.4) {
            highestScore = score;
            bestMatch = opt;
          }
        }
      }

      if (bestMatch) {
        triggerRealisticClick(bestMatch.clickableElement, bestMatch.element);
        highlightElement(bestMatch.clickableElement);
        clickedCount++;
        details.push({ target: answer, matched: bestMatch.text || bestMatch.letter });
      } else {
        const fallbackEl = findElementByDirectText(answer);
        if (fallbackEl) {
          triggerRealisticClick(fallbackEl);
          highlightElement(fallbackEl);
          clickedCount++;
          details.push({ target: answer, matched: fallbackEl.innerText });
        }
      }
    });

    return { clickedCount, details };
  }

  function triggerRealisticClick(el, explicitInput = null) {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });

    // 1. Déclencher les événements de souris/pointeur sur l'élément cliquable (label / wrapper)
    const events = ['pointerover', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'];
    events.forEach(eventName => {
      const event = new MouseEvent(eventName, {
        bubbles: true,
        cancelable: true,
        view: window
      });
      el.dispatchEvent(event);
    });

    // 2. Synchroniser directement l'input radio / checkbox pour forcer la prise en compte
    const input = explicitInput || (el.tagName === 'INPUT' ? el : el.querySelector('input'));
    if (input) {
      if (input.type === 'radio' || input.type === 'checkbox') {
        input.checked = true;
      }
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }

    // 3. Déclenchement natif direct du clic pour garantir la soumission des formulaires
    if (typeof el.click === 'function') {
      try {
        el.click();
      } catch (e) {}
    }
  }

  function highlightElement(el) {
    // Mode furtif : aucun style visible injecté
  }

  function findElementByDirectText(targetText) {
    const cleanTarget = normalizeText(targetText);
    // Uniquement dans le bloc des réponses pour ne JAMAIS risquer de cliquer un bouton précédent/suivant
    const elements = Array.from(document.querySelectorAll('.que .ablock label, .que .ablock span, .que .ablock div, .ablock label, .answer label, .answer span'));

    for (const el of elements) {
      if (!isElementVisible(el)) continue;
      // Exclure formellement tout bouton ou lien de navigation
      if (el.tagName === 'BUTTON' || el.tagName === 'A' || el.tagName === 'INPUT') continue;
      if (isForbiddenPreviousButton(el)) continue;

      if (el.children.length === 0 || el.tagName === 'LABEL') {
        const text = normalizeText(el.innerText);
        if (text && (text === cleanTarget || (text.includes(cleanTarget) && text.length < cleanTarget.length + 20))) {
          return el;
        }
      }
    }
    return null;
  }

  /**
   * Vérifie formellement si un élément est un bouton "Précédent" / "Previous" / "Retour"
   */
  function isForbiddenPreviousButton(el) {
    if (!el) return true;
    const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').toLowerCase().trim();
    const name = (el.getAttribute('name') || '').toLowerCase().trim();
    const id = (el.id || '').toLowerCase().trim();
    const cls = (el.className || '').toLowerCase().trim();

    // 1. Attributs name ou id explicites
    if (name === 'previous' || name.includes('prev')) return true;
    if (id === 'previous' || id.includes('prev')) return true;

    // 2. Classes CSS Moodle ou génériques
    if (cls.includes('mod_quiz-prev-nav') || cls.includes('prev-nav') || cls.includes('btn-prev')) return true;

    // 3. Texte ou valeur du bouton
    if (/pr[ée]c[ée]dent|previous|retour|back/i.test(text)) return true;

    // 4. Navigation externe au quiz (ex: barre RemUI activity-navigation, navbar)
    if (el.closest && (el.closest('.activity-navigation') || el.closest('nav') || el.closest('.navbar'))) {
      return true;
    }

    return false;
  }

  /**
   * Recherche chirurgicale du bouton "Suivant" (Moodle & général)
   */
  function findNextButton() {
    // 1. Priorité Moodle directe dans #responseform et .submitbtns
    const moodleNextSelectors = [
      '#responseform input[name="next"]',
      '#responseform button[name="next"]',
      'input.mod_quiz-next-nav',
      'button.mod_quiz-next-nav',
      '.submitbtns input[name="next"]',
      '.submitbtns button[name="next"]',
      '#responseform input[value*="suivante" i]',
      '#responseform input[value*="Suivant" i]',
      '.submitbtns input[value*="suivante" i]',
      '.submitbtns input[value*="Suivant" i]',
      '#responseform input[value*="Terminer" i]',
      '.submitbtns input[value*="Terminer" i]'
    ];

    for (const sel of moodleNextSelectors) {
      const candidates = document.querySelectorAll(sel);
      for (const btn of candidates) {
        if (!isElementVisible(btn)) continue;
        if (isForbiddenPreviousButton(btn)) continue; // Interdiction absolue du bouton précédent
        return btn;
      }
    }

    // 2. Recherche générale ciblée sur les formulaires
    const generalSelectors = [
      '#responseform input[type="submit"]',
      '#responseform button[type="submit"]',
      '.submitbtns input[type="submit"]',
      '.submitbtns button',
      'form input[type="submit"]',
      'form button[type="submit"]',
      'button[type="submit"]',
      'input[type="submit"]',
      'button'
    ];

    const targetPatterns = [
      /^(page suivante|question suivante|suivant|suivante|next|continuer|valider|terminer le test.*)$/i,
      /(page suivante|question suivante|suivant|suivante|continuer|valider|next|terminer)/i
    ];

    for (const pattern of targetPatterns) {
      for (const sel of generalSelectors) {
        const candidates = document.querySelectorAll(sel);
        for (const btn of candidates) {
          if (!isElementVisible(btn)) continue;
          if (isForbiddenPreviousButton(btn)) continue;

          const text = (btn.innerText || btn.value || btn.getAttribute('aria-label') || '').trim();
          if (pattern.test(text)) {
            return btn;
          }
        }
      }
    }

    return null;
  }

  function clickNextButton(delayMs = 1200) {
    return new Promise(resolve => {
      setTimeout(() => {
        const nextBtn = findNextButton();

        if (nextBtn) {
          const btnLabel = (nextBtn.innerText || nextBtn.value || '').trim();
          
          // Double sécurité absolue anti-retour arrière
          if (isForbiddenPreviousButton(nextBtn) || /pr[ée]c[ée]dent|previous/i.test(btnLabel)) {
            console.error('[QCM Solver] BLOCAGE DE SÉCURITÉ : Tentative de clic sur bouton précédent interceptée et annulée !', nextBtn);
            resolve(false);
            return;
          }

          console.log('[QCM Solver] Bouton "Suivant" identifié avec succès:', btnLabel, nextBtn);
          triggerRealisticClick(nextBtn);
          resolve(true);
        } else {
          console.log('[QCM Solver] Aucun bouton "Suivant" valide trouvé.');
          resolve(false);
        }
      }, delayMs);
    });
  }

  function cleanOptionText(str) {
    if (!str) return '';
    return str.replace(/^[\s\d\w][\.\-\)\:]\s*/, '').trim();
  }

  function normalizeText(str) {
    if (!str) return '';
    return str
      .toLowerCase()
      .replace(/[\n\r\t]+/g, ' ')
      .replace(/[\.,;:!\?'"«»\(\)\[\]]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function isElementVisible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      style.visibility !== 'hidden' &&
      style.display !== 'none' &&
      style.opacity !== '0'
    );
  }

  function isParentVisible(el) {
    const parent = el.parentElement;
    return parent ? isElementVisible(parent) : false;
  }
})();
