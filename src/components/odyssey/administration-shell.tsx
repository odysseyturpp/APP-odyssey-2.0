import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell,
  BriefcaseBusiness,
  Building2,
  Bus,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  FileSpreadsheet,
  Handshake,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Menu,
  PackageSearch,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Tickets,
  UserRound,
  Wallet,
} from 'lucide-react';
import {
  dateLabel,
  filterEvents,
  sectionNames,
  sectionPermissions,
  type Excursion,
  type SectionPath,
} from '../../lib/odyssey/data';
import { hasAnyPermission } from '../../services/odysseyClient';
import type { AlertaOperacional, AuthUsuario } from '../../types/odyssey';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { EventDetails } from './event-details';

const navItems = [
  { path: '/', icon: LayoutDashboard, group: 'PRINCIPAL' },
  { path: '/excursoes', icon: Bus },
  { path: '/produtos', icon: PackageSearch },
  { path: '/clientes', icon: UserRound },
  { path: '/crm', icon: Handshake, group: 'COMERCIAL' },
  { path: '/cotacoes', icon: FileSpreadsheet },
  { path: '/vendas', icon: Tickets },
  { path: '/financeiro', icon: Wallet, group: 'GESTÃO' },
  { path: '/fornecedores', icon: Building2 },
  { path: '/relatorios', icon: ChartNoAxesCombined },
  { path: '/configuracoes', icon: Settings2, group: 'ADMINISTRAÇÃO' },
] satisfies Array<{
  path: SectionPath;
  icon: typeof Bus;
  group?: string;
}>;

const mobilePrimaryPaths: SectionPath[] = [
  '/',
  '/excursoes',
  '/crm',
  '/vendas',
];

const mobileBottomTabs: Array<{
  path: SectionPath;
  label: string;
  icon: typeof Bus;
}> = [
  { path: '/', label: 'Início', icon: LayoutDashboard },
  { path: '/excursoes', label: 'Excursões', icon: Bus },
  { path: '/crm', label: 'CRM', icon: BriefcaseBusiness },
  { path: '/vendas', label: 'Vendas', icon: Tickets },
];

interface AdministrationShellProps {
  activePath: SectionPath;
  onNavigate: (path: SectionPath) => void;
  events?: Excursion[];
  alerts?: AlertaOperacional[];
  user: AuthUsuario | null;
  sessionExpiresAt: string | null;
  isLoggingOut?: boolean;
  onLogout: () => void;
  onRequestLogin: () => void;
  children: ReactNode;
}

function getInitials(nameOrEmail: string): string {
  const parts = nameOrEmail.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return nameOrEmail.slice(0, 2).toUpperCase() || 'OT';
}

function formatPerfil(perfil: AuthUsuario['perfil']): string {
  switch (perfil) {
    case 'PROPRIETARIO_MASTER':
      return 'Proprietário Master';
    case 'ADMINISTRADOR':
      return 'Administrador';
    case 'SOCIO':
      return 'Sócio';
    case 'FINANCEIRO':
      return 'Financeiro';
    case 'OPERACIONAL':
      return 'Operacional';
    case 'CONSULTA':
      return 'Consulta';
  }
}

