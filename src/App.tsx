import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { LoginView } from './components/LoginView';
import type { QuotePrefillFromLead } from './components/odyssey/crm-module';

const AdministrationShell = lazy(() =>
  import('./components/odyssey/administration-shell').then((m) => ({
    default: m.AdministrationShell,
  }))
);
const ClientsModule = lazy(() =>
  import('./components/odyssey/clients-module').then((m) => ({
    default: m.ClientsModule,
  }))
);
const CrmModule = lazy(() =>
  import('./components/odyssey/crm-module').then((m) => ({
    default: m.CrmModule,
  }))
);
const Dashboard = lazy(() =>
  import('./components/odyssey/dashboard').then((m) => ({
    default: m.Dashboard,
  }))
);
const ExcursionsModule = lazy(() =>
  import('./components/odyssey/excursions-module').then((m) => ({
    default: m.ExcursionsModule,
  }))
);
const FinanceModule = lazy(() =>
  import('./components/odyssey/finance-module').then((m) => ({
    default: m.FinanceModule,
  }))
);
const ProductsModule = lazy(() =>
  import('./components/odyssey/products-module').then((m) => ({
    default: m.ProductsModule,
  }))
);
const QuotesModule = lazy(() =>
  import('./components/odyssey/quotes-module').then((m) => ({
    default: m.QuotesModule,
  }))
);
const ReportsModule = lazy(() =>
  import('./components/odyssey/reports-module').then((m) => ({
    default: m.ReportsModule,
  }))
);
const SalesReservationsModule = lazy(() =>
  import('./components/odyssey/sales-reservations-module').then((m) => ({
    default: m.SalesReservationsModule,
  }))
);
const SettingsModule = lazy(() =>
  import('./components/odyssey/settings-module').then((m) => ({
    default: m.SettingsModule,
  }))
);
const SuppliersModule = lazy(() =>
  import('./components/odyssey/suppliers-module').then((m) => ({
    default: m.SuppliersModule,
  }))
);
const ToursModule = lazy(() =>
  import('./components/odyssey/tours-module').then((m) => ({
    default: m.ToursModule,
  }))
);
import {
  buildDiagnosticFromConfigOrError,
  executeConnectionDiagnostic,
  type ConnectionDiagnosticViewModel,
} from './lib/connectionDiagnostic';
import {
  formatFirebaseAuthError,
  isFirebaseAuthError,
  sendPasswordResetFirebaseEmail,
  sendVerificationEmailToUser,
  signInWithEmailPassword,
  signOutFirebase,
  subscribeFirebaseAuthState,
} from './lib/firebase';
import type { Excursion, SectionPath } from './lib/odyssey/data';
import { mapExcursaoRegistroToCalendarEvent } from './lib/odyssey/excursions';
import {
  hasPermission,
  odysseyClient,
  OdysseyServiceError,
} from './services/odysseyClient';
import type { AlertaOperacional, AuthUsuario } from './types/odyssey';

