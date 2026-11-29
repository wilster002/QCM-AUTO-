// src/background/model-manager.js - Gestion du pool de modèles Gemini

var FALLBACK_MODELS = [
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemini-flash-lite-latest',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.6-flash',
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite'
];

// Cache des modèles par clé (élimine les requêtes HTTP superflues)
var modelsCache = new Map();
// Mémorise le meilleur modèle par clé pour réponse ultra-rapide
var bestModelPerKey = new Map();

function scoreModelForSpeed(name) {
  if (!name) return 0;
  const n = name.toLowerCase().replace(/^models\//, '');
  if (n.includes('pro') || n.includes('tts') || n.includes('image') || n.includes('deep-research') || n.includes('antigravity') || n.includes('robotics') || n.includes('lyria')) return -100;
  if (n.includes('thinking')) return -70;
  if (n.includes('preview')) return -30;
  if (n.includes('gemma')) return -20;

  if (n === 'gemini-3.8-flash') return 100;
  if (n === 'gemini-flash-latest') return 98;
  if (n === 'gemini-flash-lite-latest') return 96;
  if (n === 'gemini-3.5-flash-lite') return 94;
  if (n === 'gemini-3.5-flash') return 92;
  if (n === 'gemini-3.6-flash') return 90;
  if (n === 'gemini-2.5-flash-lite') return 88;
  if (n === 'gemini-2.5-flash') return 85;
  if (n === 'gemini-4-hydrogen') return 80;
  if (n.includes('flash-lite')) return 75;
  if (n.includes('flash')) return 70;
  return 10;
}

async function fetchAndCacheModels(apiKey) {
  if (modelsCache.has(apiKey)) return modelsCache.get(apiKey);
  try {
    const cleanKey = apiKey.trim();
    const res = await callGeminiApi('models', cleanKey);
    if (!res.ok) return [];
    const data = await res.json();
    if (!data.models || !Array.isArray(data.models)) return [];

    const list = data.models
      .filter(m => m.supportedGenerationMethods && m.supportedGenerationMethods.includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .sort((a, b) => scoreModelForSpeed(b) - scoreModelForSpeed(a));

    modelsCache.set(apiKey, list);
    return list;
  } catch (e) {
    return [];
  }
}