export function AdministrationShell({
  activePath,
  onNavigate,
  events = [],
  alerts = [],
  user,
  sessionExpiresAt,
  isLoggingOut = false,
  onLogout,
  onRequestLogin,
  children,
}: AdministrationShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selectedEvent, setSelectedEvent] = useState<Excursion | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [today, setToday] = useState<Date>(() => new Date());

  useEffect(() => {
    setToday(new Date());
  }, []);

  useEffect(() => {
    setMobileOpen(false);
  }, [activePath]);

  useEffect(() => {
    if (!mobileOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [mobileOpen]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setSearchOpen((open) => !open);
      } else if (event.key === 'Escape' && mobileOpen) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen]);

  const title = sectionNames[activePath] ?? 'Odyssey Tur';
  const results = filterEvents(events, 'all', 'all', query).slice(0, 8);
  const isSecondaryRouteActive = !mobilePrimaryPaths.includes(activePath);

  const handleSelectNav = (path: SectionPath) => {
    onNavigate(path);
    setMobileOpen(false);
  };

  const displayName = user
    ? user.nome_completo || `@${user.username}`
    : 'Sessão não iniciada';
  const formattedExpiry = sessionExpiresAt
    ? new Date(sessionExpiresAt).toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : null;
  const displayRole = user
    ? `${formatPerfil(user.perfil)}${formattedExpiry ? ` · até ${formattedExpiry}` : ''}`
    : 'Acesso não autenticado';
  const displayInitials = user
    ? getInitials(user.nome_completo || user.username || user.email || 'OT')
    : 'OT';

  return (
    <div
      className={`app-shell${collapsed ? ' collapsed' : ''}${mobileOpen ? ' mobile-open' : ''}`}
    >
      {mobileOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className="sidebar" aria-label="Navegação principal">
        <button
          type="button"
          onClick={() => handleSelectNav('/')}
          className="brand text-left bg-transparent border-0"
          aria-label="Odyssey Tur — Visão geral"
        >
          <div className="brand-full">
            <img
              src="/assets/aistudio/nome_e_logo_sem_fundo_61d70353.png"
              alt="Odyssey Tur"
              referrerPolicy="no-referrer"
              className="brand-logo-img"
            />
          </div>
          <img
            src="/assets/aistudio/perfil_3b9e45de.jpeg"
            alt="Odyssey Tur"
            referrerPolicy="no-referrer"
            className="brand-emblem"
          />
          <span className="sr-only">Odyssey Tur — Gestão de viagens</span>
        </button>

        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const requiredPerms = sectionPermissions[item.path];
            const isRestricted =
              Boolean(user) &&
              requiredPerms.length > 0 &&
              !hasAnyPermission(user, requiredPerms);

            return (
              <div key={item.path}>
                {'group' in item && item.group && (
                  <div className="nav-label">{item.group}</div>
                )}
                <button
                  type="button"
                  onClick={() => handleSelectNav(item.path)}
                  className={`nav-link${activePath === item.path ? ' active' : ''}`}
                  aria-current={activePath === item.path ? 'page' : undefined}
                  title={collapsed ? sectionNames[item.path] : undefined}
                >
                  <item.icon strokeWidth={1.6} />
                  <span className="nav-text">{sectionNames[item.path]}</span>
                  {isRestricted && !collapsed && (
                    <Lock
                      size={12}
                      className="ml-auto opacity-60"
                      aria-label="Restrito por RBAC"
                    />
                  )}
                </button>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <div className="sidebar-help">
            <CircleHelp size={18} />
            <div>
              Gestão centralizada
              <small>Odyssey Tur · Agência & Excursões</small>
            </div>
          </div>
          <Button
            className="sidebar-collapse"
            variant="navigation"
            title={
              mobileOpen
                ? 'Fechar menu'
                : collapsed
                  ? 'Expandir menu'
                  : 'Recolher menu'
            }
            onClick={() => {
              if (window.innerWidth <= 767) setMobileOpen(false);
              else setCollapsed(!collapsed);
            }}
          >
            {collapsed ? <PanelLeftOpen /> : <PanelLeftClose />}
            <span className="collapse-label">
              {mobileOpen ? 'Fechar menu' : 'Recolher menu'}
            </span>
          </Button>
        </div>
      </aside>

      <div className="main-shell">
        <header className="topbar">
          <div className="topbar-title">
            <Button
              variant="ghost"
              size="icon"
              className="mobile-trigger"
              aria-label="Abrir menu"
              aria-expanded={mobileOpen}
              onClick={() => setMobileOpen(true)}
            >
              <Menu size={20} />
            </Button>
            <img
              src="/assets/aistudio/perfil_3b9e45de.jpeg"
              alt="Odyssey Tur"
              referrerPolicy="no-referrer"
              className="mobile-brand-mark"
            />
            <LayoutDashboard
              size={16}
              className="desktop-topbar-icon"
              aria-hidden="true"
            />
            <span className="topbar-title-text">
              <small className="topbar-brand-kicker">Odyssey Tur</small>
              <span className="topbar-page-name">{title}</span>
            </span>
          </div>

          <div className="topbar-tools">
            <span className="topbar-date">
              <CalendarDays size={13} />
              {dateLabel(today, "EEE, dd 'de' MMM")}
            </span>

            <Button
              variant="outline"
              className="search-trigger"
              onClick={() => setSearchOpen(true)}
              aria-label="Buscar excursões"
            >
              <Search size={18} />
              <span>Buscar excursão...</span>
              <kbd>⌘ K</kbd>
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Notificações"
                  className="topbar-icon-btn text-muted-foreground relative"
                >
                  <Bell size={19} />
                  {alerts.length > 0 && (
                    <span
                      className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-400"
                      aria-hidden="true"
                    />
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="notification-panel w-80">
                <h3>Alertas operacionais ({alerts.length})</h3>
                {alerts.length > 0 ? (
                  <div className="divide-y divide-white/10 mt-1">
                    {alerts.map((alerta) => (
                      <DropdownMenuItem
                        key={alerta.id}
                        className="flex flex-col items-start gap-0.5 py-2.5 cursor-pointer"
                        onSelect={() => {
                          const target = alerta.destino_rota as SectionPath;
                          if (target in sectionNames) {
                            handleSelectNav(target);
                          }
                        }}
                      >
                        <span className="text-xs font-medium text-slate-100">
                          {alerta.titulo}
                        </span>
                        <span className="text-[11px] text-slate-400">
                          {alerta.tipo} · Clique para abrir
                        </span>
                      </DropdownMenuItem>
                    ))}
                  </div>
                ) : (
                  <p>
                    <strong>Nenhum aviso ativo no momento.</strong> Os alertas
                    financeiros, reservas e follow-ups aparecerão aqui.
                  </p>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            <span className="account-divider" />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="account-button"
                  aria-label="Menu da conta"
                >
                  <span className="avatar">{displayInitials}</span>
                  <span className="account-text">
                    {displayName}
                    <small className="inline-flex items-center gap-1">
                      {user ? (
                        <ShieldCheck
                          size={10}
                          className="text-emerald-400"
                          aria-hidden="true"
                        />
                      ) : (
                        <ShieldAlert
                          size={10}
                          className="text-amber-400"
                          aria-hidden="true"
                        />
                      )}
                      {displayRole}
                    </small>
                  </span>
                  <ChevronDown className="account-chevron" size={13} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => setAccountOpen(true)}>
                  <UserRound />
                  Meu perfil
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => handleSelectNav('/configuracoes')}
                >
                  <SlidersHorizontal />
                  Configurações
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                {user ? (
                  <DropdownMenuItem
                    disabled={isLoggingOut}
                    onSelect={() => onLogout()}
                  >
                    <LogOut />
                    {isLoggingOut ? 'Saindo...' : 'Encerrar sessão'}
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => onRequestLogin()}>
                    <LogIn />
                    Entrar no sistema
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            {user ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLoggingOut}
                onClick={onLogout}
                aria-label="Encerrar sessão"
                className="desktop-auth-button h-8 px-2.5 text-[11px] shrink-0 whitespace-nowrap"
              >
                <LogOut size={13} />
                <span>{isLoggingOut ? 'Saindo...' : 'Sair'}</span>
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                onClick={onRequestLogin}
                aria-label="Entrar no sistema"
                className="desktop-auth-button h-8 px-2.5 text-[11px] shrink-0 whitespace-nowrap"
              >
                <LogIn size={13} />
                <span>Entrar</span>
              </Button>
            )}
          </div>
        </header>

        {children}

        <nav
          className="mobile-bottom-nav"
          aria-label="Atalhos principais mobile"
        >
          {mobileBottomTabs.map((tab) => {
            const isActive = !mobileOpen && activePath === tab.path;
            return (
              <button
                key={tab.path}
                type="button"
                className={`mobile-tab${isActive ? ' active' : ''}`}
                onClick={() => handleSelectNav(tab.path)}
                aria-current={isActive ? 'page' : undefined}
              >
                <tab.icon size={20} strokeWidth={isActive ? 2.1 : 1.7} />
                <span>{tab.label}</span>
              </button>
            );
          })}
          <button
            type="button"
            className={`mobile-tab${mobileOpen || isSecondaryRouteActive ? ' active' : ''}`}
            onClick={() => setMobileOpen(true)}
            aria-expanded={mobileOpen}
            aria-label="Mais opções do menu"
          >
            <Menu
              size={20}
              strokeWidth={mobileOpen || isSecondaryRouteActive ? 2.1 : 1.7}
            />
            <span>Mais</span>
          </button>
        </nav>
      </div>

      <Dialog open={searchOpen} onOpenChange={setSearchOpen}>
        <DialogContent>
          <DialogTitle>Buscar excursões</DialogTitle>
          <DialogDescription>
            Consulte as excursões e destinos cadastrados no sistema.
          </DialogDescription>
          <input
            className="search-input"
            aria-label="Destino ou excursão"
            placeholder="Buscar destino ou excursão..."
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="search-results">
            {results.length ? (
              results.map((event) => (
                <Button
                  variant="ghost"
                  key={event.id}
                  onClick={() => {
                    setSearchOpen(false);
                    setSelectedEvent(event);
                  }}
                >
                  <Bus />
                  <span>
                    {event.name}
                    <small>
                      {dateLabel(
                        new Date(`${event.date}T12:00:00`),
                        "dd 'de' MMMM"
                      )}{' '}
                      · {event.destination}
                    </small>
                  </span>
                  <ChevronRight />
                </Button>
              ))
            ) : (
              <div className="empty-state">
                <Search />
                <h3>
                  {events.length === 0
                    ? 'Nenhuma excursão cadastrada.'
                    : 'Nenhum registro encontrado.'}
                </h3>
                <p>
                  {events.length === 0
                    ? 'Os dados aparecerão aqui após os primeiros cadastros.'
                    : 'Tente outro destino ou termo de busca.'}
                </p>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={accountOpen} onOpenChange={setAccountOpen}>
        <DialogContent>
          <DialogTitle>Meu perfil</DialogTitle>
          <DialogDescription>
            {user
              ? 'Sessão autenticada com e-mail e senha (Firebase Auth) e validada no Cloud Firestore.'
              : 'Sessão não iniciada no sistema.'}
          </DialogDescription>

          {user ? (
            <div className="space-y-4">
              <div className="detail-grid">
                <div>
                  <UserRound />
                  <span>
                    Nome
                    <strong>{user.nome_completo || `@${user.username}`}</strong>
                  </span>
                </div>
                <div>
                  <ShieldCheck />
                  <span>
                    Perfil de acesso
                    <strong>{formatPerfil(user.perfil)}</strong>
                  </span>
                </div>
              </div>
              <div className="text-sm sm:text-xs text-slate-300 space-y-1.5">
                <p>
                  <strong className="text-slate-100">Usuário:</strong> @{user.username}
                </p>
                {user.email && (
                  <p>
                    <strong className="text-slate-100">E-mail:</strong> {user.email}
                  </p>
                )}
                {sessionExpiresAt && (
                  <p>
                    <strong className="text-slate-100">Sessão válida até:</strong>{' '}
                    {new Date(sessionExpiresAt).toLocaleString('pt-BR')}
                  </p>
                )}
                <p>
                  <strong className="text-slate-100">Permissões RBAC:</strong>{' '}
                  {user.permissoes.join(', ')}
                </p>
              </div>
              <div className="form-footer">
                <Button
                  variant="outline"
                  disabled={isLoggingOut}
                  onClick={() => {
                    setAccountOpen(false);
                    onLogout();
                  }}
                >
                  <LogOut />
                  {isLoggingOut ? 'Saindo...' : 'Encerrar sessão'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="demo-notice">
                Nenhum usuário autenticado no momento. Informe suas credenciais
                para acessar os módulos operacionais.
              </p>
              <div className="form-footer">
                <Button
                  onClick={() => {
                    setAccountOpen(false);
                    onRequestLogin();
                  }}
                >
                  <LogIn />
                  Entrar no sistema
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <EventDetails
        event={selectedEvent}
        onClose={() => setSelectedEvent(null)}
      />
    </div>
  );
}
