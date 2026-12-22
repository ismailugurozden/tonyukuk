import React from 'react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected runtime error',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[App ErrorBoundary]', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 flex items-center justify-center bg-[#090d13] text-white p-6">
          <div className="max-w-md w-full bg-[#0d141d] border border-[#f59e0b]/45 p-6 space-y-4">
            <h1 className="text-lg font-bold tracking-wider text-[#f59e0b]">
              TONYUKUK&apos;UN FEDAİLERİ
            </h1>
            <p className="text-xs text-[#94a3b8] leading-relaxed">
              Beklenmeyen bir çalışma hatası oluştu. Oturumu güvenle yenileyebilirsin.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 bg-[#13252a] border border-[#2dd4bf] text-xs font-mono text-[#2dd4bf] hover:bg-[#19333a] cursor-pointer"
            >
              Yeniden Yükle / Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
