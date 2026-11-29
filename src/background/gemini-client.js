// src/background/gemini-client.js - Client HTTP universel Gemini API (compatible AIzaSy... et AQ...)

/**
 * Client HTTP universel pour Google Gemini API.
 * Évite l'erreur "Multiple authentication credentials received" (400).
 * Méthode prioritaire: en-tête x-goog-api-key.
 * Fallback: paramètre URL ?key= si 401.
 */
async function callGeminiApi(path, cleanKey, fetchOptions = {}) {
  const base = 'https://generativelanguage.googleapis.com/v1beta';
  const cleanKeyTrimmed = cleanKey.trim();

  const headersWithAuth = {
    'Content-Type': 'application/json',
    'x-goog-api-key': cleanKeyTrimmed,
    ...(fetchOptions.headers || {})
  };

  const urlWithoutParam = `${base}/${path}`;
  let res;
  try {
    res = await fetch(urlWithoutParam, {
      ...fetchOptions,
      headers: headersWithAuth
    });
  } catch (err) {
    throw err;
  }

  // Fallback: si refusé pour problème d'auth, tenter via paramètre URL uniquement
  if (res.status === 401 || res.status === 400) {
    try {
      const errClone = await res.clone().json().catch(() => ({}));
      const errMsg = (errClone?.error?.message || '').toLowerCase();
      if (errMsg.includes('multiple authentication') || errMsg.includes('api_key_invalid') || res.status === 401) {
        const headersNoAuth = { ...(fetchOptions.headers || {}), 'Content-Type': 'application/json' };
        const sep = path.includes('?') ? '&' : '?';
        const urlWithParam = `${base}/${path}${sep}key=${encodeURIComponent(cleanKeyTrimmed)}`;
        const retryRes = await fetch(urlWithParam, {
          ...fetchOptions,
          headers: headersNoAuth
        });
        if (retryRes.ok) return retryRes;
        // Retourner la réponse de fallback même si pas ok (pour analyse d'erreur)
        return retryRes;
      }
    } catch (e) {}
  }

  return res;
}

/**
 * Exécute une requête generateContent Gemini sur un modèle donné.
 * Lance une exception claire si la réponse est invalide.
 */
async function executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys = false) {
  const cleanKey = apiKey.trim();

  const promptText = `Tu es un assistant expert pour résoudre des QCM et formulaires à choix multiples en ligne.
Voici les données extraites de la page web actuelle :

Titre de la page : ${qcmData.pageTitle || 'Non spécifié'}

Texte de la question et contexte :
"""
${qcmData.questionContext || qcmData.pageText}
"""

Options / Choix possibles détectés dans la page :
${JSON.stringify(qcmData.optionsList, null, 2)}

INSTRUCTIONS STRICTES :
1. Analyse minutieusement la question et les options fournies.
2. Identifie la ou les BONNES réponses.
3. Pour chaque bonne réponse, renvoie soit le texte exact (champ "text" ou champ "fullText"), soit la lettre correspondante (champ "letter") telle qu'elle figure dans les options détectées.
4. Si aucune option spécifique n'est listée mais que le texte brut contient des choix, renvoie la phrase exacte de la bonne réponse.
5. Renvoie UNIQUEMENT un objet JSON valide conforme au schéma suivant :
{
  "answers": ["Texte exact de la bonne réponse 1", "Texte exact de la bonne réponse 2 (si choix multiple)"],
  "explanation": "Explication courte en une phrase"
}`;

  const isThinkingSupported = model.includes('thinking');
  const genConfig = {
    responseMimeType: "application/json",
    temperature: 0.1,
    maxOutputTokens: 200
  };
  if (isThinkingSupported) {
    genConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  const requestBody = {
    contents: [{ parts: [{ text: promptText }] }],
    generationConfig: genConfig
  };

  const ctrl = new AbortController();
  const tid = setTimeout(() => ctrl.abort(), 4500);

  let response;
  try {
    response = await callGeminiApi(
      `models/${encodeURIComponent(model)}:generateContent`,
      cleanKey,
      { method: 'POST', signal: ctrl.signal, body: JSON.stringify(requestBody) }
    );
  } catch (e) {
    clearTimeout(tid);
    if (e.name === 'AbortError') throw new Error('Timeout réseau (>4.5s)');
    throw e;
  }
  clearTimeout(tid);

  // Gestion quota 429
  if (response.status === 429) {
    if (hasMultipleKeys) {
      throw new Error('RATE_LIMIT: Quota 429 atteint sur cette clé.');
    }
    await new Promise(r => setTimeout(r, 2000));
    const ctrl2 = new AbortController();
    const tid2 = setTimeout(() => ctrl2.abort(), 4500);
    try {
      response = await callGeminiApi(
        `models/${encodeURIComponent(model)}:generateContent`,
        cleanKey,
        { method: 'POST', signal: ctrl2.signal, body: JSON.stringify(requestBody) }
      );
    } catch (e) {
      clearTimeout(tid2);
      if (e.name === 'AbortError') throw new Error('Timeout réseau retry (>4.5s)');
      throw e;
    }
    clearTimeout(tid2);
  }

  if (!response.ok) {
    const errText = await response.text();
    let msg = `HTTP ${response.status}`;
    try { msg = JSON.parse(errText)?.error?.message || msg; } catch (e) {}
    console.error(`[Gemini] Erreur sur modèle ${model}: ${msg}`);
    throw new Error(`[${model}] ${msg}`);
  }

  const data = await response.json();
  const candidateText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!candidateText) throw new Error('Aucune réponse générée par le modèle.');

  let parsed;
  try {
    parsed = JSON.parse(candidateText);
  } catch (e) {
    parsed = JSON.parse(candidateText.replace(/```json/g, '').replace(/```/g, '').trim());
  }

  if (!parsed || !Array.isArray(parsed.answers) || parsed.answers.length === 0) {
    throw new Error("Format JSON de réponse invalide ou liste 'answers' vide.");
  }

  return parsed;
}

