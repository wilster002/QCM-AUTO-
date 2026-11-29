// src/background/benchmark.js - Outil de benchmark/test de performance des clés API

async function benchmarkAllKeys(keysList) {
  if (!Array.isArray(keysList) || keysList.length === 0) {
    throw new Error('Aucune clé fournie pour le test.');
  }

  const BENCH_MODELS = [...FALLBACK_MODELS];
  const TIMEOUT_MS = 10000;
  const MAX_RETRIES = 2;
  const report = [];

  for (let i = 0; i < keysList.length; i++) {
    const key = keysList[i].trim();
    if (!key) continue;

    const t0 = performance.now();
    let lastError = null;
    let success = false;

    for (const testModel of BENCH_MODELS) {
      for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
        if (attempt > 0) await new Promise(r => setTimeout(r, 1000));

        try {
          const ctrl = new AbortController();
          const tid = setTimeout(() => ctrl.abort(), 4500);

          const genRes = await callGeminiApi(
            `models/${encodeURIComponent(testModel)}:generateContent`,
            key,
            {
              method: 'POST',
              signal: ctrl.signal,
              body: JSON.stringify({
                contents: [{ parts: [{ text: '1+1=?' }] }],
                generationConfig: { maxOutputTokens: 4 }
              })
            }
          );
          clearTimeout(tid);

          const latency = Math.round(performance.now() - t0);

          if (genRes.ok) {
            report.push({ index: i + 1, status: 'ok', latency, keySnippet: key.substring(0, 10) + '...', model: testModel });
            success = true;
            break;
          }

          const errJson = await genRes.json().catch(() => ({}));
          let msg = errJson?.error?.message || `HTTP ${genRes.status}`;
          const msgLow = msg.toLowerCase();

          if (msgLow.includes('api key not valid') || msgLow.includes('api_key_invalid') || msgLow.includes('permission_denied')) {
            report.push({ index: i + 1, status: 'error', error: 'Clé invalide ou refusée.', latency, keySnippet: key.substring(0, 10) + '...' });
            success = true;
            break;
          }
          if (msgLow.includes('no longer available') || msgLow.includes('not found') || genRes.status === 404) {
            lastError = `${testModel} indisponible`;
            break;
          }
          if (msgLow.includes('high demand') || msgLow.includes('overloaded') || genRes.status === 503) {
            lastError = `Serveur surchargé (${testModel})`;
            continue;
          }

          if (msg.length > 90) msg = msg.substring(0, 90) + '…';
          lastError = msg;
          break;

        } catch (err) {
          lastError = err.message;
          break;
        }
      }

      if (success) break;
    }

    if (!success) {
      const latency = Math.round(performance.now() - t0);
      report.push({ index: i + 1, status: 'error', error: lastError || 'Échec inconnu.', latency, keySnippet: key.substring(0, 10) + '...' });
    }
  }

  return report;
}
