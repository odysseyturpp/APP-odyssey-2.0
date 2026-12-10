import { useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  ShieldCheck,
} from 'lucide-react';
import type { ConnectionDiagnosticViewModel } from '../lib/connectionDiagnostic';
import { Button } from './ui/button';

const loginTravelHorizonImg =
  '/src/assets/images/login_travel_horizon_1796470283072.jpg';

interface LoginViewProps {
  isCheckingSession: boolean;
  isLoggingIn: boolean;
  isSendingReset?: boolean;
  isTestingConnection?: boolean;
  connectionDiagnostic?: ConnectionDiagnosticViewModel | null;
  authError: string | null;
  authInfo?: string | null;
  onEmailPasswordLogin: (
    email: string,
    password: string
  ) => void | Promise<void>;
  onResetPassword?: (email: string) => void | Promise<void>;
  onTestConnection?: () => void;
}

export function LoginView({
  isCheckingSession,
  isLoggingIn,
  isSendingReset = false,
  isTestingConnection = false,
  connectionDiagnostic = null,
  authError,
  authInfo = null,
  onEmailPasswordLogin,
  onResetPassword,
  onTestConnection,
}: LoginViewProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const isBusy = isLoggingIn || isSendingReset || isTestingConnection;

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isBusy) return;
    void onEmailPasswordLogin(email, password);
  };

  const handleForgotPassword = () => {
    if (!onResetPassword || isBusy) return;
    void onResetPassword(email);
  };

  return (
    <main className="relative min-h-screen bg-[#060B19] text-slate-100 flex flex-col lg:grid lg:grid-cols-12 lg:items-stretch overflow-x-hidden">
      {/* Orbes atmosféricos de fundo para profundidade */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute -top-32 -left-24 h-96 w-96 rounded-full bg-blue-600/20 blur-3xl" />
        <div className="absolute top-1/4 right-0 h-[28rem] w-[28rem] rounded-full bg-cyan-500/15 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-80 w-80 rounded-full bg-amber-500/10 blur-3xl" />
      </div>

      {/* Coluna Institucional (Vidro Naval + Imagem de Viagem com Scrim) */}
      <section className="relative z-10 overflow-hidden bg-slate-950/60 backdrop-blur-2xl border-b border-white/10 lg:border-b-0 lg:border-r lg:border-white/10 text-slate-100 px-5 py-6 sm:px-10 sm:py-8 lg:col-span-5 lg:flex lg:flex-col lg:justify-between lg:px-12 lg:py-12">
        <img
          src={loginTravelHorizonImg}
          alt=""
          aria-hidden="true"
          referrerPolicy="no-referrer"
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-30 mix-blend-luminosity"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060B19]/95 via-[#09152b]/80 to-[#060B19]/90"
        />
        {/* Linhas geométricas discretas evocando rotas */}
        <svg
          aria-hidden="true"
          viewBox="0 0 600 800"
          fill="none"
          className="pointer-events-none absolute inset-0 h-full w-full opacity-[0.11]"
          preserveAspectRatio="xMidYMid slice"
        >
          <path
            d="M-40 620 C 140 500, 260 540, 420 360 C 510 260, 560 150, 640 80"
            stroke="#38BDF8"
            strokeWidth="1.5"
            strokeDasharray="6 8"
          />
          <path
            d="M-60 720 C 160 630, 310 660, 470 480 C 550 390, 590 270, 650 180"
            stroke="#93C5FD"
            strokeWidth="1"
          />
          <circle cx="420" cy="360" r="4" fill="#38BDF8" />
          <circle cx="195" cy="528" r="3" fill="#BFDBFE" />
        </svg>

        {/* Identidade institucional */}
        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex aspect-[3/2] w-44 sm:w-52 lg:w-56 items-center justify-start overflow-hidden">
            <img
              src="/assets/aistudio/nome_e_logo_sem_fundo_61d70353.png"
              alt="Odyssey Tur — Gestão de viagens"
              referrerPolicy="no-referrer"
              className="h-auto w-full shrink-0 select-none drop-shadow-[0_4px_16px_rgba(0,0,0,0.45)]"
            />
          </div>
        </div>

        {/* Bloco editorial central */}
        <div className="relative z-10 mt-5 max-w-md space-y-2.5 sm:mt-7 sm:space-y-3.5 lg:my-0">
          <h1
            className="text-xl font-bold tracking-tight text-white sm:text-2xl lg:text-[2rem] lg:leading-[1.15]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Operação organizada do embarque ao fechamento financeiro.
          </h1>

          <p className="hidden text-sm leading-relaxed text-slate-300/90 sm:block">
            Centralize calendário de saídas, distribuição de assentos, lista de
            passageiros, cobranças e resultados de cada excursão em um único
            painel corporativo.
          </p>
        </div>

        {/* Rodapé institucional discreto */}
        <div className="relative z-10 hidden lg:flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck size={14} className="text-sky-400" aria-hidden="true" />
            <span>Acesso restrito a colaboradores autorizados</span>
          </span>
          <span className="tabular-nums text-slate-300">Odyssey Tur</span>
        </div>
      </section>

      {/* Coluna de Autenticação (Card Glassmorphism) */}
      <section className="relative z-10 flex flex-1 items-center justify-center px-4 py-7 sm:px-8 sm:py-10 lg:col-span-7 lg:px-12">
        <div className="w-full max-w-[440px]">
          <div className="rounded-2xl border border-white/10 bg-slate-900/45 backdrop-blur-xl p-6 shadow-[0_8px_32px_0_rgba(0,0,0,0.36)] transition-all duration-300 hover:border-white/20 sm:p-8">
            <div className="space-y-1.5">
              <h2
                className="text-2xl font-bold tracking-tight text-white"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Bem-vindo ao Odyssey Tur
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Acesse sua plataforma de gestão com seu e-mail e senha autorizados
              </p>
            </div>

            <div className="mt-6">
              {isCheckingSession ? (
                <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/5 px-4 py-3.5 text-sm text-slate-300">
                  <Loader2 className="h-4 w-4 animate-spin text-sky-400 shrink-0" />
                  <span>Verificando acesso e sessão ativa...</span>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <div>
                    <label
                      htmlFor="login-email"
                      className="block text-xs font-medium text-slate-200 mb-1.5"
                    >
                      E-mail corporativo
                    </label>
                    <div className="relative">
                      <Mail
                        size={16}
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        id="login-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        autoCorrect="off"
                        spellCheck={false}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="seu.email@odysseytur.com.br"
                        disabled={isBusy}
                        required
                        className="h-11 w-full rounded-xl border border-white/10 bg-black/30 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-200 disabled:opacity-60"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-xs font-medium text-slate-200"
                      >
                        Senha
                      </label>
                      {onResetPassword && (
                        <button
                          type="button"
                          onClick={handleForgotPassword}
                          disabled={isBusy}
                          className="text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          {isSendingReset
                            ? 'Enviando link...'
                            : 'Esqueci minha senha'}
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock
                        size={16}
                        aria-hidden="true"
                        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        disabled={isBusy}
                        required
                        className="h-11 w-full rounded-xl border border-white/10 bg-black/30 pl-10 pr-11 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-200 disabled:opacity-60"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={
                          showPassword ? 'Ocultar senha' : 'Mostrar senha'
                        }
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff size={16} aria-hidden="true" />
                        ) : (
                          <Eye size={16} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={isBusy}
                    className="w-full min-h-[48px] h-12 gap-2.5 text-sm font-semibold rounded-xl bg-sky-500 text-slate-950 hover:bg-sky-400 focus-visible:ring-sky-400 shadow-sm"
                  >
                    {isLoggingIn ? (
                      <>
                        <Loader2
                          className="h-4 w-4 animate-spin text-slate-950"
                          aria-hidden="true"
                        />
                        <span>Entrando no sistema...</span>
                      </>
                    ) : (
                      <>
                        <LogIn size={17} aria-hidden="true" />
                        <span>Entrar</span>
                      </>
                    )}
                  </Button>
                </form>
              )}

              {authInfo && (
                <div
                  role="status"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-[13px] text-emerald-100"
                >
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                  <span>{authInfo}</span>
                </div>
              )}

              {authError && (
                <div
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3.5 py-2.5 text-[13px] text-red-200"
                >
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
                    aria-hidden="true"
                  />
                  <span>{authError}</span>
                </div>
              )}

              {connectionDiagnostic && !isTestingConnection && (
                <div
                  data-diagnostic-category={connectionDiagnostic.category}
                  role={connectionDiagnostic.ok ? 'status' : 'alert'}
                  className={
                    connectionDiagnostic.ok
                      ? 'mt-4 rounded-xl border border-emerald-400/25 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-100 space-y-1.5'
                      : connectionDiagnostic.category === 'configuracao_ausente'
                        ? 'mt-4 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100 space-y-1'
                        : 'mt-4 rounded-xl border border-red-400/25 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200 space-y-1'
                  }
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    {connectionDiagnostic.ok ? (
                      <CheckCircle2
                        className="h-4 w-4 shrink-0 text-emerald-400"
                        aria-hidden="true"
                      />
                    ) : (
                      <AlertTriangle
                        className="h-4 w-4 shrink-0 text-amber-300"
                        aria-hidden="true"
                      />
                    )}
                    <span>{connectionDiagnostic.badgeLabel}</span>
                  </div>

                  <p className="leading-relaxed text-slate-200">
                    {connectionDiagnostic.message}
                  </p>

                  {connectionDiagnostic.ok && connectionDiagnostic.health && (
                    <div className="border-t border-emerald-400/20 pt-1.5 text-[11px] text-emerald-200/90 space-y-0.5 tabular-nums">
                      <p>
                        <strong>Serviço:</strong>{' '}
                        {connectionDiagnostic.health.servico}
                      </p>
                      <p>
                        <strong>Versão:</strong>{' '}
                        {connectionDiagnostic.health.versao}
                        {connectionDiagnostic.health.schema_versao
                          ? ` · Schema ${connectionDiagnostic.health.schema_versao}`
                          : ''}
                      </p>
                      <p>
                        <strong>Projeto:</strong>{' '}
                        {connectionDiagnostic.projectId}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {onTestConnection && (
                <div className="mt-5 border-t border-white/10 pt-4 space-y-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={onTestConnection}
                    disabled={isBusy}
                    className="w-full min-h-[44px] h-10 gap-2 text-xs text-slate-300 hover:text-white rounded-xl"
                  >
                    <Activity
                      className="h-4 w-4 shrink-0 text-sky-400"
                      aria-hidden="true"
                    />
                    <span>
                      {isTestingConnection
                        ? 'Verificando conexão Firebase...'
                        : 'Verificar conexão com Cloud Firestore'}
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </div>

          <p className="mt-4 text-center text-xs text-slate-400">
            Solicite a liberação do seu acesso ao administrador da agência.
          </p>
        </div>
      </section>
    </main>
  );
}
