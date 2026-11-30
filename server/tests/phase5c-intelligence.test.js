const assert = require('node:assert/strict');
const { once } = require('node:events');
const test = require('node:test');
const { createApp } = require('../src/app');
const { openDatabase } = require('../src/db/connection');
const { migrateDatabase } = require('../src/db/migrate');
const { GeminiProvider } = require('../src/intelligence/providers/gemini.provider');
const { BrowserSpeechAdapter } = require('../src/speech/browser-speech.adapter');

const quietLogger = { info() {}, warn() {}, error() {} };

function validResult(transcript) {
  return {
    incidentSummary: transcript,
    hazardEvidence: ['oil leakage'],
    location: null,
    equipmentAsset: null,
    affectedPeople: null,
    immediateAction: null,
    missingInformation: ['Specific location'],
    categorySuggestions: [{ code: 'OIL_LEAKAGE', rationale: 'Oil leakage is stated.' }],
    suggestedRisk: {
      severity: 'Medium',
      likelihood: 'Possible',
      evidence: ['Oil leakage is stated.'],
      confidence: 0.6,
      uncertainty: ['Extent of the leak is not stated.'],
    },
    clarificationQuestions: ['Where exactly did this occur?'],
  };
}

async function createApi(t, options = {}) {
  const database = openDatabase(':memory:');
  migrateDatabase(database);
  const app = createApp({
    database,
    corsOrigins: [],
    logger: quietLogger,
    languageDetector: options.languageDetector,
    intelligenceConfig: { maxRetries: 0, ...options.intelligenceConfig },
    intelligenceProvider: options.provider,
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    database.close();
    return new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });
  return {
    database,
    url: `http://127.0.0.1:${server.address().port}/api/intelligence/incident-understanding`,
    apiBase: `http://127.0.0.1:${server.address().port}/api`,
  };
}

async function requestUnderstanding(url, body) {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

test('understands English, Hindi, and Marathi without modifying the original transcript', async (t) => {
  const examples = [
    ['English', '  Oil is leaking near Machine 5.\n'],
    ['Hindi', 'मशीन 5 के पास तेल का रिसाव हो रहा है।'],
    ['Marathi', 'यंत्र ५ जवळ तेलाची गळती होत आहे.'],
  ];

  for (const [language, originalTranscript] of examples) {
    const provider = {
      isConfigured: () => true,
      generate: async ({ transcript, language: sentLanguage, categories }) => {
        assert.equal(transcript, originalTranscript);
        const expectedLanguage = { English: 'en', Hindi: 'hi', Marathi: 'mr' }[language];
        assert.equal(sentLanguage, expectedLanguage);
        assert.ok(categories.some(({ code }) => code === 'OIL_LEAKAGE'));
        return JSON.stringify(validResult(transcript));
      },
    };
    const { url, database } = await createApi(t, { provider });
    const response = await requestUnderstanding(url, { originalTranscript, language });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.originalTranscript, originalTranscript);
    assert.equal(body.data.language, language);
    assert.equal(body.data.provider, 'gemini');
    assert.equal(body.data.humanReviewRequired, true);
    assert.match(body.data.emergencyNotice, /workplace emergency procedure/);
    assert.equal(Object.hasOwn(body.data, 'approvedRisk'), false);
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM incidents').get().count, 0);
  }
});

