import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronRight,
  LoaderCircle,
  Send,
  Volume2,
} from 'lucide-react';
import {
  getDepartments,
  getHazardCategories,
  getTeams,
  submitIncident,
  understandIncident,
} from '../services/api';
import {
  commonSpeechLocales,
  getSpeechRecognitionConstructor,
  isSpeechLocaleSelectable,
  configureSpeechRecognition,
  abortSpeechRecognition,
  appendSpeechSegment,
  processSpeechRecognitionResults,
  classifySpeechRecognitionError,
  isIntentionalSpeechAbort,
  getSpeechEndStatus,
  createSubmissionGuard,
  isCurrentRecognitionSession,
} from '../services/speech';
import { normalizeDisplayLanguage } from '../services/language';
import IncidentUnderstandingCard from '../components/IncidentUnderstandingCard';
import SiteFooter from '../components/SiteFooter';
import SiteHeader from '../components/SiteHeader';
import VoiceCapturePanel from '../components/VoiceCapturePanel';

function WorkerPortal() {
  const [displayLanguage, setDisplayLanguage] = useState('en');
  const [customLanguage, setCustomLanguage] = useState('');
  const [voiceLocale, setVoiceLocale] = useState('en-US');
  const [transcript, setTranscript] = useState('');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [speechResultReceived, setSpeechResultReceived] = useState(false);
  const [voiceStatus, setVoiceStatus] = useState('idle');
  const [voiceError, setVoiceError] = useState('');
  const [departments, setDepartments] = useState([]);
  const [teams, setTeams] = useState([]);
  const [categories, setCategories] = useState([]);
  const [departmentId, setDepartmentId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [hazardCategoryCode, setHazardCategoryCode] = useState('');
  const [location, setLocation] = useState('');
  const [machine, setMachine] = useState('');
  const [workerName, setWorkerName] = useState('');
  const [anonymous, setAnonymous] = useState(true);
  const [understanding, setUnderstanding] = useState(null);
  const [understandingLoading, setUnderstandingLoading] = useState(false);
  const [submitLoading, setSubmitLoading] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [messages, setMessages] = useState({ type: '', text: '' });
  const [successReference, setSuccessReference] = useState('');
  const recognitionRef = useRef(null);
  const recognitionSessionRef = useRef(0);
  const finalizedSpeechResultsRef = useRef(new Map());
  const intentionalRecognitionAbortRef = useRef(false);
  const mountedRef = useRef(false);
  const submissionGuardRef = useRef(createSubmissionGuard());

  const SpeechRecognition = getSpeechRecognitionConstructor();
  const speechAvailable = typeof SpeechRecognition === 'function';
  const activeDisplayLanguage = normalizeDisplayLanguage(customLanguage) || displayLanguage;

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      getDepartments(),
      getHazardCategories(activeDisplayLanguage),
    ]).then(([departmentRows, categoryRows]) => {
      if (!cancelled) {
        setDepartments(departmentRows);
        setCategories(categoryRows);
      }
    }).catch((error) => {
      if (!cancelled) {
        setMessages({ type: 'error', text: error.message });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activeDisplayLanguage]);

  useEffect(() => {
    let cancelled = false;
    getTeams(departmentId || undefined).then((rows) => {
      if (!cancelled) setTeams(rows);
    }).catch((error) => {
      if (!cancelled) setMessages({ type: 'error', text: error.message });
    });
    return () => {
      cancelled = true;
    };
  }, [departmentId]);

  const voiceLocaleSelectable = isSpeechLocaleSelectable(voiceLocale);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      recognitionSessionRef.current += 1;
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        try {
          const aborted = abortSpeechRecognition(recognition, intentionalRecognitionAbortRef);
          if (!aborted) recognition.stop();
        } catch {
          // The recognition session is already unavailable during unmount.
        }
      }
    };
  }, []);

  const invalidateRecognitionSession = ({ abort = false } = {}) => {
    recognitionSessionRef.current += 1;
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    finalizedSpeechResultsRef.current = new Map();
    setInterimTranscript('');
    if (recognition) {
      try {
        const aborted = abort
          && abortSpeechRecognition(recognition, intentionalRecognitionAbortRef);
        if (!aborted) recognition.stop();
      } catch {
        // No further state is needed if the browser recognition session is unavailable.
      }
    }
  };

  const stopVoice = () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    setVoiceStatus('stopping');
    setInterimTranscript('');
    try {
      recognition.stop();
    } catch {
      setVoiceStatus('error');
      setVoiceError(classifySpeechRecognitionError('unknown'));
      invalidateRecognitionSession({ abort: true });
    }
  };

  const startVoice = () => {
    setMessages({ type: '', text: '' });
    setVoiceError('');
    setInterimTranscript('');

    if (!speechAvailable) {
      setVoiceStatus('error');
      setVoiceError('Browser speech recognition is unavailable. Type your incident instead.');
      return;
    }
    if (!voiceLocaleSelectable) {
      setVoiceStatus('error');
      setVoiceError('This speech locale is not selectable in VoiceShield. Choose a listed locale or type the report.');
      return;
    }

    invalidateRecognitionSession({ abort: true });
    const recognition = new SpeechRecognition();
    const sessionId = recognitionSessionRef.current;
    recognitionRef.current = recognition;
    intentionalRecognitionAbortRef.current = false;
    finalizedSpeechResultsRef.current = new Map();
    setSpeechResultReceived(false);
    configureSpeechRecognition(recognition, voiceLocale);
    recognition.onstart = () => {
      if (!isCurrentRecognitionSession({
        mounted: mountedRef.current,
        activeRecognition: recognitionRef.current,
        recognition,
        activeSessionId: recognitionSessionRef.current,
        sessionId,
      })) return;
      setVoiceStatus('listening');
    };
    recognition.onresult = (event) => {
      if (!isCurrentRecognitionSession({
        mounted: mountedRef.current,
        activeRecognition: recognitionRef.current,
        recognition,
        activeSessionId: recognitionSessionRef.current,
        sessionId,
      })) return;
      const processed = processSpeechRecognitionResults(
        event.results,
        event.resultIndex,
        finalizedSpeechResultsRef.current,
      );
      finalizedSpeechResultsRef.current = processed.finalizedByIndex;
      if (processed.finalizedSegments.length > 0) {
        setSpeechResultReceived(true);
        setTranscript((current) => processed.finalizedSegments.reduce(
          (text, segment) => appendSpeechSegment(text, segment),
          current,
        ));
      }
      setInterimTranscript(processed.interim);
    };
    recognition.onerror = (event) => {
      if (!isCurrentRecognitionSession({
        mounted: mountedRef.current,
        activeRecognition: recognitionRef.current,
        recognition,
        activeSessionId: recognitionSessionRef.current,
        sessionId,
      })) return;
      if (isIntentionalSpeechAbort(event.error, intentionalRecognitionAbortRef.current)) return;
      setVoiceStatus('error');
      setVoiceError(classifySpeechRecognitionError(event.error));
      setInterimTranscript('');
    };
    recognition.onend = () => {
      if (!isCurrentRecognitionSession({
        mounted: mountedRef.current,
        activeRecognition: recognitionRef.current,
        recognition,
        activeSessionId: recognitionSessionRef.current,
        sessionId,
      })) return;
      if (recognitionRef.current === recognition) recognitionRef.current = null;
      setVoiceStatus((current) => getSpeechEndStatus({
        currentStatus: current,
        hasFinalResult: finalizedSpeechResultsRef.current.size > 0,
      }));
      setInterimTranscript('');
    };
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setVoiceStatus('error');
      setVoiceError(classifySpeechRecognitionError('unknown'));
    }
  };

  const analyzeTranscript = async () => {
    if (!transcript.trim()) {
      setMessages({ type: 'error', text: 'Enter or record an incident transcript first.' });
      return;
    }

    setUnderstandingLoading(true);
    setMessages({ type: '', text: '' });
    setUnderstanding(null);
    try {
      const result = await understandIncident({
        originalTranscript: transcript,
        language: activeDisplayLanguage,
        displayLanguage: activeDisplayLanguage,
      });
      setUnderstanding(result);
      const suggestion = result.categorySuggestions?.[0]?.code;
      if (suggestion && categories.some((category) => category.code === suggestion)) {
        setHazardCategoryCode(suggestion);
      }
    } catch (error) {
      setMessages({ type: 'error', text: error.message });
    } finally {
      setUnderstandingLoading(false);
    }
  };

  const submitReport = async (event) => {
    event.preventDefault();
    setMessages({ type: '', text: '' });
    setSuccessReference('');

    if (!transcript.trim()) {
      setMessages({ type: 'error', text: 'An incident transcript is required.' });
      return;
    }
    if (!confirmed) {
      setMessages({ type: 'error', text: 'Confirm that the transcript is accurate before submitting.' });
      return;
    }
    if (successReference || !submissionGuardRef.current.acquire()) {
      return;
    }

    const submissionSnapshot = {
      originalTranscript: transcript,
      language: activeDisplayLanguage,
      displayLanguage: activeDisplayLanguage,
      anonymous,
      detectedLanguage: understanding?.detectedLanguage || null,
      detectedLanguageConfidence: understanding?.detectedLanguageConfidence ?? null,
      detectedLanguageStrategy: understanding?.detectedLanguageStrategy || null,
      languageDetectionStatus: understanding?.languageDetectionStatus || 'unknown',
    };
    if (!anonymous && workerName.trim()) submissionSnapshot.reporterName = workerName.trim();
    if (departmentId) submissionSnapshot.departmentId = Number(departmentId);
    if (teamId) submissionSnapshot.teamId = Number(teamId);
    if (location.trim()) submissionSnapshot.location = location.trim();
    if (machine.trim()) submissionSnapshot.machine = machine.trim();
    if (hazardCategoryCode) submissionSnapshot.hazardCategoryCode = hazardCategoryCode;
    if (understanding?.suggestedRisk) submissionSnapshot.suggestedRisk = understanding.suggestedRisk;
    if (understanding?.normalizedSummary) submissionSnapshot.normalizedSummary = understanding.normalizedSummary;
    if (understanding?.normalizedSummary) {
      submissionSnapshot.normalizedSummarySource = understanding.normalizedSummarySource;
      submissionSnapshot.normalizedSummaryProvider = understanding.normalizedSummaryProvider;
      submissionSnapshot.normalizedSummaryStatus = understanding.normalizedSummaryStatus;
      submissionSnapshot.normalizedSummaryGeneratedAt = understanding.normalizedSummaryGeneratedAt;
    }
    if (understanding?.translations?.length) submissionSnapshot.translations = understanding.translations;

    setSubmitLoading(true);
    try {
      const incident = await submitIncident(submissionSnapshot);
      setSuccessReference(incident.display_id);
      submissionGuardRef.current.complete();
      setMessages({
        type: 'success',
        text: 'Your incident was submitted. This reference is the actual report identifier.',
      });
    } catch (error) {
      setMessages({ type: 'error', text: error.message });
    } finally {
      if (!successReference) submissionGuardRef.current.release();
      setSubmitLoading(false);
    }
  };

  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.code, category.label || category.code])),
    [categories],
  );

  return (
    <div className="worker-shell">
      <SiteHeader activePage="worker" />

      <main className="worker-layout">
        <section className="report-column" aria-labelledby="report-title">
          <div className="step-heading">
            <span>1</span>
            <div>
              <p>Incident report</p>
              <h1 id="report-title">Tell us what happened</h1>
            </div>
          </div>

          <div className="language-grid">
            <label>
              <span>UI display language</span>
              <select value={displayLanguage} onChange={(event) => setDisplayLanguage(event.target.value)}>
                {commonSpeechLocales.map((locale) => (
                  <option key={locale.value} value={locale.value.split('-')[0]}>
                    {locale.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Other BCP-47 language tag</span>
              <input
                value={customLanguage}
                onChange={(event) => setCustomLanguage(event.target.value)}
                placeholder="e.g. es, ur, ko"
                aria-describedby="language-note"
              />
            </label>
          </div>
          <p className="field-note" id="language-note">
            Display language is separate from the language detected in the submitted transcript.
          </p>

          <VoiceCapturePanel
            speechAvailable={speechAvailable}
            voiceLocale={voiceLocale}
            voiceLocaleSelectable={voiceLocaleSelectable}
            commonSpeechLocales={commonSpeechLocales}
            voiceStatus={voiceStatus}
            speechResultReceived={speechResultReceived}
            voiceError={voiceError}
            onStart={startVoice}
            onStop={stopVoice}
            onLocaleChange={(locale) => {
              setVoiceLocale(locale);
              setVoiceStatus('idle');
              setSpeechResultReceived(false);
              setVoiceError('');
            }}
          />

          <div className="transcript-block">
            <label htmlFor="transcript">
              <span>Incident transcript</span>
              <small>Editable · original text will be preserved exactly</small>
            </label>
            <textarea
              id="transcript"
              value={transcript}
              onChange={(event) => {
                if (recognitionRef.current) {
                  invalidateRecognitionSession({ abort: true });
                  setVoiceStatus('idle');
                  setVoiceError('Recognition stopped because the transcript was edited. You can continue by typing.');
                }
                setTranscript(event.target.value);
                setUnderstanding(null);
                setConfirmed(false);
                setSuccessReference('');
                submissionGuardRef.current.reset();
              }}
              placeholder="Type or speak the incident in any language..."
              rows={7}
            />
            {interimTranscript && (
              <p className="interim" aria-live="polite">
                <Volume2 size={15} /> Listening: {interimTranscript}
              </p>
            )}
            <div className="character-row">
              <span>{transcript.length} characters</span>
              <button type="button" className="secondary-button" onClick={analyzeTranscript} disabled={understandingLoading}>
                {understandingLoading ? <LoaderCircle className="spin" size={17} /> : <ChevronRight size={17} />}
                {understandingLoading ? 'Understanding...' : 'Review AI understanding'}
              </button>
            </div>
          </div>

          {understanding && (
            <IncidentUnderstandingCard
              understanding={understanding}
              categoryMap={categoryMap}
            />
          )}
        </section>

        <aside className="details-column" aria-labelledby="details-title">
          <form onSubmit={submitReport}>
            <div className="step-heading compact">
              <span>2</span>
              <div>
                <p>Optional details</p>
                <h2 id="details-title">Add context</h2>
              </div>
            </div>
            <div className="details-section-heading">
              <h3>Worksite context</h3>
              <p>Share what you know. These details are optional.</p>
            </div>

            <label>
              <span>Department</span>
              <select value={departmentId} onChange={(event) => {
                setDepartmentId(event.target.value);
                setTeamId('');
                setTeams([]);
              }}>
                <option value="">Not sure / not applicable</option>
                {departments.map((department) => (
                  <option key={department.id} value={department.id}>{department.name}</option>
                ))}
              </select>
            </label>

            <label>
              <span>Team</span>
              <select value={teamId} onChange={(event) => setTeamId(event.target.value)} disabled={!teams.length}>
                <option value="">Not sure / not applicable</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>{team.name}</option>
                ))}
              </select>
            </label>

            <label>
              <span>Hazard category</span>
              <select value={hazardCategoryCode} onChange={(event) => setHazardCategoryCode(event.target.value)}>
                <option value="">Let the safety officer decide</option>
                {categories.map((category) => (
                  <option key={category.code} value={category.code}>{category.label}</option>
                ))}
              </select>
            </label>

            <label>
              <span>Location</span>
              <input value={location} onChange={(event) => setLocation(event.target.value)} placeholder="Area, floor or landmark" />
            </label>

            <label>
              <span>Equipment / asset</span>
              <input value={machine} onChange={(event) => setMachine(event.target.value)} placeholder="Machine or vehicle name" />
            </label>

            <div className="details-section-heading identity-heading">
              <h3>Privacy and confirmation</h3>
              <p>Choose whether to include your name and confirm your report.</p>
            </div>
            <fieldset className="privacy-field">
              <legend>Report identity</legend>
              <label className="radio-row">
                <input
                  type="radio"
                  name="report-identity"
                  value="anonymous"
                  checked={anonymous}
                  onChange={() => setAnonymous(true)}
                />
                <span>Submit anonymously</span>
              </label>
              <label className="radio-row">
                <input
                  type="radio"
                  name="report-identity"
                  value="identified"
                  checked={!anonymous}
                  onChange={() => setAnonymous(false)}
                />
                <span>Include my name</span>
              </label>
              {!anonymous && (
                <input
                  className="name-input"
                  value={workerName}
                  onChange={(event) => setWorkerName(event.target.value)}
                  placeholder="Your name"
                />
              )}
            </fieldset>

            <label className="confirm-row">
              <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
              <span>I have reviewed the transcript and it is accurate.</span>
            </label>

            {messages.text && (
              <p className={`form-message ${messages.type}`} role={messages.type === 'error' ? 'alert' : 'status'}>
                {messages.type === 'success' && <Check size={17} />}
                {messages.text}
              </p>
            )}

            {successReference && (
              <div className="reference-card">
                <span>Report reference</span>
                <strong>{successReference}</strong>
              </div>
            )}

            <button type="submit" className="submit-button" disabled={submitLoading || Boolean(successReference)}>
              {submitLoading ? <LoaderCircle className="spin" size={18} /> : <Send size={18} />}
              {submitLoading ? 'Submitting...' : 'Submit incident'}
            </button>

            <p className="approval-note">
              Risk suggestions do not approve or close incidents. A qualified safety officer makes the final decision.
            </p>
          </form>
        </aside>
      </main>
      <SiteFooter />
    </div>
  );
}

export default WorkerPortal;
