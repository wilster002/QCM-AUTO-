// Script de diagnostic — node test_key.js <TA_CLE>
const key = process.argv[2];
if (!key) { console.error("Usage: node test_key.js <API_KEY>"); process.exit(1); }

const MODELS_TO_TRY = [
  'gemini-3.8-flash',
  'gemini-2.0-flash',
  'gemini-2.0-flash-lite',
  'gemini-1.5-flash',
  'gemini-1.5-flash-8b',
  'gemini-2.5-flash',
  'gemini-pro'
];

async function testModel(model) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: "1+1=?" }] }], generationConfig: { maxOutputTokens: 4 } })
    });
    const data = await res.json();
    if (res.ok) {
      console.log(`✅ ${model} → OK`);
      return true;
    } else {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      console.log(`❌ ${model} → ${msg.substring(0, 100)}`);
      return false;
    }
  } catch (e) {
    console.log(`💥 ${model} → ${e.message}`);
    return false;
  }
}

async function listModels() {
  const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`;
  try {
    const res = await fetch(url, { headers: { 'x-goog-api-key': key } });
    const data = await res.json();
    if (res.ok && data.models) {
      console.log('\n--- Modèles listés par l\'API ---');
      data.models
        .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
        .forEach(m => console.log(' •', m.name));
    } else {
      console.log('Liste modèles échouée:', data?.error?.message);
    }
  } catch(e) { console.log('Liste modèles erreur:', e.message); }
}

(async () => {
  console.log(`\nTest de la clé: ${key.substring(0,12)}...\n`);
  await listModels();
  console.log('\n--- Test direct de chaque modèle ---');
  for (const m of MODELS_TO_TRY) await testModel(m);
})();
