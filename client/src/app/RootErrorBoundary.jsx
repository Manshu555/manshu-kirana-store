import { Component } from 'react';
import { isChunkLoadError, reloadOnce } from './chunkReload.js';

/**
 * Last-resort screen so a render error never leaves the customer on a blank page.
 * Text is bilingual and does not depend on i18n, which may be the thing that failed.
 */
export class RootErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    // A page bundle from an older deploy: one automatic reload fetches the new build.
    if (isChunkLoadError(error)) reloadOnce(window.sessionStorage, () => window.location.reload());
    console.error('[app] render error', error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" className="mx-auto flex min-h-screen max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-extrabold text-ink-900">Something went wrong</h1>
        <p className="text-[15px] text-ink-600">
          Please reload the page. Your cart is saved.
          <br />
          कुछ गड़बड़ हो गई। कृपया पेज दोबारा खोलें। आपका कार्ट सुरक्षित है।
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="min-h-11 rounded-xl bg-brand-600 px-6 font-bold text-white hover:bg-brand-700"
        >
          Reload · दोबारा खोलें
        </button>
      </main>
    );
  }
}