export default function App() {
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [user, setUser] = useState<AuthUsuario | null>(null);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [isTestingConnection, setIsTestingConnection] = useState(false);
  const [connectionDiagnostic, setConnectionDiagnostic] =
    useState<ConnectionDiagnosticViewModel | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);

  const [activePath, setActivePath] = useState<SectionPath>('/');
  const [excursionEvents, setExcursionEvents] = useState<Excursion[]>([]);
  const [alerts, setAlerts] = useState<AlertaOperacional[]>([]);
  const [autoOpenCreateExcursion, setAutoOpenCreateExcursion] = useState(false);
  const [createExcursionDate, setCreateExcursionDate] = useState<string | null>(null);
  const [detailExcursionId, setDetailExcursionId] = useState<string | null>(null);
  const [quotePrefill, setQuotePrefill] = useState<QuotePrefillFromLead | null>(null);
  const [salesContext, setSalesContext] = useState<{
    tab: 'vendas' | 'reservas';
    excursionId: string | null;
  } | null>(null);

  const interactiveLoginInFlightRef = useRef(false);

  const refreshExcursionSummary = useCallback(
    async (currentUser: AuthUsuario | null) => {
      if (!currentUser || !hasPermission(currentUser, 'excursoes:ler')) {
        setExcursionEvents([]);
        return;
      }
      try {
        const list = await odysseyClient.listarExcursoes();
        setExcursionEvents(
          Array.isArray(list)
            ? list.map((item, idx) =>
                mapExcursaoRegistroToCalendarEvent(item, idx)
              )
            : []
        );
      } catch {
        // Falhas no resumo não bloqueiam o painel; o módulo /excursoes exibe o erro detalhado.
      }
    },
    []
  );

  const refreshCurrentUser = useCallback(async () => {
    const me = await odysseyClient.getMe({ registrar_login: false });
    setUser(me.usuario);
    setSessionExpiresAt(me.sessao.expira_em);
  }, []);

  useEffect(() => {
    void refreshExcursionSummary(user);
  }, [user, refreshExcursionSummary]);

  useEffect(() => {
    const unsubscribeAuth = subscribeFirebaseAuthState((firebaseUser) => {
      if (interactiveLoginInFlightRef.current) {
        return;
      }

      if (!firebaseUser) {
        setUser(null);
        setSessionExpiresAt(null);
        setIsCheckingSession(false);
        return;
      }

      if (!firebaseUser.emailVerified) {
        void signOutFirebase().catch(() => {});
        setUser(null);
        setSessionExpiresAt(null);
        setIsCheckingSession(false);
        return;
      }

      const verifyRestoredSession = async () => {
        try {
          const me = await odysseyClient.getMe({ registrar_login: false });
          setUser(me.usuario);
          setSessionExpiresAt(me.sessao.expira_em);
          setAuthError(null);
        } catch (err) {
          await signOutFirebase().catch(() => {});
          setUser(null);
          setSessionExpiresAt(null);
          if (err instanceof OdysseyServiceError || err instanceof Error) {
            setAuthError(err.message);
          }
        } finally {
          setIsCheckingSession(false);
        }
      };

      void verifyRestoredSession();
    });

    return () => {
      unsubscribeAuth();
    };
  }, []);

  const handleTestConnection = async () => {
    setIsTestingConnection(true);
    setConnectionDiagnostic(null);
    setAuthError(null);
    setAuthInfo(null);
    try {
      const diagnostic = await executeConnectionDiagnostic(odysseyClient);
      setConnectionDiagnostic(diagnostic);
    } catch (err) {
      setConnectionDiagnostic(buildDiagnosticFromConfigOrError(err));
    } finally {
      setIsTestingConnection(false);
    }
  };

  const handleResetPassword = async (emailRaw: string) => {
    const cleanEmail = emailRaw.trim().toLowerCase();
    setAuthError(null);
    setAuthInfo(null);

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError(
        'Informe seu e-mail no campo acima para receber o link de redefinição de senha.'
      );
      return;
    }

    setIsSendingReset(true);
    try {
      await sendPasswordResetFirebaseEmail(cleanEmail);
      setAuthInfo(
        `Se existir uma conta ativa para ${cleanEmail}, enviamos um link de redefinição de senha para sua caixa de entrada.`
      );
    } catch (err) {
      if (isFirebaseAuthError(err)) {
        setAuthError(formatFirebaseAuthError(err));
      } else {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Não foi possível enviar o e-mail de redefinição de senha.'
        );
      }
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleEmailPasswordLogin = async (
    emailRaw: string,
    password: string
  ) => {
    setAuthError(null);
    setAuthInfo(null);
    setConnectionDiagnostic(null);

    const cleanEmail = emailRaw.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setAuthError('Informe um endereço de e-mail válido.');
      return;
    }
    if (!password) {
      setAuthError('Informe sua senha para acessar o sistema.');
      return;
    }

    setIsLoggingIn(true);
    interactiveLoginInFlightRef.current = true;
    let signedInFirebase = false;

    try {
      const firebaseUser = await signInWithEmailPassword(cleanEmail, password);
      signedInFirebase = true;

      if (!firebaseUser.emailVerified) {
        let verificationSent = false;
        try {
          await sendVerificationEmailToUser(firebaseUser);
          verificationSent = true;
        } catch {
          verificationSent = false;
        }
        await signOutFirebase().catch(() => {});
        signedInFirebase = false;
        setUser(null);
        setSessionExpiresAt(null);
        if (verificationSent) {
          setAuthInfo(
            `Seu e-mail (${firebaseUser.email || cleanEmail}) ainda não foi verificado. Enviamos agora um link de confirmação para sua caixa de entrada; confirme o link e tente entrar novamente.`
          );
        } else {
          setAuthError(
            `Seu e-mail (${firebaseUser.email || cleanEmail}) ainda não foi verificado no Firebase Authentication. Verifique sua caixa de entrada (inclusive spam) ou aguarde alguns minutos antes de tentar novamente.`
          );
        }
        return;
      }

      const origemDispositivo =
        typeof navigator !== 'undefined'
          ? navigator.userAgent.slice(0, 120)
          : 'React Web';

      const me = await odysseyClient.getMe({
        registrar_login: true,
        origem_dispositivo: origemDispositivo,
      });

      setUser(me.usuario);
      setSessionExpiresAt(me.sessao.expira_em);
      setAuthError(null);
      setAuthInfo(null);
    } catch (err) {
      if (signedInFirebase) {
        await signOutFirebase().catch(() => {});
      }

      if (isFirebaseAuthError(err)) {
        setAuthError(formatFirebaseAuthError(err));
      } else {
        if (err instanceof OdysseyServiceError) {
          setConnectionDiagnostic(buildDiagnosticFromConfigOrError(err));
        }
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Não foi possível validar seu acesso no Cloud Firestore.'
        );
      }

      setUser(null);
      setSessionExpiresAt(null);
    } finally {
      interactiveLoginInFlightRef.current = false;
      setIsLoggingIn(false);
      setIsCheckingSession(false);
    }
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    setAuthError(null);
    setAuthInfo(null);
    try {
      await odysseyClient.logout({
        motivo: 'Logout pelo usuário no frontend',
      });
    } catch {
      // prossegue com signOut mesmo em falha de auditoria
    } finally {
      await signOutFirebase().catch(() => {});
      setUser(null);
      setSessionExpiresAt(null);
      setExcursionEvents([]);
      setAlerts([]);
      setAutoOpenCreateExcursion(false);
      setCreateExcursionDate(null);
      setDetailExcursionId(null);
      setQuotePrefill(null);
      setSalesContext(null);
      setActivePath('/');
      setIsLoggingOut(false);
    }
  };

  if (!user) {
    return (
      <LoginView
        isCheckingSession={isCheckingSession}
        isLoggingIn={isLoggingIn}
        isSendingReset={isSendingReset}
        isTestingConnection={isTestingConnection}
        connectionDiagnostic={connectionDiagnostic}
        authError={authError}
        authInfo={authInfo}
        onEmailPasswordLogin={handleEmailPasswordLogin}
        onResetPassword={handleResetPassword}
        onTestConnection={handleTestConnection}
      />
    );
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#06111c] text-slate-300 text-xs">
          Carregando módulos do painel Odyssey Tur...
        </div>
      }
    >
      <AdministrationShell
        activePath={activePath}
        onNavigate={setActivePath}
        events={excursionEvents}
        alerts={alerts}
        user={user}
        sessionExpiresAt={sessionExpiresAt}
        isLoggingOut={isLoggingOut}
        onLogout={handleLogout}
        onRequestLogin={() => void handleLogout()}
      >
        <Suspense
          fallback={
            <main className="page-content">
              <div className="content-band py-12 text-center text-xs text-slate-400">
                Carregando módulo operacional...
              </div>
            </main>
          }
        >
          {activePath === '/' ? (
            <Dashboard
              user={user}
              events={excursionEvents}
              onNavigateSection={setActivePath}
              onAlertsLoaded={setAlerts}
              onCreateExcursion={(dateIso) => {
                setCreateExcursionDate(dateIso || null);
                setActivePath('/excursoes');
                setAutoOpenCreateExcursion(true);
              }}
              onViewExcursionDetails={(excursionId) => {
                setDetailExcursionId(excursionId);
                setActivePath('/excursoes');
              }}
              onReserveExcursion={
                hasPermission(user, 'reservas:escrever') ||
                hasPermission(user, 'reservas:ler')
                  ? (excursionId) => {
                      setSalesContext({ tab: 'reservas', excursionId });
                      setActivePath('/vendas');
                    }
                  : undefined
              }
            />
          ) : activePath === '/excursoes' ? (
            <ExcursionsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              onRequestLogin={() => void handleLogout()}
              onExcursionsChanged={() => {
                void refreshExcursionSummary(user);
              }}
              onNavigateToReservations={(excursionId) => {
                setSalesContext({ tab: 'reservas', excursionId });
                setActivePath('/vendas');
              }}
              autoOpenCreate={autoOpenCreateExcursion}
              initialCreateDate={createExcursionDate}
              onAutoOpenConsumed={() => {
                setAutoOpenCreateExcursion(false);
                setCreateExcursionDate(null);
              }}
              initialDetailExcursionId={detailExcursionId}
              onDetailContextConsumed={() => setDetailExcursionId(null)}
            />
          ) : activePath === '/passeios' ? (
            <ToursModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
            />
          ) : activePath === '/produtos' ? (
            <ProductsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
            />
          ) : activePath === '/clientes' ? (
            <ClientsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              onNavigateSection={setActivePath}
            />
          ) : activePath === '/crm' ? (
            <CrmModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              onCreateQuoteFromLead={(prefill) => {
                setQuotePrefill(prefill);
                setActivePath('/cotacoes');
              }}
            />
          ) : activePath === '/cotacoes' ? (
            <QuotesModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              initialPrefill={quotePrefill}
              onPrefillConsumed={() => setQuotePrefill(null)}
              onConvertedToSale={() => {
                setSalesContext({ tab: 'vendas', excursionId: null });
                setActivePath('/vendas');
              }}
            />
          ) : activePath === '/vendas' ? (
            <SalesReservationsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              initialTab={salesContext?.tab ?? 'vendas'}
              initialExcursionId={salesContext?.excursionId ?? null}
              onContextConsumed={() => setSalesContext(null)}
              onExcursionsChanged={() => {
                void refreshExcursionSummary(user);
              }}
            />
          ) : activePath === '/financeiro' ? (
            <FinanceModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
            />
          ) : activePath === '/fornecedores' ? (
            <SuppliersModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
            />
          ) : activePath === '/relatorios' ? (
            <ReportsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
            />
          ) : (
            <SettingsModule
              user={user}
              onBackToDashboard={() => setActivePath('/')}
              onRequestLogin={() => void handleLogout()}
              onCurrentUserUpdated={refreshCurrentUser}
            />
          )}
        </Suspense>
      </AdministrationShell>
    </Suspense>
  );
}
