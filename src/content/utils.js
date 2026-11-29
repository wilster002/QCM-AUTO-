// src/content/utils.js - Utilitaires partagés du content script

function normalizeText(str) {
  if (!str) return '';
  return str
    .toLowerCase()
    .replace(/[\n\r\t]+/g, ' ')
    .replace(/[.,;:!?'"«»()\[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanOptionText(str) {
  if (!str) return '';
  return str.replace(/^[\s\d\w][.\-):]\s*/, '').trim();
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

/**
 * Vérifie formellement si un élément est un bouton "Précédent" / "Previous" / "Retour"
 * → Interdit absolu de cliquer ce type de bouton
 */
function isForbiddenPreviousButton(el) {
  if (!el) return true;
  const text = (el.innerText || el.value || el.getAttribute('aria-label') || '').toLowerCase().trim();
  const name = (el.getAttribute('name') || '').toLowerCase().trim();
  const id = (el.id || '').toLowerCase().trim();
  const cls = (el.className || '').toLowerCase().trim();

  if (name === 'previous' || name.includes('prev')) return true;
  if (id === 'previous' || id.includes('prev')) return true;
  if (cls.includes('mod_quiz-prev-nav') || cls.includes('prev-nav') || cls.includes('btn-prev')) return true;
  if (/pr[ée]c[ée]dent|previous|retour|back/i.test(text)) return true;
  if (el.closest && (el.closest('.activity-navigation') || el.closest('nav') || el.closest('.navbar'))) {
    return true;
  }
  return false;
}
