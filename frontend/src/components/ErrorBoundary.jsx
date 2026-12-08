import React from 'react';

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Atmos UI ErrorBoundary caught error:', error, errorInfo);
  }

  handleResetAndReload = () => {
    try {
      const keysToClear = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith('atmos_')) {
          keysToClear.push(key);
        }
      }
      for (const key of keysToClear) {
        localStorage.removeItem(key);
      }
    } catch {
      // Ignore storage access restrictions
    }
    window.location.href = '/';
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const message =
      this.state.error?.message ||
      (typeof this.state.error === 'string' ? this.state.error : 'An unexpected rendering error occurred.');

    return (
      <div className="min-h-screen w-full bg-[#000000] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl atmos-glass p-7 text-center flex flex-col items-center gap-4">
          <div className="w-11 h-11 rounded-full bg-rose-500/15 border border-rose-400/35 flex items-center justify-center text-rose-300 text-lg font-semibold">
            !
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold tracking-tight text-white">
              Atmos encountered an error
            </h1>
            <p className="text-xs text-white/65 leading-relaxed break-words bg-white/[0.04] border border-white/10 rounded-xl px-3 py-2">
              {message}
            </p>
          </div>
          <button
            type="button"
            onClick={this.handleResetAndReload}
            className="mt-1 px-5 py-2.5 rounded-full bg-white text-[#0B0C0F] hover:bg-white/90 text-xs font-semibold transition-colors"
          >
            Reset &amp; Reload
          </button>
        </div>
      </div>
    );
  }
}

export default ErrorBoundary;