test('propagates validated AI metadata and stores translation provenance safely', async (t) => {
  const originalTranscript = '  मशीन 5 के पास तेल रिसाव हुआ।  ';
  const provider = {
    isConfigured: () => true,
    generate: async ({ transcript }) => JSON.stringify({
      ...validResult(transcript),
      incidentSummary: 'Machine 5 has an oil leak.',
      normalizedSummary: 'Oil leak reported near Machine 5.',
      translations: [{
        languageCode: 'en',
        translatedText: 'Oil leak reported near Machine 5.',
      }],
    }),
  };
  const { url, apiBase, database } = await createApi(t, { provider });
  let response = await requestUnderstanding(url, {
    originalTranscript,
    displayLanguage: 'hi',
    detectedLanguage: 'hi',
    detectedLanguageConfidence: 0.91,
    detectedLanguageStrategy: 'mock-provider',
    languageDetectionStatus: 'detected',
  });
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.originalTranscript, originalTranscript);
  assert.equal(body.data.detectedLanguage, 'hi');
  assert.equal(body.data.normalizedSummaryStatus, 'generated');

  response = await fetch(`${apiBase}/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalTranscript,
      displayLanguage: 'hi',
      detectedLanguage: body.data.detectedLanguage,
      detectedLanguageConfidence: body.data.detectedLanguageConfidence,
      detectedLanguageStrategy: body.data.detectedLanguageStrategy,
      languageDetectionStatus: body.data.languageDetectionStatus,
      normalizedSummary: body.data.normalizedSummary,
      translations: body.data.translations,
      suggestedRisk: body.data.suggestedRisk,
      anonymous: true,
    }),
  });
  body = await response.json();
  assert.equal(response.status, 201);

  const stored = database.prepare(`
    SELECT original_transcript, display_language, detected_language,
           detected_language_confidence, detected_language_strategy,
           language_detection_status, normalized_summary,
           normalized_summary_status, normalized_summary_provider,
           suggested_risk, suggested_likelihood,
           suggested_risk_confidence, suggested_risk_evidence,
           suggested_risk_uncertainty, approved_risk,
           human_verification_status, status
    FROM incidents WHERE id = ?
  `).get(body.data.id);
  assert.equal(stored.original_transcript, originalTranscript);
  assert.equal(stored.display_language, 'hi');
  assert.equal(stored.detected_language, 'hi');
  assert.equal(stored.detected_language_confidence, 0.91);
  assert.equal(stored.detected_language_strategy, 'mock-provider');
  assert.equal(stored.language_detection_status, 'detected');
  assert.equal(stored.normalized_summary, 'Oil leak reported near Machine 5.');
  assert.equal(stored.normalized_summary_status, 'unverified');
  assert.equal(stored.normalized_summary_provider, 'unverified-client-submission');
  assert.equal(stored.suggested_risk, 'Medium');
  assert.equal(stored.suggested_likelihood, 'Possible');
  assert.equal(stored.suggested_risk_confidence, 0.6);
  assert.deepEqual(JSON.parse(stored.suggested_risk_evidence), ['Oil leakage is stated.']);
  assert.deepEqual(
    JSON.parse(stored.suggested_risk_uncertainty),
    ['Extent of the leak is not stated.'],
  );
  assert.equal(stored.approved_risk, null);
  assert.equal(stored.human_verification_status, 'Pending');
  assert.equal(stored.status, 'New');

  const translation = database.prepare(`
    SELECT provider, status, source_language, target_language
    FROM incident_translations LIMIT 1
  `).get();
  assert.equal(translation.provider, 'unverified-client-submission');
  assert.equal(translation.status, 'unverified');
  assert.equal(translation.source_language, 'hi');
  assert.equal(translation.target_language, 'en');
});

test('fallback recognizes hazard evidence and asks localized clarification questions', async (t) => {
  const examples = [
    ['English', 'Oil leakage'],
    ['Hindi', 'तेल का रिसाव'],
    ['Marathi', 'तेलाची गळती'],
  ];

  for (const [language, originalTranscript] of examples) {
    const { url } = await createApi(t);
    const response = await requestUnderstanding(url, { originalTranscript, language });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.originalTranscript, originalTranscript);
    assert.deepEqual(body.data.categorySuggestions.map(({ code }) => code), ['OIL_LEAKAGE']);
    assert.ok(body.data.clarificationQuestions.length <= 3);
  }
});

test('fallback extracts only transcript-backed location and equipment details', async (t) => {
  const examples = [
    ['English', 'Oil leakage near Machine 5'],
    ['Hindi', 'मशीन ५ के पास तेल का रिसाव'],
    ['Marathi', 'यंत्र ५ जवळ तेलाची गळती'],
  ];

  for (const [language, originalTranscript] of examples) {
    const { url } = await createApi(t);
    const response = await requestUnderstanding(url, { originalTranscript, language });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.ok(body.data.location);
    assert.ok(body.data.equipmentAsset);
    assert.ok(!body.data.missingInformation.some((item) => /location|स्थान|ठिकाण/i.test(item)));
    assert.equal(body.data.affectedPeople, null);
  }
});

test('invalid JSON and missing model fields produce deterministic, unapproved fallback results', async (t) => {
  for (const output of ['not json', JSON.stringify({ incidentSummary: 'missing fields' })]) {
    const provider = {
      isConfigured: () => true,
      generate: async () => output,
    };
    const { url } = await createApi(t, { provider });
    const transcript = 'Machine 5 oil leakage';
    const response = await requestUnderstanding(url, { originalTranscript: transcript });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.provider, 'deterministic');
    assert.equal(body.data.originalTranscript, transcript);
    assert.equal(body.data.incidentSummary, transcript);
    assert.deepEqual(body.data.categorySuggestions.map(({ code }) => code), ['OIL_LEAKAGE']);
    assert.equal(body.data.suggestedRisk.severity, 'Unassessed');
    assert.equal(body.data.suggestedRisk.confidence, 0);
    assert.equal(body.data.humanReviewRequired, true);
    assert.equal(Object.hasOwn(body.data, 'approvedRisk'), false);
  }
});

test('filters category codes that are unavailable for the resolved worksite', async (t) => {
  const provider = {
    isConfigured: () => true,
    generate: async ({ transcript }) => JSON.stringify({
      ...validResult(transcript),
      categorySuggestions: [
        { code: 'OIL_LEAKAGE', rationale: 'Available category.' },
        { code: 'UNAVAILABLE_CODE', rationale: 'Must not be returned.' },
      ],
    }),
  };
  const { url } = await createApi(t, { provider });
  const response = await requestUnderstanding(url, { originalTranscript: 'Oil leakage' });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.deepEqual(body.data.categorySuggestions.map(({ code }) => code), ['OIL_LEAKAGE']);
});

test('supports additional language tags and mixed scripts without fabricating a translation', async (t) => {
  const examples = [
    ['French', 'fr', 'Une fuite d’huile près de la machine 5.'],
    ['Japanese', 'ja', '機械5の近くで油が漏れています。'],
    ['Arabic', 'ar', 'يوجد تسرب زيت بالقرب من الآلة 5.'],
    ['Chinese', 'zh-CN', '机器5附近有漏油。'],
    ['Tamil', 'ta', 'இயந்திரம் 5 அருகே எண்ணெய் கசிவு உள்ளது.'],
    ['Bengali', 'bn', 'মেশিন ৫ এর কাছে তেল ফাঁস হচ্ছে।'],
  ];

  for (const [legacyName, tag, originalTranscript] of examples) {
    const provider = {
      isConfigured: () => true,
      generate: async ({ transcript, displayLanguage }) => {
        assert.equal(transcript, originalTranscript);
        assert.equal(displayLanguage, tag);
        return JSON.stringify(validResult(transcript));
      },
    };
    const { url } = await createApi(t, { provider });
    const response = await requestUnderstanding(url, {
      originalTranscript,
      displayLanguage: tag,
    });
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.data.originalTranscript, originalTranscript);
    assert.equal(body.data.displayLanguage, tag);
    assert.equal(body.data.translations.length, 0);
    assert.equal(body.data.provider, 'gemini');
  }

  const mixedScript = 'Machine 5 / मशीन ५ / machine near the loading area';
  const mockDetector = {
    detect: async () => ({
      detectedLanguage: null,
      detectedLanguageConfidence: null,
      detectedLanguageStrategy: 'mock-uncertain',
      languageDetectionStatus: 'uncertain',
    }),
  };
  const { url } = await createApi(t, { provider: null, languageDetector: mockDetector });
  const response = await requestUnderstanding(url, { originalTranscript: mixedScript });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.originalTranscript, mixedScript);
  assert.equal(body.data.languageDetectionStatus, 'uncertain');
  assert.equal(body.data.detectedLanguage, null);
  assert.equal(body.data.translations.length, 0);
});

test('rejects invalid language metadata and unsupported browser locales use typed fallback', async (t) => {
  const { url } = await createApi(t);
  let response = await requestUnderstanding(url, {
    originalTranscript: 'A safety report',
    detectedLanguage: 'not-a-language-tag',
  });
  assert.equal(response.status, 400);

  const supportedAdapter = new BrowserSpeechAdapter({
    speechRecognitionConstructor: function SpeechRecognition() {},
    supportedLocales: ['en-US', 'hi-IN', 'fr-FR'],
  });
  assert.equal(supportedAdapter.isLocaleSupported('ja-JP'), false);
  assert.equal(supportedAdapter.isLocaleSupported('en-US'), true);
  assert.deepEqual(supportedAdapter.getSupportedLocales(), ['en-US', 'hi-IN', 'fr-FR']);
  assert.equal(supportedAdapter.capabilities().mode, 'browser-speech-recognition');

  const unsupportedAdapter = new BrowserSpeechAdapter({});
  assert.equal(unsupportedAdapter.capabilities().mode, 'typed-input');
  assert.equal(unsupportedAdapter.capabilities().supported, false);
});

test('missing API key, timeout, and API errors safely use deterministic fallback', async (t) => {
  const missingKeyProvider = new GeminiProvider({ apiKey: undefined });
  const missingKeyApi = await createApi(t, { provider: missingKeyProvider });
  let response = await requestUnderstanding(missingKeyApi.url, {
    originalTranscript: 'Oil leakage near a machine',
  });
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.provider, 'deterministic');
  assert.equal(JSON.stringify(body).includes('apiKey'), false);

  const timeoutProvider = new GeminiProvider({
    apiKey: 'test-key-not-a-credential',
    timeoutMs: 10,
    fetchImplementation: (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }),
  });
  const timeoutApi = await createApi(t, {
    provider: timeoutProvider,
    intelligenceConfig: { maxRetries: 0 },
  });
  response = await requestUnderstanding(timeoutApi.url, { originalTranscript: 'Oil leakage' });
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.provider, 'deterministic');

  const apiErrorProvider = new GeminiProvider({
    apiKey: 'test-key-not-a-credential',
    fetchImplementation: async (_url, options) => {
      assert.equal(options.headers['x-goog-api-key'], 'test-key-not-a-credential');
      return { ok: false, status: 401 };
    },
  });
  const apiErrorApi = await createApi(t, { provider: apiErrorProvider });
  response = await requestUnderstanding(apiErrorApi.url, { originalTranscript: 'Oil leakage' });
  body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.provider, 'deterministic');
  assert.equal(JSON.stringify(body).includes('test-key-not-a-credential'), false);
});

test('persists genuine suggested risk and keeps approval fields unchanged', async (t) => {
  const { apiBase, database } = await createApi(t);
  const originalTranscript = '  Synthetic oil leakage near Machine 5.  ';
  const response = await fetch(`${apiBase}/incidents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      originalTranscript,
      hazardCategoryCode: 'OIL_LEAKAGE',
      suggestedRisk: {
        severity: 'Medium',
        likelihood: 'Possible',
        confidence: 0.75,
        evidence: ['Oil leakage is stated.', 'The area is not isolated.'],
        uncertainty: ['Leak size is unknown.'],
      },
      anonymous: true,
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 201);

  const stored = database.prepare(`
    SELECT original_transcript, suggested_risk, suggested_likelihood,
           suggested_risk_confidence, suggested_risk_evidence,
           suggested_risk_uncertainty, approved_risk,
           human_verification_status, status, risk_explanation
    FROM incidents WHERE id = ?
  `).get(body.data.id);
  assert.equal(stored.original_transcript, originalTranscript);
  assert.equal(stored.suggested_risk, 'Medium');
  assert.equal(stored.suggested_likelihood, 'Possible');
  assert.equal(stored.suggested_risk_confidence, 0.75);
  assert.deepEqual(JSON.parse(stored.suggested_risk_evidence), [
    'Oil leakage is stated.',
    'The area is not isolated.',
  ]);
  assert.deepEqual(JSON.parse(stored.suggested_risk_uncertainty), ['Leak size is unknown.']);
  assert.equal(stored.approved_risk, null);
  assert.equal(stored.human_verification_status, 'Pending');
  assert.equal(stored.status, 'New');
  assert.match(stored.risk_explanation, /AI-suggested risk: Medium/);
});

