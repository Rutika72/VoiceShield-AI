import {
  ArrowDown,
  CheckCircle2,
  ClipboardCheck,
  Languages,
  Mic,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import PortalEntryCard from '../components/PortalEntryCard';
import SiteFooter from '../components/SiteFooter';
import SiteHeader from '../components/SiteHeader';

function LandingPage() {
  return (
    <div className="site-shell">
      <SiteHeader />

      <main>
        <section className="hero-section" aria-labelledby="hero-title">
          <div className="hero-inner">
            <div className="hero-copy">
              <span className="hero-kicker">
                <span className="hero-kicker-dot" aria-hidden="true" />
                Worker-first safety reporting
              </span>
              <h1 id="hero-title">Every Workplace <span>Voice</span> Matters.</h1>
              <p className="hero-description">
                Make it easier to report workplace hazards in your own words.
                Speak or type, review the details, and send a report for human review.
              </p>
              <div className="hero-actions">
                <Link className="button button-primary" to="/worker">
                  <Mic size={18} aria-hidden="true" />
                  Report a Hazard
                </Link>
                <a className="button button-secondary" href="#how-it-works">
                  How it works <ArrowDown size={17} aria-hidden="true" />
                </a>
              </div>
              <div className="hero-trust-note">
                <ShieldCheck size={17} aria-hidden="true" />
                <span>AI suggestions support review; people make safety decisions.</span>
              </div>
            </div>

            <div className="hero-visual" role="img" aria-label="Report, review, and submit workflow">
              <div className="hero-visual-glow" aria-hidden="true" />
              <div className="workflow-card">
                <div className="workflow-card-top">
                  <span className="workflow-mark"><ShieldCheck size={17} /></span>
                  <span>SAFETY REPORTING</span>
                  <span className="workflow-live-dot" aria-hidden="true" />
                </div>
                <div className="workflow-step">
                  <span className="workflow-step-icon"><Mic size={19} /></span>
                  <span><strong>Speak or type</strong><small>Share what happened</small></span>
                  <CheckCircle2 size={18} className="workflow-check" aria-hidden="true" />
                </div>
                <div className="workflow-connector" aria-hidden="true" />
                <div className="workflow-step">
                  <span className="workflow-step-icon teal"><Sparkles size={19} /></span>
                  <span><strong>Review understanding</strong><small>Check suggested details</small></span>
                  <span className="workflow-review">REVIEW</span>
                </div>
                <div className="workflow-connector" aria-hidden="true" />
                <div className="workflow-step">
                  <span className="workflow-step-icon navy"><ClipboardCheck size={19} /></span>
                  <span><strong>Send for human review</strong><small>Safety decisions stay human</small></span>
                  <ShieldCheck size={18} className="workflow-shield" aria-hidden="true" />
                </div>
                <p className="workflow-card-footer">A clear path from report to review</p>
              </div>
              <div className="hero-locale-note">
                <Languages size={17} aria-hidden="true" />
                English · Hindi · Marathi options
              </div>
            </div>
          </div>
        </section>

        <section className="portal-section" aria-labelledby="portal-title">
          <div className="section-heading">
            <p className="eyebrow">Choose your workspace</p>
            <h2 id="portal-title">Start with the right portal</h2>
            <p>Report a concern or review incidents in the unauthenticated manager demo.</p>
          </div>
          <div className="portal-entry-grid">
            <PortalEntryCard
              title="Worker Portal"
              description="Speak or type a report, review the transcript, and share the details that matter."
              href="/worker"
              icon={Mic}
              primary
            />
            <PortalEntryCard
              title="Manager Portal"
              description="Open the unauthenticated manager demo. Authentication and role-based authorization are not implemented."
              href="/manager"
              icon={ShieldCheck}
            />
          </div>
        </section>

        <section className="feature-section" id="how-it-works" aria-labelledby="feature-title">
          <div className="section-heading">
            <p className="eyebrow">A thoughtful reporting workflow</p>
            <h2 id="feature-title">Built around worker voice and human judgment</h2>
          </div>
          <div className="feature-grid">
            <article className="feature-card">
              <span className="feature-icon"><Languages size={21} aria-hidden="true" /></span>
              <h3>Speak in your language</h3>
              <p>
                Browser speech recognition offers locale choices, and typed reporting remains available
                when recognition is unavailable or unsupported.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-icon"><Sparkles size={21} aria-hidden="true" /></span>
              <h3>Understand the details</h3>
              <p>
                AI-assisted review can suggest a summary, category, risk level, evidence, and questions
                to help clarify a report.
              </p>
            </article>
            <article className="feature-card">
              <span className="feature-icon"><ShieldCheck size={21} aria-hidden="true" /></span>
              <h3>Keep people in control</h3>
              <p>
                Workers can review and edit their transcript. Risk suggestions do not approve or close
                incidents; qualified safety staff make those decisions.
              </p>
            </article>
          </div>
        </section>

        <section className="closing-section" aria-labelledby="closing-title">
          <div>
            <p className="eyebrow">Make every concern easier to raise</p>
            <h2 id="closing-title">A safer workplace starts with being heard.</h2>
          </div>
          <Link className="button button-primary" to="/worker">
            <Mic size={18} aria-hidden="true" />
            Report a Hazard
          </Link>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

export default LandingPage;