/**
 * Appel ultra-rapide avec priorité directe Flash (sans requête réseau préalable inutile)
 */
async function callGeminiWithFastFallback(apiKey, requestedModel, qcmData, hasMultipleKeys = false) {
  let modelsToTry = [];

  // 1. Meilleur modèle mémorisé pour cette clé → le tenter en premier
  const knownBest = bestModelPerKey.get(apiKey);
  if (knownBest && (requestedModel === 'auto' || !requestedModel)) {
    modelsToTry.push(knownBest);
  }

  if (requestedModel && requestedModel !== 'auto' && requestedModel !== 'custom') {
    if (!modelsToTry.includes(requestedModel)) modelsToTry.push(requestedModel);
  }

  for (const m of FALLBACK_MODELS) {
    if (!modelsToTry.includes(m)) modelsToTry.push(m);
  }

  const cached = modelsCache.get(apiKey);
  if (cached) {
    for (const m of cached) {
      if (!modelsToTry.includes(m)) modelsToTry.push(m);
    }
  }

  let lastError = null;
  for (const model of modelsToTry) {
    try {
      const parsed = await executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys);
      return { parsed, modelUsed: model };
    } catch (err) {
      lastError = err;
      const msg = err.message.toLowerCase();

      if (msg.includes('api_key_invalid') || msg.includes('permission_denied') || msg.includes('clé invalide')) {
        throw new Error('Clé API invalide.');
      }
      if (err.message.includes('RATE_LIMIT') && hasMultipleKeys) {
        throw err;
      }
      if (msg.includes('high demand') || msg.includes('overloaded') || msg.includes('503')) {
        if (hasMultipleKeys) {
          console.warn(`[Gemini] Surcharge serveur sur ${model}, bascule immédiate vers la clé suivante...`);
          throw err;
        }
        console.warn(`[Gemini] Surcharge sur ${model}, pause 500ms avant prochain modèle...`);
        await new Promise(r => setTimeout(r, 500));
      }
    }
  }

  // En dernier recours, interroger l'API pour des modèles frais
  try {
    const live = await fetchAndCacheModels(apiKey);
    for (const model of live) {
      if (!modelsToTry.includes(model)) {
        try {
          const parsed = await executeGeminiRequest(apiKey, model, qcmData, hasMultipleKeys);
          return { parsed, modelUsed: model };
        } catch (e) {
          lastError = e;
        }
      }
    }
  } catch (e) {}

  throw new Error(`Modèles épuisés pour cette clé: ${lastError?.message || ''}`);
}

/**
 * Moteur Multi-Clés Haute Performance avec Round-Robin et Mesure de Latence
 */
async function handleGeminiResolution(qcmData, preferredModel) {
  const stored = await chrome.storage.local.get([
    'geminiApiKeys', 'geminiApiKey', 'selectedModel', 'customModel', 'activeKeyIndex'
  ]);

  let keys = [];
  if (Array.isArray(stored.geminiApiKeys) && stored.geminiApiKeys.length > 0) {
    keys = stored.geminiApiKeys.map(k => k.trim()).filter(Boolean);
  } else if (stored.geminiApiKey) {
    keys = stored.geminiApiKey.split(/[\n,;]+/).map(k => k.trim()).filter(Boolean);
  }

  if (keys.length === 0) {
    throw new Error('Aucune clé API Gemini renseignée.');
  }

  let model = preferredModel || stored.selectedModel || 'auto';
  if (model === 'custom' && stored.customModel) {
    model = stored.customModel;
  }

  const startIndex = (stored.activeKeyIndex || 0) % keys.length;
  let lastError = null;

  for (let i = 0; i < keys.length; i++) {
    const keyIdx = (startIndex + i) % keys.length;
    const apiKey = keys[keyIdx];
    const tStart = performance.now();

    try {
      const result = await callGeminiWithFastFallback(apiKey, model, qcmData, keys.length > 1);
      const latencyMs = Math.round(performance.now() - tStart);

      console.log(`%c[PERF ✓] Clé #${keyIdx + 1}/${keys.length} | Modèle: ${result.modelUsed} | Latence: ${latencyMs}ms`, 'color: #10b981; font-weight: bold;');

      bestModelPerKey.set(apiKey, result.modelUsed);

      const nextIndex = (keyIdx + 1) % keys.length;
      await chrome.storage.local.set({
        activeKeyIndex: nextIndex,
        currentKeyUsed: keyIdx + 1,
        lastLatencyMs: latencyMs,
        lastModelUsed: result.modelUsed
      });

      return result.parsed;
    } catch (err) {
      const failTime = Math.round(performance.now() - tStart);
      console.warn(`%c[PERF ✗] Clé #${keyIdx + 1} (${failTime}ms): ${err.message}`, 'color: #ef4444;');
      lastError = err;
    }
  }

  throw new Error(`Toutes les clés API ont échoué (${keys.length} clé(s)). ${lastError?.message || ''}`);
}
