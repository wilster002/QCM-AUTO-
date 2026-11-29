// src/content/extractor-generic.js - Extraction générique pour pages hors Moodle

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

function getVisibleOptionElements() {
  // Priorité Moodle
  const moodleQue = getActiveMoodleQuestion();
  if (moodleQue) {
    const moodleData = extractMoodleQuestion(moodleQue);
    if (moodleData && moodleData.optionsList.length > 0) {
      return moodleData.optionsList;
    }
  }

  // Fallback générique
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
      const match = text.match(/^([a-zA-Z0-9])[.\-):]\s*(.*)$/);
      if (match) {
        letter = match[1];
        clean = match[2].trim();
      }

      items.push({
        id: index,
        element: input,
        clickableElement: label || input,
        letter,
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

function extractQuestionContext(container = document.body) {
  const questionSelectors = [
    '.qtext', '.formulation', '.question-title', '.quiz-question-title',
    'div[role="listitem"] [role="heading"]',
    '.freebirdFormviewerComponentsQuestionBaseHeader',
    '.question_text', 'fieldset legend', '.question'
  ];

  for (const sel of questionSelectors) {
    const el = container.querySelector(sel) || document.querySelector(sel);
    if (el && isElementVisible(el)) {
      const text = el.innerText?.trim();
      if (text && text.length > 5) return text;
    }
  }

  const paragraphs = Array.from(container.querySelectorAll('p, div, span'))
    .filter(el => isElementVisible(el) && el.innerText && el.innerText.length > 15 && el.innerText.length < 500)
    .slice(0, 5)
    .map(el => el.innerText.trim());

  return paragraphs.join('\n\n') || container.innerText.substring(0, 1500);
}

/**
 * Point d'entrée principal pour l'extraction — Moodle en priorité, générique en fallback
 */
function extractQCMData() {
  const pageTitle = document.title || '';

  // 1. Moodle chirurgical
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
      pageText: moodleData.rawBlockText,
      isMoodle: true
    };
  }

  // 2. Générique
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
    pageText: container !== document.body
      ? container.innerText.substring(0, 2500)
      : document.body.innerText.substring(0, 2500)
  };
}