test('missing and fallback suggested risk use safe persistence defaults', async (t) => {
  const { apiBase, database } = await createApi(t);
  for (const suggestedRisk of [
    undefined,
    {
      severity: 'Unassessed',
      likelihood: 'Unknown',
      confidence: 0,
      evidence: [],
      uncertainty: ['Automated assessment is unavailable.'],
    },
  ]) {
    const payload = {
      originalTranscript: '  Synthetic fallback report  ',
      hazardCategoryCode: 'OIL_LEAKAGE',
      anonymous: true,
    };
    if (suggestedRisk) payload.suggestedRisk = suggestedRisk;
    const response = await fetch(`${apiBase}/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    assert.equal(response.status, 201);

    const stored = database.prepare(`
      SELECT original_transcript, suggested_risk, suggested_likelihood,
             suggested_risk_confidence, suggested_risk_evidence,
             suggested_risk_uncertainty, approved_risk,
             human_verification_status, status
      FROM incidents WHERE id = ?
    `).get(body.data.id);
    assert.equal(stored.original_transcript, '  Synthetic fallback report  ');
    assert.equal(stored.suggested_risk, 'Unassessed');
    assert.equal(stored.suggested_likelihood, 'Unknown');
    assert.equal(stored.suggested_risk_confidence, 0);
    assert.equal(stored.approved_risk, null);
    assert.equal(stored.human_verification_status, 'Pending');
    assert.equal(stored.status, 'New');
  }
});

test('rejects malformed suggested risk confidence and likelihood', async (t) => {
  const { apiBase } = await createApi(t);
  for (const suggestedRisk of [
    {
      severity: 'Low',
      likelihood: 'Possible',
      confidence: 1.5,
      evidence: [],
      uncertainty: [],
    },
    {
      severity: 'Low',
      likelihood: 'Guaranteed',
      confidence: 0.5,
      evidence: [],
      uncertainty: [],
    },
  ]) {
    const response = await fetch(`${apiBase}/incidents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        originalTranscript: 'Synthetic malformed risk report',
        suggestedRisk,
        anonymous: true,
      }),
    });
    assert.equal(response.status, 400);
  }
});

