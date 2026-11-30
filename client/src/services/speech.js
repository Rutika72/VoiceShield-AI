export const commonSpeechLocales = Object.freeze([
  { value: 'en-US', label: 'English (United States)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
  { value: 'hi-IN', label: 'Hindi (India)' },
  { value: 'mr-IN', label: 'Marathi (India)' },
  { value: 'fr-FR', label: 'French (France)' },
  { value: 'ja-JP', label: 'Japanese (Japan)' },
  { value: 'ar-SA', label: 'Arabic (Saudi Arabia)' },
  { value: 'zh-CN', label: 'Chinese (China)' },
  { value: 'ta-IN', label: 'Tamil (India)' },
  { value: 'bn-IN', label: 'Bengali (India)' },
]);

export function getSpeechRecognitionConstructor() {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
}

export function isSpeechLocaleSelectable(locale) {
  return commonSpeechLocales.some((entry) => entry.value === locale);
}

export function configureSpeechRecognition(recognition, locale) {
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = locale;
}

export function appendSpeechSegment(existingText, segment) {
  const existing = existingText || '';
  const next = typeof segment === 'string' ? segment : '';
  if (!next.trim()) return existing;
  if (!existing) return next;
  if (/\s$/.test(existing) || /^\s/.test(next)) return `${existing}${next}`;
  return `${existing} ${next}`;
}

export function processSpeechRecognitionResults(
  results,
  resultIndex,
  finalizedByIndex = new Map(),
) {
  const nextFinalized = new Map(finalizedByIndex);
  const finalizedSegments = [];
  let interim = '';

  for (let index = Number(resultIndex) || 0; index < results.length; index += 1) {
    const result = results[index];
    const text = typeof result?.[0]?.transcript === 'string'
      ? result[0].transcript
      : '';
    if (result?.isFinal) {
      if (text && !nextFinalized.has(index)) {
        nextFinalized.set(index, text);
        finalizedSegments.push(text);
      }
    } else {
      interim = `${interim}${text}`;
    }
  }

  return { finalizedSegments, interim, finalizedByIndex: nextFinalized };
}

export function classifySpeechRecognitionError(errorCode) {
  const messages = {
    'not-allowed': 'The browser blocked speech input. Check site and browser microphone permissions or continue by typing.',
    'service-not-allowed': 'Browser speech recognition is blocked by this browser or device. You can continue by typing.',
    'no-speech': 'No speech was detected. Review the transcript or continue by typing.',
    'audio-capture': 'The browser could not capture microphone audio. Check site permission and the selected input, or continue by typing.',
    'network': 'The browser speech service is unavailable because its network or provider connection failed. Your existing transcript remains available; try again later or type the report.',
    'aborted': 'Speech recognition was interrupted unexpectedly. Your existing transcript remains available.',
    'language-not-supported': 'The selected speech locale is not supported by this browser provider. Choose another locale or type the report.',
  };
  return messages[errorCode] || 'Speech recognition could not continue. Your typed transcript remains available.';
}

export function isIntentionalSpeechAbort(errorCode, intentionalAbort) {
  return errorCode === 'aborted' && Boolean(intentionalAbort);
}

export function abortSpeechRecognition(recognition, intentionalAbortRef) {
  if (typeof recognition?.abort !== 'function') return false;
  intentionalAbortRef.current = true;
  recognition.abort();
  return true;
}

export function getSpeechEndStatus({ currentStatus, hasFinalResult }) {
  if (currentStatus === 'error') return 'error';
  return hasFinalResult ? 'received' : 'stopped';
}

export function createSubmissionGuard() {
  let inFlight = false;
  let completed = false;
  return {
    acquire() {
      if (inFlight || completed) return false;
      inFlight = true;
      return true;
    },
    release() {
      inFlight = false;
    },
    complete() {
      inFlight = false;
      completed = true;
    },
    reset() {
      inFlight = false;
      completed = false;
    },
  };
}

export function isCurrentRecognitionSession({
  mounted,
  activeRecognition,
  recognition,
  activeSessionId,
  sessionId,
}) {
  return Boolean(mounted)
    && activeRecognition === recognition
    && activeSessionId === sessionId;
}

export function getSpeechFallbackState({
  recognitionAvailable,
  localeSupported,
  microphonePermissionGranted = true,
  recognitionError = null,
  resultCount = 0,
  stopped = false,
} = {}) {
  if (!recognitionAvailable) {
    return { status: 'error', fallback: 'typed', message: 'Browser speech recognition is unavailable. Type your incident instead.' };
  }
  if (!localeSupported) {
    return { status: 'error', fallback: 'typed', message: 'The selected locale is unsupported. Use typed input or choose a supported locale.' };
  }
  if (microphonePermissionGranted === false) {
    return { status: 'error', fallback: 'typed', message: 'Browser microphone access is unavailable. Check site permissions or continue by typing.' };
  }
  if (recognitionError) {
    return { status: 'error', fallback: 'typed', message: 'Speech recognition failed. Your existing typed transcript remains available.' };
  }
  if (stopped) {
    if (resultCount > 0) {
      return { status: 'received', fallback: 'edit', message: 'Speech received. Review and edit the transcript.' };
    }
    return { status: 'stopped', fallback: 'typed', message: 'Recognition stopped without speech. Try again or type the report.' };
  }
  if (resultCount === 0) {
    return { status: 'idle', fallback: 'typed', message: 'No speech result was received. Type the incident instead.' };
  }
  return { status: 'received', fallback: 'edit', message: 'Speech received. Review the transcript before submission.' };
}
