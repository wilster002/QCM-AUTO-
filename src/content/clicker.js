// src/content/clicker.js - Cochage des réponses et navigation entre questions

/**
 * Clique de manière réaliste sur un élément (label ou input radio/checkbox ou bouton de navigation).
 * Évite rigoureusement tout double-clic sur les boutons de navigation.
 */
function triggerRealisticClick(el, explicitInput = null) {
  if (!el) return;

  el.scrollIntoView({ behavior: 'smooth', block: 'center' });

  const isButton = el.tagName === 'BUTTON' || (el.tagName === 'INPUT' && (el.type === 'submit' || el.type === 'button'));

  if (isButton) {
    // Pour les boutons (ex: "Page suivante") : hover + pointerdown + click natif unique
    ['pointerover', 'mouseover', 'pointerdown', 'mousedown'].forEach(eventName => {
      el.dispatchEvent(new MouseEvent(eventName, { bubbles: true, cancelable: true, view: window }));
    });
    // Un seul clic natif (déclenche onclick et submit sans doublon)
    if (typeof el.click === 'function') {
      try { el.click(); } catch (e) {}
    } else {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    }
    return;
  }

  // Pour les options QCM (label / wrapper) :
  ['pointerover', 'mouseover', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(eventName => {
    el.dispatchEvent(new MouseEvent(eventName, { bubbles: true, cancelable: true, view: window }));
  });

  // Résoudre l'input réel (radio ou checkbox)
  const input = explicitInput || (el.tagName === 'INPUT' ? el : el.querySelector('input[type="radio"], input[type="checkbox"]'));

  if (input && (input.type === 'radio' || input.type === 'checkbox')) {
    input.checked = true;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    try { input.click(); } catch (e) {}
  }
}

function findElementByDirectText(targetText) {
  const cleanTarget = normalizeText(targetText);
  const elements = Array.from(document.querySelectorAll(
    '.que .ablock label, .que .ablock span, .que .ablock div, .ablock label, .answer label, .answer span'
  ));

  for (const el of elements) {
    if (!isElementVisible(el)) continue;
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
 * Trouve et coche les bonnes réponses dans le DOM
 */
function checkAnswers(aiAnswers) {
  if (!aiAnswers || aiAnswers.length === 0) {
    return { clickedCount: 0, details: [] };
  }

  const availableOptions = getVisibleOptionElements();
  console.log(`[QCM Solver] checkAnswers: ${aiAnswers.length} réponse(s) IA, ${availableOptions.length} option(s) disponible(s)`);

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

      // 1. Correspondance par lettre (ex: "b", "b)", "b.")
      if (cleanLetter && (cleanTarget === cleanLetter || cleanTarget === cleanLetter + '.' || cleanTarget === cleanLetter + ')')) {
        bestMatch = opt;
        highestScore = 2.0;
        break;
      }

      // 2. Correspondance exacte sur texte
      if (cleanOpt === cleanTarget || cleanFull === cleanTarget) {
        bestMatch = opt;
        highestScore = 1.5;
        break;
      }

      // 3. Inclusion / Similarité forte (seuil 0.4)
      if (cleanOpt && (cleanOpt.includes(cleanTarget) || cleanTarget.includes(cleanOpt))) {
        const score = Math.min(cleanOpt.length, cleanTarget.length) / Math.max(cleanOpt.length, cleanTarget.length);
        if (score > highestScore && score >= 0.4) {
          highestScore = score;
          bestMatch = opt;
        }
      }
    }

    if (bestMatch) {
      console.log(`[QCM Solver] Match trouvé: "${answer}" → "${bestMatch.text}" (lettre: ${bestMatch.letter})`);
      triggerRealisticClick(bestMatch.clickableElement, bestMatch.element);
      clickedCount++;
      details.push({ target: answer, matched: bestMatch.text || bestMatch.letter });
    } else {
      const fallbackEl = findElementByDirectText(answer);
      if (fallbackEl) {
        console.log(`[QCM Solver] Fallback text match: "${answer}"`);
        triggerRealisticClick(fallbackEl);
        clickedCount++;
        details.push({ target: answer, matched: fallbackEl.innerText });
      } else {
        console.warn(`[QCM Solver] Aucun match pour: "${answer}"`);
      }
    }
  });

  return { clickedCount, details };
}

/**
 * Recherche chirurgicale du bouton "Suivant" (Moodle & général)
 */
function findNextButton() {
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
      if (isForbiddenPreviousButton(btn)) continue;
      return btn;
    }
  }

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
        if (pattern.test(text)) return btn;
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

        if (isForbiddenPreviousButton(nextBtn) || /pr[ée]c[ée]dent|previous/i.test(btnLabel)) {
          console.error('[QCM Solver] BLOCAGE SÉCURITÉ: Tentative de clic sur bouton précédent interceptée !', nextBtn);
          resolve(false);
          return;
        }

        console.log('[QCM Solver] Bouton "Suivant" identifié:', btnLabel, nextBtn);
        triggerRealisticClick(nextBtn);
        resolve(true);
      } else {
        console.log('[QCM Solver] Aucun bouton "Suivant" valide trouvé.');
        resolve(false);
      }
    }, delayMs);
  });
}
