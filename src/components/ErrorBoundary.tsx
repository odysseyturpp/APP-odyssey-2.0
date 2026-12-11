import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'Erro inesperado ao carregar a interface.',
    };
  }

  override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Evita expor detalhes internos ou dados pessoais em logs públicos
  }

  private handleReload = (): void => {
    if (typeof window !== 'undefined') {
      window.location.reload();
    }
  };

  override render(): ReactNode {
    if (this.state.hasError) {
      return (
        <main className="min-h-screen bg-[#060B19] text-slate-100 flex items-center justify-center p-6">
          <section
            role="alert"
            className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900/45 backdrop-blur-xl p-8 shadow-[0_8px_32px_0_rgba(0,0,0,0.45)]"
          >
            <h1 className="text-xl font-semibold tracking-tight text-white">
              Odyssey Tur
            </h1>
            <p className="mt-2 text-sm text-slate-300">
              Não foi possível concluir o carregamento desta página.
            </p>
            {this.state.errorMessage && (
              <p className="mt-3 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-200">
                {this.state.errorMessage}
              </p>
            )}
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-5 w-full rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-slate-100 hover:bg-white/10 hover:border-white/25 transition-all duration-300 cursor-pointer"
            >
              Recarregar página
            </button>
          </section>
        </main>
      );
    }

    return this.props.children;
  }
}
