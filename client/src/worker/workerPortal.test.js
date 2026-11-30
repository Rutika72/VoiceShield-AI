import test from 'node:test';
import assert from 'node:assert/strict';
import {
  submitIncident,
  understandIncident,
  getHazardCategories,
  ApiError,
} from '../services/api.js';
import { normalizeDisplayLanguage } from '../services/language.js';
import {
  isSpeechLocaleSelectable,
  getSpeechRecognitionConstructor,
  configureSpeechRecognition,
  abortSpeechRecognition,
  isIntentionalSpeechAbort,
  getSpeechEndStatus,
  getSpeechFallbackState,
  appendSpeechSegment,
  processSpeechRecognitionResults,
  classifySpeechRecognitionError,
  createSubmissionGuard,
  isCurrentRecognitionSession,
} from '../services/speech.js';

test('normalizes supported display language tags and rejects invalid tags', () => {
  assert.equal(normalizeDisplayLanguage('fr'), 'fr');
  assert.equal(normalizeDisplayLanguage(' zh-CN '), 'zh-CN');
  assert.equal(normalizeDisplayLanguage('not valid'), '');
});

test('propagates AI language metadata while keeping the original transcript immutable', async () => {
  const original = '  मशीन ५ के पास तेल रिसाव है।  ';
  const previousFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 201,
      json: async () => ({ data: { display_id: 'VS-DEMO-MAIN-2026-000002' } }),
    };
  };
  try {
    await submitIncident({
      originalTranscript: original,
      displayLanguage: 'hi',
      detectedLanguage: 'hi',
      detectedLanguageConfidence: 0.88,
      detectedLanguageStrategy: 'gemini',
      languageDetectionStatus: 'detected',
      normalizedSummary: 'Oil leak near Machine 5.',
      translations: [],
      suggestedRisk: {
        severity: 'Medium',
        likelihood: 'Possible',
        confidence: 0.88,
        evidence: ['Oil leak stated.'],
        uncertainty: ['Leak size unknown.'],
      },
      anonymous: true,
    });
    assert.equal(requestBody.originalTranscript, original);
    assert.equal(requestBody.displayLanguage, 'hi');
    assert.equal(requestBody.detectedLanguage, 'hi');
    assert.equal(requestBody.detectedLanguageConfidence, 0.88);
    assert.equal(requestBody.languageDetectionStatus, 'detected');
    assert.deepEqual(requestBody.suggestedRisk, {
      severity: 'Medium',
      likelihood: 'Possible',
      confidence: 0.88,
      evidence: ['Oil leak stated.'],
      uncertainty: ['Leak size unknown.'],
    });
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('uses the selected BCP-47 display language for hazard category localization', async () => {
  const previousFetch = globalThis.fetch;
  let requestUrl;
  globalThis.fetch = async (url) => {
    requestUrl = url;
    return {
      ok: true,
      status: 200,
      json: async () => ({ data: [] }),
    };
  };
  try {
    await getHazardCategories(normalizeDisplayLanguage(' zh-CN '));
    assert.equal(requestUrl.includes('locale=zh-CN'), true);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('keeps the submitted transcript exactly unchanged', async () => {
  const original = '  Machine 5: तेल रिसाव\nSecond line.  ';
  const previousFetch = globalThis.fetch;
  let requestBody;
  globalThis.fetch = async (_url, options) => {
    requestBody = JSON.parse(options.body);
    return {
      ok: true,
      status: 201,
      json: async () => ({ data: { display_id: 'VS-DEMO-MAIN-2026-000001' } }),
    };
  };
  try {
    const result = await submitIncident({
      originalTranscript: original,
      language: 'hi',
      anonymous: true,
    });
    assert.equal(requestBody.originalTranscript, original);
    assert.equal(result.display_id, 'VS-DEMO-MAIN-2026-000001');
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('API errors are surfaced without exposing response details as success', async () => {
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: false,
    status: 422,
    json: async () => ({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: [{ path: 'originalTranscript', message: 'Required' }],
      },
    }),
  });
  try {
    await assert.rejects(
      () => understandIncident({ originalTranscript: 'Oil leak' }),
      (error) => error instanceof ApiError
        && error.status === 422
        && error.code === 'VALIDATION_ERROR',
    );
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test('voice locale and browser recognition availability are explicit', () => {
  assert.equal(isSpeechLocaleSelectable('hi-IN'), true);
  assert.equal(isSpeechLocaleSelectable('xx-XX'), false);
  assert.equal(getSpeechRecognitionConstructor(), null);
});

test('Hindi recognition is configured with the selected hi-IN locale', () => {
  const recognition = {};
  configureSpeechRecognition(recognition, 'hi-IN');
  assert.equal(recognition.lang, 'hi-IN');
  assert.equal(recognition.continuous, true);
  assert.equal(recognition.interimResults, true);
});

test('Marathi recognition is configured with the selected mr-IN locale', () => {
  const recognition = {};
  configureSpeechRecognition(recognition, 'mr-IN');
  assert.equal(recognition.lang, 'mr-IN');
});

test('English recognition uses the selected English locale without remapping it', () => {
  for (const locale of ['en-US', 'en-GB']) {
    const recognition = {};
    configureSpeechRecognition(recognition, locale);
    assert.equal(recognition.lang, locale);
  }
});

test('speech fallback states cover unavailable, unsupported and failed recognition', () => {
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: false,
    localeSupported: false,
  }).fallback, 'typed');
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: false,
  }).fallback, 'typed');
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    microphonePermissionGranted: false,
  }).fallback, 'typed');
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    recognitionError: 'network',
  }).status, 'error');
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    recognitionError: 'network',
  }).fallback, 'typed');
});

