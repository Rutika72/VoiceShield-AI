class SpeechToTextAdapter {
  getSupportedLocales() {
    throw new Error('STT adapters must expose supported locales');
  }

  isLocaleSupported(locale) {
    return this.getSupportedLocales().includes(locale);
  }

  async start() {
    throw new Error('STT start() is not implemented');
  }

  async stop() {
    throw new Error('STT stop() is not implemented');
  }

  async transcribe() {
    throw new Error('STT transcribe() is not implemented');
  }
}

function typedInputFallback(message = 'Speech recognition is unavailable. Please type the incident report.') {
  return {
    mode: 'typed-input',
    supported: false,
    supportedLocales: [],
    message,
  };
}

module.exports = { SpeechToTextAdapter, typedInputFallback };