test('retries a transient rate limit once without placing the API key in the URL', async (t) => {
  let calls = 0;
  const apiKey = 'test-key-not-a-credential';
  const provider = new GeminiProvider({
    apiKey,
    fetchImplementation: async (url, options) => {
      calls += 1;
      assert.equal(url.includes(apiKey), false);
      assert.equal(options.headers['x-goog-api-key'], apiKey);
      return { ok: false, status: 429 };
    },
  });
  const { url } = await createApi(t, {
    provider,
    intelligenceConfig: { maxRetries: 1 },
  });
  const response = await requestUnderstanding(url, { originalTranscript: 'Oil leakage' });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.provider, 'deterministic');
  assert.equal(calls, 2);
  assert.equal(JSON.stringify(body).includes(apiKey), false);
});

test('Gemini provider sends a response schema and strips JSON code fences', async (t) => {
  const provider = new GeminiProvider({
    apiKey: 'test-key-not-a-credential',
    fetchImplementation: async (url, options) => {
      assert.equal(url.includes('gemini-3.5-flash-lite'), true);
      const requestBody = JSON.parse(options.body);
      assert.equal(requestBody.generationConfig.responseMimeType, 'application/json');
      assert.equal(requestBody.generationConfig.responseSchema.type, 'object');
      assert.ok(requestBody.generationConfig.responseSchema.required.includes('incidentSummary'));
      assert.ok(requestBody.generationConfig.responseSchema.required.includes('suggestedRisk'));
      assert.equal(
        requestBody.generationConfig.responseSchema.properties.location.nullable,
        true,
      );
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{
            content: {
              parts: [{
                text: '```json\n' + JSON.stringify(validResult('Synthetic oil leak')) + '\n```',
              }],
            },
            finishReason: 'STOP',
          }],
        }),
      };
    },
  });

  const result = await provider.generate({
    transcript: 'Synthetic oil leak',
    language: 'en',
    displayLanguage: 'en',
    detection: {},
    categories: [{ code: 'OIL_LEAKAGE', label: 'Oil leakage' }],
  });

  assert.equal(result.startsWith('{'), true);
  assert.equal(result.includes('```'), false);
  assert.equal(JSON.parse(result).incidentSummary, 'Synthetic oil leak');
});
