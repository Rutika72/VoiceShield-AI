class UnknownLanguageDetector {
  async detect() {
    return {
      detectedLanguage: null,
      detectedLanguageConfidence: null,
      detectedLanguageStrategy: 'unknown-safe',
      languageDetectionStatus: 'unknown',
    };
  }
}

function validateDetectionResult(result) {
  if (!result || typeof result !== 'object') return null;
  const confidence = result.detectedLanguageConfidence;
  if (
    result.languageDetectionStatus === 'detected'
    && (
      typeof result.detectedLanguage !== 'string'
      || typeof confidence !== 'number'
      || confidence < 0
      || confidence > 1
    )
  ) {
    return null;
  }
  return result;
}

module.exports = { UnknownLanguageDetector, validateDetectionResult };
