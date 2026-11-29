// src/content/extractor-moodle.js - Extraction chirurgicale pour Moodle (.que)

/**
 * Détecte et renvoie la question Moodle active (élément .que)
 * → Priorité à la première question sans réponse cochée
 */
function getActiveMoodleQuestion() {
  const allQue = document.querySelectorAll('.que');
  if (allQue.length === 0) return null;
  if (allQue.length === 1) return allQue[0];

  for (const que of allQue) {
    const checked = que.querySelector('input[type="radio"]:checked, input[type="checkbox"]:checked');
    if (!checked) return que;
  }
  return allQue[0];
}

/**
 * Vérifie s'il reste d'autres questions Moodle non répondues sur la page courante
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
 * Retourne: { questionNumber, questionContext, optionsList, rawBlockText }
 * optionsList: tableau d'objets { id, element, clickableElement, letter, text, fullText, type }
 */
function extractMoodleQuestion(queEl) {
  if (!queEl) return null;

  // 1. Numéro / intitulé
  const noEl = queEl.querySelector('.info .no, .info .qno');
  const questionNumber = noEl ? noEl.innerText.trim() : '';

  // 2. Énoncé exact
  const qtextEl = queEl.querySelector('.formulation .qtext, .qtext');
  let questionContext = '';
  if (qtextEl) {
    const clone = qtextEl.cloneNode(true);
    clone.querySelectorAll('.accesshide, script, style').forEach(el => el.remove());
    questionContext = clone.innerText.trim();
  }

  // 3. Options de réponses
  const items = [];
  const inputs = queEl.querySelectorAll(
    '.ablock input[type="radio"], .ablock input[type="checkbox"], .answer input[type="radio"], .answer input[type="checkbox"]'
  );

  inputs.forEach((input, idx) => {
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
      const numSpan = label.querySelector('.answernumber');
      if (numSpan) {
        letter = numSpan.innerText.replace(/[.\s):]/g, '').trim();
      }
      const labelClone = label.cloneNode(true);
      labelClone.querySelectorAll('.accesshide, script, style').forEach(el => el.remove());
      rawText = labelClone.innerText.trim();
    } else {
      rawText = (input.value || input.getAttribute('aria-label') || '').trim();
    }

    if (/effacer mon choix|clear my choice/i.test(rawText)) return;

    if (!letter) {
      const match = rawText.match(/^([a-zA-Z0-9])[.\-):]\s*(.*)$/);
      if (match) {
        letter = match[1];
        cleanText = match[2].trim();
      } else {
        cleanText = rawText;
      }
    } else {
      cleanText = rawText.replace(new RegExp(`^${letter}[.\\-)::]\\s*`, 'i'), '').trim();
    }

    items.push({
      id: idx,
      element: input,
      clickableElement: label || input,
      letter,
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
