import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, FileText } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error caught by ErrorBoundary:', error, errorInfo);
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleRestoreSafetyDraft = () => {
    try {
      const draft = localStorage.getItem('openscript_draft_fountain');
      if (draft) {
        navigator.clipboard.writeText(draft);
        alert('Your latest draft text has been copied to your clipboard!');
      }
    } catch {}
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-light-surface dark:bg-dark-surface p-6 text-light-on-surface dark:text-dark-on-surface font-sans">
          <div className="max-w-md w-full bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant rounded-2xl p-6 studio-dialog-shadow flex flex-col items-center text-center">
            <div className="w-14 h-14 rounded-2xl bg-warning/15 border border-warning/30 flex items-center justify-center text-warning mb-4">
              <AlertTriangle className="w-7 h-7" />
            </div>
            
            <h2 className="text-lg font-bold text-light-on-surface dark:text-dark-on-surface font-serif mb-1">
              Studio Screenplay Recovered
            </h2>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mb-5 leading-relaxed">
              OpenScript detected a render interruption. Your script drafts are safely preserved in local storage.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 w-full">
              <button
                onClick={this.handleReload}
                className="flex-1 py-2.5 px-4 rounded-xl bg-light-primary dark:bg-dark-primary hover:opacity-90 text-light-on-primary dark:text-dark-on-primary font-semibold text-xs shadow-sm transition-opacity flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Reload Screenplay</span>
              </button>
              
              <button
                onClick={this.handleRestoreSafetyDraft}
                className="py-2.5 px-4 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container hover:bg-light-surface-container-high dark:hover:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface font-mono text-xs border border-light-outline-variant dark:border-dark-outline-variant transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                <span>Copy Safety Text</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
