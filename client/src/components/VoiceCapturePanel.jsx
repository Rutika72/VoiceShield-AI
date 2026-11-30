import { Mic, MicOff, Square } from 'lucide-react';

function VoiceCapturePanel({
  speechAvailable,
  voiceLocale,
  voiceLocaleSelectable,
  commonSpeechLocales,
  voiceStatus,
  speechResultReceived,
  voiceError,
  onStart,
  onStop,
  onLocaleChange,
}) {
  const listening = voiceStatus === 'listening';
  const stopping = voiceStatus === 'stopping';
  const title = listening
    ? (speechResultReceived ? 'Speech received · still listening' : 'Listening...')
    : stopping
      ? (speechResultReceived ? 'Speech received · stopping' : 'Stopping recognition...')
      : voiceStatus === 'received'
        ? 'Speech received'
        : voiceStatus === 'stopped'
          ? 'Recognition stopped without speech'
          : voiceStatus === 'error'
            ? 'Recognition failed'
            : 'Voice report';
  const description = voiceStatus === 'stopped'
    ? 'No final speech result was received in this session. Your existing transcript remains available; try again or type.'
    : voiceStatus === 'received'
      ? 'A final speech result was received. Review and edit the transcript before continuing.'
      : speechAvailable
        ? 'Speech recognition uses the selected locale below. Browser/provider support is not guaranteed; typed input is always available.'
        : 'Speech recognition is unavailable in this browser.';

  return (
    <section className={`voice-panel ${voiceStatus}`} aria-label="Voice report controls">
      <div className="voice-main">
        <button
          type="button"
          className="microphone-button"
          onClick={listening ? onStop : onStart}
          disabled={!speechAvailable || !voiceLocaleSelectable || stopping}
          aria-label={listening ? 'Stop voice recognition' : 'Start voice recognition'}
        >
          {listening ? <Square size={22} fill="currentColor" /> : <Mic size={26} />}
        </button>
        <div className="voice-copy">
          <span className="eyebrow">Voice-first reporting</span>
          <h2>{title}</h2>
          <p aria-live="polite">{description}</p>
        </div>
      </div>

      <div className="voice-settings">
        {speechAvailable ? (
          <label className="locale-control">
            <span>Speech recognition locale</span>
            <select
              value={voiceLocale}
              onChange={(event) => onLocaleChange(event.target.value)}
              disabled={listening || stopping}
              aria-describedby="speech-locale-note"
            >
              {commonSpeechLocales.map((locale) => (
                <option key={locale.value} value={locale.value}>
                  {locale.label} ({locale.value})
                </option>
              ))}
            </select>
            <small id="speech-locale-note">
              Separate from display language. Selection does not guarantee provider support.
            </small>
          </label>
        ) : (
          <div className="fallback-note"><MicOff size={17} /> Typed reporting is available</div>
        )}
        {voiceError && <p className="voice-error" role="alert">{voiceError}</p>}
      </div>
    </section>
  );
}

export default VoiceCapturePanel;
