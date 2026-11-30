const { typedInputFallback } = require('./stt-adapter.interface');

function discoverBrowserSpeechCapabilities({
  speechRecognitionConstructor,
  supportedLocales = [],
} = {}) {
  if (typeof speechRecognitionConstructor !== 'function') {
    return typedInputFallback();
  }
  return {
    mode: 'browser-speech-recognition',
    supported: true,
    supportedLocales: [...new Set(supportedLocales)],
    message: 'Browser speech recognition support depends on the browser provider.',
  };
}

class BrowserSpeechAdapter {
  constructor({
    speechRecognitionConstructor,
    supportedLocales = [],
  } = {}) {
    this.speechRecognitionConstructor = speechRecognitionConstructor;
    this.supportedLocales = [...new Set(supportedLocales)];
  }

  getSupportedLocales() {
    return [...this.supportedLocales];
  }

  isLocaleSupported(locale) {
    return this.supportedLocales.includes(locale);
  }

  capabilities() {
    return discoverBrowserSpeechCapabilities({
      speechRecognitionConstructor: this.speechRecognitionConstructor,
      supportedLocales: this.supportedLocales,
    });
  }

  async start() {
    if (typeof this.speechRecognitionConstructor !== 'function') {
      return typedInputFallback();
    }
    return { mode: 'browser-speech-recognition', supported: true };
  }

  async stop() {
    return { stopped: true };
  }

  async transcribe() {
    throw new Error('Browser transcription events must be handled by the client adapter.');
  }
}

module.exports = { BrowserSpeechAdapter, discoverBrowserSpeechCapabilities };
