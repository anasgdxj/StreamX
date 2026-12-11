import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'Unexpected application error' };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#07080A] text-[#F4F5F7] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#101216] border border-white/10 rounded-xl p-6 space-y-4">
            <h1 className="text-xl font-semibold">StreamX</h1>
            <p className="text-sm text-[#9AA2B1] leading-relaxed">
              Something interrupted the session. Reload the page to restore your workspace.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#E5A93B] text-[#07080A] rounded-lg hover:bg-[#F0B94E] transition-colors"
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