test('empty results and stopping without speech preserve typed editing', () => {
  assert.equal(getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    resultCount: 0,
  }).fallback, 'typed');
  const stoppedWithoutSpeech = getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    stopped: true,
  });
  assert.equal(stoppedWithoutSpeech.status, 'stopped');
  assert.equal(stoppedWithoutSpeech.fallback, 'typed');
  assert.match(stoppedWithoutSpeech.message, /without speech/);
});

test('stopping after a final result reports received speech, not empty success', () => {
  const stoppedAfterSpeech = getSpeechFallbackState({
    recognitionAvailable: true,
    localeSupported: true,
    resultCount: 1,
    stopped: true,
  });
  assert.equal(stoppedAfterSpeech.status, 'received');
  assert.equal(stoppedAfterSpeech.fallback, 'edit');
  assert.equal(getSpeechEndStatus({
    currentStatus: 'stopping',
    hasFinalResult: true,
  }), 'received');
});

test('recognition ending without a final result is stopped, while errors remain failures', () => {
  assert.equal(getSpeechEndStatus({
    currentStatus: 'stopping',
    hasFinalResult: false,
  }), 'stopped');
  assert.equal(getSpeechEndStatus({
    currentStatus: 'error',
    hasFinalResult: true,
  }), 'error');
});

test('submission guard prevents rapid double-click and permits retry after failure', () => {
  const guard = createSubmissionGuard();
  assert.equal(guard.acquire(), true);
  assert.equal(guard.acquire(), false);
  guard.release();
  assert.equal(guard.acquire(), true);
  guard.complete();
  assert.equal(guard.acquire(), false);
  guard.reset();
  assert.equal(guard.acquire(), true);
});

test('cumulative recognition results do not append final text twice', () => {
  const results = [
    { 0: { transcript: 'oil leak', confidence: 0.9 }, isFinal: true },
  ];
  const first = processSpeechRecognitionResults(results, 0, new Map());
  assert.deepEqual(first.finalizedSegments, ['oil leak']);

  const second = processSpeechRecognitionResults(results, 0, first.finalizedByIndex);
  assert.deepEqual(second.finalizedSegments, []);
});

