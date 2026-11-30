const {
  incidentUnderstandingSchema,
} = require('./incident-understanding.schema');
const {
  normalizeLanguageTag,
  toLegacyLanguageName,
} = require('../languages/language-tags');
const {
  UnknownLanguageDetector,
  validateDetectionResult,
} = require('../languages/language-detection.interface');

const CATEGORY_EVIDENCE = {
  BLOCKED_EMERGENCY_EXIT: ['blocked emergency exit', 'आपातकालीन निकास अवरुद्ध', 'आपत्कालीन बाहेर पडण्याचा मार्ग अडलेला'],
  ELECTRICAL_HAZARD: ['live wire', 'electric shock', 'exposed wire', 'बिजली का तार', 'करंट लगा', 'विद्युत तार', 'वीज लागली'],
  FIRE_SMOKE: ['fire', 'smoke', 'आग', 'धुआँ', 'धूर'],
  GAS_CHEMICAL_LEAK: ['gas leak', 'chemical leak', 'गैस का रिसाव', 'रसायन का रिसाव', 'वायूची गळती', 'रसायनाची गळती'],
  MACHINE_MALFUNCTION: ['machine malfunction', 'machine stopped', 'machine not working', 'मशीन में खराबी', 'मशीन बंद', 'यंत्रात बिघाड', 'यंत्र बंद'],
  OIL_LEAKAGE: ['oil leak', 'oil leakage', 'तेल का रिसाव', 'तेल रिसाव', 'तेलाची गळती', 'तेल गळती'],
  SLIP_TRIP_FALL: ['slippery floor', 'slipped', 'fell down', 'फिसलन', 'फिसल गया', 'घसरले', 'पडले'],
  STRUCTURAL_DAMAGE: ['structural damage', 'cracked wall', 'damaged roof', 'दीवार में दरार', 'छत क्षतिग्रस्त', 'भिंतीला तडा', 'छत खराब'],
  PPE_NONCOMPLIANCE: ['without helmet', 'without gloves', 'no safety shoes', 'हेलमेट नहीं', 'दस्ताने नहीं', 'हेल्मेट नाही', 'हातमोजे नाहीत'],
};

function findEvidence(transcript, phrases) {
  const normalizedTranscript = transcript.toLocaleLowerCase();
  return phrases.filter((phrase) => normalizedTranscript.includes(phrase.toLocaleLowerCase()));
}

function firstMatch(transcript, patterns) {
  for (const pattern of patterns) {
    const match = transcript.match(pattern);
    if (match) return match[0].trim();
  }
  return null;
}

