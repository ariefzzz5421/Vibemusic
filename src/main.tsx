import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './ui/App';
import './ui/styles.css';
document.title = 'Vibe Music';

// Never a blank screen: if any render throws mid-play, show a recovery
// screen with a reload button instead of an empty dark page.
class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err: unknown) { console.error('Vibe Music render error', err); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="gate">
        <div className="gate-card">
          <h1>Vibe Music</h1>
          <p>Layar sempat error. Ketuk tombol di bawah untuk memuat ulang — library dan playlist kamu aman.</p>
          <button className="btn-primary big" onClick={() => location.reload()}>Muat ulang</button>
        </div>
      </div>
    );
  }
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode><ErrorBoundary><App /></ErrorBoundary></React.StrictMode>,
);