test('legitimate repeated phrases remain separate at different result indexes', () => {
  const results = [
    { 0: { transcript: 'stop', confidence: 0.9 }, isFinal: true },
    { 0: { transcript: 'stop', confidence: 0.9 }, isFinal: true },
  ];
  const processed = processSpeechRecognitionResults(results, 0, new Map());
  assert.deepEqual(processed.finalizedSegments, ['stop', 'stop']);
});

test('interim results remain separate until they become final', () => {
  const interimResults = [
    { 0: { transcript: 'oil ', confidence: 0.5 }, isFinal: false },
  ];
  const interim = processSpeechRecognitionResults(interimResults, 0, new Map());
  assert.deepEqual(interim.finalizedSegments, []);
  assert.equal(interim.interim, 'oil ');

  const finalResults = [
    { 0: { transcript: 'oil leak', confidence: 0.9 }, isFinal: true },
  ];
  const finalResult = processSpeechRecognitionResults(
    finalResults,
    0,
    interim.finalizedByIndex,
  );
  assert.deepEqual(finalResult.finalizedSegments, ['oil leak']);
  assert.equal(finalResult.interim, '');
});

test('recognized segments use one separator without inventing punctuation', () => {
  assert.equal(appendSpeechSegment('', 'Oil leak'), 'Oil leak');
  assert.equal(appendSpeechSegment('Oil leak', 'near machine'), 'Oil leak near machine');
  assert.equal(appendSpeechSegment('Oil leak ', 'near machine'), 'Oil leak near machine');
  assert.equal(appendSpeechSegment('तेल रिसाव.', 'मशीन'), 'तेल रिसाव. मशीन');
  assert.equal(appendSpeechSegment('Stop', ''), 'Stop');
});

test('intentional aborts are ignored but unexpected aborts are not', () => {
  assert.equal(isIntentionalSpeechAbort('aborted', true), true);
  assert.equal(isIntentionalSpeechAbort('aborted', false), false);
  assert.equal(isIntentionalSpeechAbort('network', true), false);
});

test('intentional abort is marked before calling the browser abort method', () => {
  const intentionalAbortRef = { current: false };
  const recognition = {
    abort() {
      assert.equal(intentionalAbortRef.current, true);
    },
  };
  assert.equal(abortSpeechRecognition(recognition, intentionalAbortRef), true);
});

test('recognition restart rejects stale callbacks and accepts the current instance', () => {
  const oldRecognition = { start() {} };
  const currentRecognition = { start() {} };
  assert.equal(isCurrentRecognitionSession({
    mounted: true,
    activeRecognition: currentRecognition,
    recognition: oldRecognition,
    activeSessionId: 2,
    sessionId: 1,
  }), false);
  assert.equal(isCurrentRecognitionSession({
    mounted: false,
    activeRecognition: oldRecognition,
    recognition: oldRecognition,
    activeSessionId: 1,
    sessionId: 1,
  }), false);
  assert.equal(isCurrentRecognitionSession({
    mounted: true,
    activeRecognition: oldRecognition,
    recognition: oldRecognition,
    activeSessionId: 1,
    sessionId: 1,
  }), true);
  assert.equal(isCurrentRecognitionSession({
    mounted: true,
    activeRecognition: currentRecognition,
    recognition: currentRecognition,
    activeSessionId: 2,
    sessionId: 2,
  }), true);
  assert.match(classifySpeechRecognitionError('aborted'), /interrupted unexpectedly/);
});

test('recognition errors preserve typed fallback messaging', () => {
  assert.match(classifySpeechRecognitionError('not-allowed'), /browser blocked speech input/);
  assert.match(classifySpeechRecognitionError('no-speech'), /No speech was detected/);
  assert.match(classifySpeechRecognitionError('audio-capture'), /could not capture microphone audio/);
  const networkMessage = classifySpeechRecognitionError('network');
  assert.match(networkMessage, /browser speech service is unavailable/);
  assert.match(networkMessage, /network or provider connection failed/);
  assert.doesNotMatch(networkMessage, /microphone hardware/i);
  assert.match(
    classifySpeechRecognitionError('language-not-supported'),
    /not supported/,
  );
});