function fallbackResult(transcript, categories) {
  const categoryCodes = new Set(categories.map((category) => category.code));
  const hazardEvidence = [];
  const categorySuggestions = [];

  for (const [code, phrases] of Object.entries(CATEGORY_EVIDENCE)) {
    const matched = findEvidence(transcript, phrases);
    if (matched.length > 0) {
      hazardEvidence.push(...matched);
      if (categoryCodes.has(code)) {
        categorySuggestions.push({
          code,
          rationale: `Transcript contains this hazard evidence: ${matched.join(', ')}.`,
        });
      }
    }
  }

  const equipmentAsset = firstMatch(transcript, [
    /\b(?:machine|equipment|vehicle|forklift)\s*(?:no\.?|number|#)?\s*[A-Z]?[0-9]+[A-Z]?\b/i,
    /मशीन\s*(?:नं\.?\s*)?[0-9०-९]+/i,
    /यंत्र\s*(?:क्र\.?\s*)?[0-9०-९]+/i,
  ]);
  const location = firstMatch(transcript, [
    /\b(?:near|outside|inside|beside)\s+[^,.;\n]{1,80}/i,
    /\b(?:in|at)\s+(?:the\s+)?(?:warehouse|loading dock|production floor|office|room|area)\b/i,
    /[^,.;\n]{1,60}\s+के पास/i,
    /[^,.;\n]{1,60}\s+जवळ/i,
    /[^,.;\n]{1,60}\s+(?:ke paas|ke najdeek)/i,
  ]);
  const affectedPeople = firstMatch(transcript, [
    /[^.!?\n]{0,100}\b(?:injur(?:ed|y)|hurt|affected|victim|was hit)\b[^.!?\n]{0,100}/i,
    /[^.!?\n]{0,100}(?:घायल|प्रभावित|चोट|जखमी|प्रभावित झाले|इजा)[^.!?\n]{0,100}/i,
  ]);
  const immediateAction = firstMatch(transcript, [
    /[^.!?\n]{0,80}\b(?:stopped|isolated|reported|evacuated|repaired|shut down|action taken|turned off)\b[^.!?\n]{0,80}/i,
    /[^.!?\n]{0,80}(?:रोका|बंद किया|सूचित किया|खाली कराया|थांबवले|कळवले|दुरुस्त)[^.!?\n]{0,80}/i,
  ]);
  const missingFields = [];
  if (!location) missingFields.push('location');
  if (!equipmentAsset) missingFields.push('equipment');
  if (!affectedPeople) missingFields.push('people');
  if (!immediateAction) missingFields.push('action');
  const missingLabels = {
    location: 'Specific location',
    equipment: 'Equipment or asset involved',
    people: 'Whether anyone was affected or injured',
    action: 'Immediate action taken',
  };
  const questions = {
    location: 'Where exactly did this occur?',
    equipment: 'Which equipment or asset was involved?',
    people: 'Was anyone affected or injured?',
    action: 'What immediate action was taken?',
  };
  const missingInformation = missingFields.map((field) => missingLabels[field]);

  return incidentUnderstandingSchema.parse({
    incidentSummary: transcript,
    hazardEvidence: [...new Set(hazardEvidence)].slice(0, 10),
    location,
    equipmentAsset,
    affectedPeople,
    immediateAction,
    missingInformation,
    categorySuggestions: categorySuggestions.slice(0, 3),
    suggestedRisk: {
      severity: 'Unassessed',
      likelihood: 'Unknown',
      evidence: [...new Set(hazardEvidence)].slice(0, 10),
      confidence: 0,
      uncertainty: ['Automated risk assessment is unavailable; a qualified safety officer must assess this report.'],
    },
    clarificationQuestions: missingFields.slice(0, 3)
      .map((field) => questions[field]),
    normalizedSummary: null,
    translations: [],
    normalizedSummarySource: null,
    normalizedSummaryProvider: null,
    normalizedSummaryStatus: 'not_generated',
    normalizedSummaryGeneratedAt: null,
  });
}

class IncidentUnderstandingService {
  constructor({
    provider,
    categoriesRepository,
    languageDetector,
    maxRetries = 1,
    logger = console,
  }) {
    this.provider = provider;
    this.categoriesRepository = categoriesRepository;
    this.languageDetector = languageDetector || new UnknownLanguageDetector();
    this.maxRetries = maxRetries;
    this.logger = logger;
  }

  async understand(input, tenant) {
    const originalTranscript = input.originalTranscript;
    const displayLanguage = normalizeLanguageTag(input.displayLanguage || input.language);
    let detection = {
      detectedLanguage: normalizeLanguageTag(input.detectedLanguage),
      detectedLanguageConfidence: input.detectedLanguageConfidence ?? null,
      detectedLanguageStrategy: input.detectedLanguageStrategy || null,
      languageDetectionStatus: input.languageDetectionStatus || 'unknown',
    };
    if (!input.detectedLanguage) {
      detection = await this.languageDetector.detect({
        transcript: originalTranscript,
        hint: displayLanguage,
      });
    }
    detection = validateDetectionResult(detection) || {
      detectedLanguage: null,
      detectedLanguageConfidence: null,
      detectedLanguageStrategy: 'unknown-safe',
      languageDetectionStatus: 'unknown',
    };
    const categories = this.categoriesRepository.listAvailable(tenant.industryId, 'en');
    if (!this.provider || !this.provider.isConfigured()) {
      return this.response(
        originalTranscript,
        displayLanguage,
        detection,
        fallbackResult(originalTranscript, categories),
        'deterministic',
      );
    }

    let rawResult;
    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      try {
        rawResult = await this.provider.generate({
          transcript: originalTranscript,
          language: displayLanguage,
          displayLanguage,
          detection,
          categories,
        });
        break;
      } catch (error) {
        if (!error.retryable || attempt === this.maxRetries) {
          if (typeof this.logger.warn === 'function') {
            this.logger.warn('Gemini incident understanding fallback', {
              code: error.code || 'PROVIDER_ERROR',
            });
          }
          return this.response(
            originalTranscript,
            displayLanguage,
            detection,
            fallbackResult(originalTranscript, categories),
            'deterministic',
          );
        }
      }
    }

    let parsed;
    try {
      const trimmed = rawResult.trim();
      const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
      parsed = incidentUnderstandingSchema.parse(JSON.parse(fenced ? fenced[1].trim() : trimmed));
    } catch {
      if (typeof this.logger.warn === 'function') {
        this.logger.warn('Gemini incident understanding returned invalid structured output');
      }
      return this.response(
        originalTranscript,
        displayLanguage,
        detection,
        fallbackResult(originalTranscript, categories),
        'deterministic',
      );
    }

    const availableCodes = new Set(categories.map((category) => category.code));
    parsed.categorySuggestions = parsed.categorySuggestions
      .filter(({ code }) => availableCodes.has(code));
    const now = new Date().toISOString();
    parsed.translations = (parsed.translations || []).map((translation) => ({
      languageCode: translation.languageCode,
      translatedText: translation.translatedText,
      sourceLanguage: detection.detectedLanguage || displayLanguage || null,
      targetLanguage: translation.languageCode,
      provider: 'gemini',
      status: 'generated',
      generationTimestamp: now,
    }));
    if (parsed.normalizedSummary) {
      parsed.normalizedSummarySource = 'gemini';
      parsed.normalizedSummaryProvider = 'gemini';
      parsed.normalizedSummaryStatus = 'generated';
      parsed.normalizedSummaryGeneratedAt = now;
    } else {
      parsed.normalizedSummarySource = null;
      parsed.normalizedSummaryProvider = null;
      parsed.normalizedSummaryStatus = 'not_generated';
      parsed.normalizedSummaryGeneratedAt = null;
    }
    return this.response(originalTranscript, displayLanguage, detection, parsed, 'gemini');
  }

  response(originalTranscript, displayLanguage, detection, understanding, provider) {
    const compatibilityLanguage = toLegacyLanguageName(displayLanguage);
    return {
      originalTranscript,
      language: compatibilityLanguage || displayLanguage,
      displayLanguage,
      ...detection,
      ...understanding,
      normalizedSummary: understanding.normalizedSummary ?? null,
      translations: understanding.translations || [],
      provider,
      humanReviewRequired: true,
      safetyNotice: 'Automated risk assessment is a suggestion only. A qualified safety officer must verify it.',
      emergencyNotice: 'If anyone is in immediate danger, follow your workplace emergency procedure immediately.',
    };
  }
}

module.exports = { IncidentUnderstandingService, fallbackResult };
