import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  Lock,
  LogIn,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  UserX,
} from 'lucide-react';
import {
  ALL_GRANULAR_PERMISSIONS,
  buildSalvarUsuarioPayload,
  createDefaultUserFormState,
  formatLastLoginPtBr,
  parseCustomPermissions,
  PERFIL_DESCRIPTIONS,
  PERFIL_LABELS,
  PERMISSION_CATALOG,
  PERMISSOES_POR_PERFIL,
  resolveEffectivePermissions,
  userFormStateFromRecord,
  validateAuthorizedEmail,
  validateUsernameFormat,
  type GranularPermission,
  type UserFormState,
} from '../../lib/odyssey/users';
import {
  odysseyClient,
  type OdysseyClient,
} from '../../services/odysseyClient';
import type {
  AuthUsuario,
  PerfilUsuario,
  UsuarioSistema,
} from '../../types/odyssey';
import { Button } from '../ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '../ui/dialog';

export interface UsersModuleProps {
  user: AuthUsuario | null;
  client?: Pick<
    OdysseyClient,
    'listarUsuarios' | 'salvarUsuario' | 'revogarSessoesUsuario'
  >;
  onBackToDashboard: () => void;
  onRequestLogin?: () => void;
  onCurrentUserUpdated?: () => void | Promise<void>;
  initialUsers?: UsuarioSistema[];
  initialError?: string | null;
  embedded?: boolean;
}

const PERFIS_FILTRO: PerfilUsuario[] = [
  'PROPRIETARIO_MASTER',
  'ADMINISTRADOR',
  'SOCIO',
  'FINANCEIRO',
  'OPERACIONAL',
  'CONSULTA',
];

const PERFIS_GERENCIAVEIS: PerfilUsuario[] = [
  'ADMINISTRADOR',
  'SOCIO',
  'FINANCEIRO',
  'OPERACIONAL',
  'CONSULTA',
];

function isFullAccessProfile(perfil: PerfilUsuario): boolean {
  return perfil === 'PROPRIETARIO_MASTER' || perfil === 'ADMINISTRADOR';
}

export function UsersModule({
  user,
  client = odysseyClient,
  onBackToDashboard,
  onRequestLogin,
  onCurrentUserUpdated,
  initialUsers,
  initialError = null,
  embedded = false,
}: UsersModuleProps) {
  const isOwner = user?.perfil === 'PROPRIETARIO_MASTER';
  const isAdmin = user
    ? isFullAccessProfile(user.perfil) &&
      Array.isArray(user.permissoes) &&
      user.permissoes.includes('*')
    : false;

  const [users, setUsers] = useState<UsuarioSistema[]>(initialUsers ?? []);
  const [isLoading, setIsLoading] = useState(
    Boolean(isAdmin && initialUsers === undefined)
  );
  const [listError, setListError] = useState<string | null>(initialError);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ATIVO' | 'INATIVO'>(
    'ALL'
  );
  const [perfilFilter, setPerfilFilter] = useState<'ALL' | PerfilUsuario>('ALL');

  // Modal Criar / Editar Usuário
  const [formOpen, setFormOpen] = useState(false);
  const [formState, setFormState] = useState<UserFormState>(() =>
    createDefaultUserFormState()
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingUser, setIsSavingUser] = useState(false);

  // Modal Revogar Acessos
  const [revokeTarget, setRevokeTarget] = useState<UsuarioSistema | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [isRevokingAccess, setIsRevokingAccess] = useState(false);

  const [togglingUserId, setTogglingUserId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setIsLoading(true);
    setListError(null);
    try {
      const list = await client.listarUsuarios();
      setUsers(Array.isArray(list) ? list : []);
    } catch (err) {
      setListError(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar os usuários do sistema.'
      );
    } finally {
      setIsLoading(false);
    }
  }, [client, isAdmin]);

  useEffect(() => {
    if (isAdmin && initialUsers === undefined) {
      void loadUsers();
    }
  }, [isAdmin, initialUsers, loadUsers]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'ALL' && u.status !== statusFilter) return false;
      if (perfilFilter !== 'ALL' && u.perfil !== perfilFilter) return false;
      if (!q) return true;
      const haystack = `${u.nome_completo} ${u.username} ${u.email}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [users, searchQuery, statusFilter, perfilFilter]);

  const summary = useMemo(() => {
    const total = users.length;
    const ativos = users.filter((u) => u.status === 'ATIVO').length;
    const inativos = users.filter((u) => u.status === 'INATIVO').length;
    const adminsAtivos = users.filter(
      (u) => isFullAccessProfile(u.perfil) && u.status === 'ATIVO'
    ).length;
    return { total, ativos, inativos, adminsAtivos };
  }, [users]);

  const editableRoles = useMemo<PerfilUsuario[]>(() => {
    if (formState.perfil === 'PROPRIETARIO_MASTER') {
      return ['PROPRIETARIO_MASTER'];
    }
    if (isOwner) {
      return PERFIS_GERENCIAVEIS;
    }
    // Plain ADMINISTRADOR cannot create/promote another ADMINISTRADOR
    return formState.id && formState.perfil === 'ADMINISTRADOR'
      ? PERFIS_GERENCIAVEIS
      : PERFIS_GERENCIAVEIS.filter((p) => p !== 'ADMINISTRADOR');
  }, [formState.id, formState.perfil, isOwner]);

  const openCreateModal = () => {
    setFormState(createDefaultUserFormState());
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (target: UsuarioSistema) => {
    setFormState(userFormStateFromRecord(target));
    setFormError(null);
    setFormOpen(true);
  };

  const openRevokeModal = (target: UsuarioSistema) => {
    setRevokeTarget(target);
    setRevokeReason('');
    setRevokeError(null);
  };

  const handlePerfilChange = (nextPerfil: PerfilUsuario) => {
    setFormState((prev) => ({
      ...prev,
      perfil: nextPerfil,
      selectedPermissions: isFullAccessProfile(nextPerfil)
        ? [...ALL_GRANULAR_PERMISSIONS]
        : (PERMISSOES_POR_PERFIL[nextPerfil].filter(
            (p): p is GranularPermission => p !== '*'
          ) ?? []),
    }));
  };

  const handleTogglePermission = (perm: GranularPermission) => {
    if (isFullAccessProfile(formState.perfil)) return;
    setFormState((prev) => {
      const exists = prev.selectedPermissions.includes(perm);
      return {
        ...prev,
        selectedPermissions: exists
          ? prev.selectedPermissions.filter((item) => item !== perm)
          : [...prev.selectedPermissions, perm],
      };
    });
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setActionError(null);

    const nomeTrim = formState.nome_completo.trim();
    if (nomeTrim.length < 3) {
      setFormError('Informe o nome completo do colaborador.');
      return;
    }

    const emailErr = validateAuthorizedEmail(formState.email);
    if (emailErr) {
      setFormError(emailErr);
      return;
    }

    const userErr = validateUsernameFormat(formState.username);
    if (userErr) {
      setFormError(userErr);
      return;
    }

    setIsSavingUser(true);
    try {
      const payload = buildSalvarUsuarioPayload(formState);
      const saved = await client.salvarUsuario(payload);
      setUsers((prev) => {
        const exists = prev.some((u) => u.id === saved.id);
        return exists
          ? prev.map((u) => (u.id === saved.id ? saved : u))
          : [saved, ...prev];
      });
      setFormOpen(false);
      setFeedbackMessage(
        formState.id
          ? `Usuário ${saved.email} atualizado com sucesso.`
          : `E-mail ${saved.email} autorizado com acesso imediato.`
      );
      if (user && saved.id === user.id && onCurrentUserUpdated) {
        await onCurrentUserUpdated();
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar os dados do usuário.'
      );
    } finally {
      setIsSavingUser(false);
    }
  };

  const handleToggleUserStatus = async (target: UsuarioSistema) => {
    setActionError(null);
    setFeedbackMessage(null);
    const nextStatus = target.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    setTogglingUserId(target.id);
    try {
      const updated = await client.salvarUsuario({
        id: target.id,
        nome_completo: target.nome_completo,
        username: target.username,
        email: target.email || '',
        perfil: target.perfil,
        permissoes_customizadas_json: target.permissoes_customizadas_json,
        status: nextStatus,
      });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setFeedbackMessage(
        nextStatus === 'ATIVO'
          ? `Acesso de ${updated.email || `@${updated.username}`} reativado.`
          : `Usuário ${updated.email || `@${updated.username}`} desativado e sessões revogadas.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : 'Não foi possível alterar o status do usuário.'
      );
    } finally {
      setTogglingUserId(null);
    }
  };

  const handleRevokeAccessSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    setRevokeError(null);
    setActionError(null);

    setIsRevokingAccess(true);
    try {
      const res = await client.revogarSessoesUsuario({
        id_usuario: revokeTarget.id,
        motivo: revokeReason.trim() || undefined,
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === res.usuario.id ? res.usuario : u))
      );
      setRevokeTarget(null);
      setFeedbackMessage(
        `Acessos de ${res.usuario.email || `@${res.usuario.username}`} revogados com efeito imediato.`
      );
    } catch (err) {
      setRevokeError(
        err instanceof Error
          ? err.message
          : 'Não foi possível revogar os acessos do usuário.'
      );
    } finally {
      setIsRevokingAccess(false);
    }
  };

  if (!user) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <Lock size={14} />
              ADMINISTRAÇÃO E SEGURANÇA
            </div>
            <h1>Usuários e permissões</h1>
            <p>
              Gerencie os acessos dos colaboradores, perfis operacionais e
              permissões granulares.
            </p>
          </div>
          <div className="welcome-actions flex-wrap">
            <Button type="button" variant="outline" onClick={onBackToDashboard}>
              <ArrowLeft />
              Voltar ao painel
            </Button>
          </div>
        </div>

        <section className="content-band" aria-label="Autenticação necessária">
          <div className="empty-state">
            <Lock size={28} />
            <h3>Autenticação necessária</h3>
            <p>
              Entre com uma conta de Administrador para gerenciar usuários e
              permissões da agência.
            </p>
            {onRequestLogin && (
              <Button type="button" onClick={onRequestLogin}>
                <LogIn size={16} />
                Entrar no sistema
              </Button>
            )}
          </div>
        </section>
      </main>
    );
  }

  if (!isAdmin) {
    return (
      <main className="page-content">
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <Lock size={14} />
              CONTROLE DE ACESSO RBAC
            </div>
            <h1>Usuários e permissões</h1>
            <p>Área restrita à administração do Odyssey Tur.</p>
          </div>
          <div className="welcome-actions flex-wrap">
            <Button type="button" variant="outline" onClick={onBackToDashboard}>
              <ArrowLeft />
              Voltar ao painel
            </Button>
          </div>
        </div>

        <section className="content-band" aria-label="Acesso negado">
          <div className="empty-state">
            <Lock size={28} />
            <h3>Acesso restrito ao perfil Administrador</h3>
            <p>
              Seu perfil atual ({PERFIL_LABELS[user.perfil]}) não tem permissão
              para gerenciar credenciais, perfis ou permissões de usuários.
            </p>
          </div>
        </section>
      </main>
    );
  }

  const Wrapper = embedded ? 'div' : 'main';

  return (
    <Wrapper className={embedded ? 'space-y-4' : 'page-content'}>
      {embedded ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-100">Usuários e permissões</h2>
            <p className="text-xs text-slate-400">
              Autorize os e-mails da equipe, ajuste perfis e revogue sessões.
            </p>
          </div>
          <Button type="button" size="sm" onClick={openCreateModal}>
            <UserPlus size={14} />
            Novo usuário
          </Button>
        </div>
      ) : (
        <div className="welcome-row">
          <div>
            <div className="eyebrow">
              <ShieldCheck size={14} />
              ADMINISTRAÇÃO E CONTROLE DE ACESSO
            </div>
            <h1>Usuários e permissões</h1>
            <p>
              Autorize os e-mails da equipe, atribua perfis operacionais, ajuste
              permissões granulares e revogue acessos com efeito imediato.
            </p>
          </div>

          <div className="welcome-actions flex-wrap">
            <Button type="button" variant="outline" onClick={onBackToDashboard}>
              <ArrowLeft />
              Voltar ao painel
            </Button>
            <Button type="button" onClick={openCreateModal}>
              <UserPlus />
              Novo usuário
            </Button>
          </div>
        </div>
      )}

      {/* Indicadores rápidos */}
      <section className="metrics" aria-label="Resumo de usuários">
        <div className="metric">
          <div className="metric-label">
            Usuários cadastrados
            <Users strokeWidth={1.7} />
          </div>
          <div className="metric-value tabular-nums">{summary.total}</div>
          <div className="metric-caption">Contas registradas no sistema</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Contas ativas
            <UserCheck strokeWidth={1.7} />
          </div>
          <div className="metric-value tabular-nums">{summary.ativos}</div>
          <div className="metric-caption">Liberadas para login</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Contas inativas
            <UserX strokeWidth={1.7} />
          </div>
          <div className="metric-value tabular-nums">{summary.inativos}</div>
          <div className="metric-caption">Bloqueadas administrativamente</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Administradores ativos
            <ShieldCheck strokeWidth={1.7} />
          </div>
          <div className="metric-value tabular-nums">{summary.adminsAtivos}</div>
          <div className="metric-caption">Gestão total do painel</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Autenticação
            <ShieldCheck strokeWidth={1.7} />
          </div>
          <div className="metric-value text-[15px]">Firebase Auth</div>
          <div className="metric-caption">E-mail e senha + allowlist</div>
        </div>
        <div className="metric">
          <div className="metric-label">
            Armazenamento
            <RefreshCw strokeWidth={1.7} />
          </div>
          <div className="metric-value text-[15px]">Firestore</div>
          <div className="metric-caption">RBAC auditado no backend</div>
        </div>
      </section>

      {feedbackMessage && (
        <div
          role="status"
          className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-emerald-400/25 bg-emerald-500/10 backdrop-blur-md px-4 py-3 text-sm text-emerald-100"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2
              size={18}
              className="mt-0.5 shrink-0 text-emerald-400"
            />
            <span>{feedbackMessage}</span>
          </div>
          <button
            type="button"
            className="text-xs font-medium text-emerald-300 hover:text-emerald-100 underline min-h-8 px-2 cursor-pointer"
            onClick={() => setFeedbackMessage(null)}
          >
            Dispensar
          </button>
        </div>
      )}

      {(listError || actionError) && (
        <div
          role="alert"
          className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-red-400/25 bg-red-500/10 backdrop-blur-md px-4 py-3 text-sm text-red-100"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle
              size={18}
              className="mt-0.5 shrink-0 text-red-400"
            />
            <span>{actionError || listError}</span>
          </div>
          {listError && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadUsers()}
            >
              <RefreshCw size={14} />
              Tentar novamente
            </Button>
          )}
        </div>
      )}

      {/* Barra de busca e filtros */}
      <section className="content-band mb-5" aria-label="Filtros de usuários">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="lg:col-span-2">
            <label
              htmlFor="usr-filter-busca"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Buscar colaborador
            </label>
            <div className="relative">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
              />
              <input
                id="usr-filter-busca"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nome, @usuário ou e-mail..."
                className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 pl-9 pr-3 text-sm sm:text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="usr-filter-perfil"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Perfil
            </label>
            <select
              id="usr-filter-perfil"
              value={perfilFilter}
              onChange={(e) =>
                setPerfilFilter(e.target.value as 'ALL' | PerfilUsuario)
              }
              className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
            >
              <option value="ALL">Todos os perfis</option>
              {PERFIS_FILTRO.map((p) => (
                <option key={p} value={p}>
                  {PERFIL_LABELS[p]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="usr-filter-status"
              className="block text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1.5"
            >
              Situação
            </label>
            <select
              id="usr-filter-status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'ALL' | 'ATIVO' | 'INATIVO')
              }
              className="w-full min-h-11 sm:min-h-9 rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm sm:text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
            >
              <option value="ALL">Ativos e inativos</option>
              <option value="ATIVO">Somente ativos</option>
              <option value="INATIVO">Somente inativos</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            {(searchQuery || statusFilter !== 'ALL' || perfilFilter !== 'ALL') && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => {
                  setSearchQuery('');
                  setStatusFilter('ALL');
                  setPerfilFilter('ALL');
                }}
              >
                Limpar
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Atualizar lista de usuários"
              className="min-h-11 min-w-11 sm:min-h-9 sm:min-w-9 ml-auto sm:ml-0"
              disabled={isLoading}
              onClick={() => void loadUsers()}
            >
              <RefreshCw
                size={15}
                className={isLoading ? 'animate-spin' : undefined}
              />
            </Button>
          </div>
        </div>
      </section>

      {/* Tabela / Cards de Usuários */}
      <section className="content-band" aria-label="Lista de usuários">
        <div className="section-heading mb-4">
          <div>
            <h2>
              <Users />
              Colaboradores autorizados
            </h2>
            <p>
              {isLoading
                ? 'Carregando usuários do Cloud Firestore...'
                : `${filteredUsers.length} ${
                    filteredUsers.length === 1
                      ? 'usuário exibido'
                      : 'usuários exibidos'
                  }`}
            </p>
          </div>
        </div>

        {isLoading && users.length === 0 ? (
          <div className="empty-state">
            <Loader2 size={26} className="animate-spin" />
            <h3>Carregando usuários...</h3>
            <p>Consultando contas e perfis autorizados no backend.</p>
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="empty-state">
            <Users size={28} />
            <h3>Nenhum usuário encontrado.</h3>
            <p>
              {users.length === 0
                ? 'Cadastre o primeiro colaborador clicando em Novo usuário.'
                : 'Ajuste os filtros de busca para visualizar outros cadastros.'}
            </p>
            {users.length === 0 && (
              <Button type="button" onClick={openCreateModal}>
                <Plus size={16} />
                Novo usuário
              </Button>
            )}
          </div>
        ) : (
          <>
            {/* Tabela Desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-xs font-medium uppercase tracking-wider text-slate-400">
                    <th className="py-2.5 pr-4">Colaborador</th>
                    <th className="py-2.5 pr-4">Usuário</th>
                    <th className="py-2.5 pr-4">Perfil e permissões</th>
                    <th className="py-2.5 pr-4">Situação</th>
                    <th className="py-2.5 pr-4">Último acesso</th>
                    <th className="py-2.5 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredUsers.map((item) => {
                    const effective = resolveEffectivePermissions(
                      item.perfil,
                      item.permissoes_customizadas_json
                    );
                    const customDiff = parseCustomPermissions(
                      item.permissoes_customizadas_json
                    );
                    const fullAccess = isFullAccessProfile(item.perfil);
                    const hasCustom =
                      !fullAccess &&
                      (customDiff.conceder.length > 0 ||
                        customDiff.revogar.length > 0);
                    const isSelf = user.id === item.id;
                    const isMasterRow = item.perfil === 'PROPRIETARIO_MASTER';
                    const canEditRow = !isMasterRow || (isOwner && isSelf);
                    const canResetRow = !isMasterRow || (isOwner && isSelf);
                    const canToggleStatusRow = !isMasterRow;
                    const isToggling = togglingUserId === item.id;

                    return (
                      <tr
                        key={item.id}
                        className="align-middle transition-colors duration-200 hover:bg-white/[0.03]"
                      >
                        <td className="py-3 pr-4">
                          <div className="font-semibold text-slate-100">
                            {item.nome_completo}
                            {isSelf && (
                              <span className="ml-1.5 text-[11px] font-medium text-sky-400">
                                (Você)
                              </span>
                            )}
                          </div>
                          {item.email && (
                            <div className="text-[11px] text-slate-400">
                              {item.email}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4 font-mono text-[12px] text-slate-200">
                          @{item.username}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-100">
                            {PERFIL_LABELS[item.perfil]}
                          </div>
                          <div className="text-[11px] text-slate-400 tabular-nums">
                            {fullAccess
                              ? 'Acesso total (*)'
                              : `${effective.length} permissões${
                                  hasCustom ? ' (customizado)' : ' padrão'
                                }`}
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={`inline-flex items-center gap-1.5 font-medium ${
                              item.status === 'ATIVO'
                                ? 'text-emerald-400'
                                : 'text-red-400'
                            }`}
                          >
                            <span
                              aria-hidden="true"
                              className={`h-2 w-2 rounded-full ${
                                item.status === 'ATIVO'
                                  ? 'bg-emerald-400'
                                  : 'bg-red-400'
                              }`}
                            />
                            {item.status === 'ATIVO' ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-slate-400 tabular-nums">
                          {formatLastLoginPtBr(item.ultimo_login_em)}
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!canEditRow}
                              title={
                                !canEditRow
                                  ? 'Somente o Proprietário Master pode editar seus dados'
                                  : undefined
                              }
                              onClick={() => openEditModal(item)}
                            >
                              <Pencil size={13} />
                              Editar
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={!canResetRow}
                              title={
                                !canResetRow
                                  ? 'Somente o Proprietário Master pode revogar seus acessos'
                                  : undefined
                              }
                              onClick={() => openRevokeModal(item)}
                            >
                              <ShieldAlert size={13} />
                              Revogar acessos
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isToggling || !canToggleStatusRow}
                              title={
                                !canToggleStatusRow
                                  ? 'A conta do Proprietário Master é permanente'
                                  : undefined
                              }
                              onClick={() => void handleToggleUserStatus(item)}
                            >
                              {isToggling ? (
                                <Loader2 size={13} className="animate-spin" />
                              ) : item.status === 'ATIVO' ? (
                                <UserX size={13} />
                              ) : (
                                <UserCheck size={13} />
                              )}
                              {item.status === 'ATIVO' ? 'Desativar' : 'Ativar'}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Cards Mobile */}
            <div className="space-y-3 md:hidden">
              {filteredUsers.map((item) => {
                const effective = resolveEffectivePermissions(
                  item.perfil,
                  item.permissoes_customizadas_json
                );
                const fullAccess = isFullAccessProfile(item.perfil);
                const isSelf = user.id === item.id;
                const isMasterRow = item.perfil === 'PROPRIETARIO_MASTER';
                const canEditRow = !isMasterRow || (isOwner && isSelf);
                const canResetRow = !isMasterRow || (isOwner && isSelf);
                const canToggleStatusRow = !isMasterRow;
                const isToggling = togglingUserId === item.id;

                return (
                  <article
                    key={item.id}
                    className="rounded-xl border border-white/10 bg-white/[0.04] backdrop-blur-md p-4 space-y-3 transition-all duration-300 hover:border-white/20"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-100 truncate">
                          {item.nome_completo}
                          {isSelf ? ' (Você)' : ''}
                        </h3>
                        <p className="text-xs font-mono text-slate-400">
                          @{item.username}
                        </p>
                        {item.email && (
                          <p className="text-xs text-slate-400 truncate">
                            {item.email}
                          </p>
                        )}
                      </div>
                      <span
                        className={`inline-flex shrink-0 items-center gap-1.5 text-xs font-medium ${
                          item.status === 'ATIVO'
                            ? 'text-emerald-400'
                            : 'text-red-400'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`h-2 w-2 rounded-full ${
                            item.status === 'ATIVO'
                              ? 'bg-emerald-400'
                              : 'bg-red-400'
                          }`}
                        />
                        {item.status === 'ATIVO' ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-400 border-t border-white/10 pt-2.5">
                      <div>
                        <span className="block text-[11px]">Perfil</span>
                        <strong className="text-slate-100">
                          {PERFIL_LABELS[item.perfil]}
                        </strong>
                        <span className="block text-[11px] tabular-nums">
                          {fullAccess
                            ? 'Acesso total'
                            : `${effective.length} permissões`}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px]">Último acesso</span>
                        <strong className="text-slate-100 tabular-nums">
                          {formatLastLoginPtBr(item.ultimo_login_em)}
                        </strong>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10 flex-1"
                        disabled={!canEditRow}
                        onClick={() => openEditModal(item)}
                      >
                        <Pencil size={14} />
                        Editar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10 flex-1"
                        disabled={!canResetRow}
                        onClick={() => openRevokeModal(item)}
                      >
                        <ShieldAlert size={14} />
                        Revogar
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="min-h-10 w-full"
                        disabled={isToggling || !canToggleStatusRow}
                        onClick={() => void handleToggleUserStatus(item)}
                      >
                        {isToggling ? (
                          <Loader2 size={14} className="animate-spin" />
                        ) : item.status === 'ATIVO' ? (
                          <UserX size={14} />
                        ) : (
                          <UserCheck size={14} />
                        )}
                        {item.status === 'ATIVO'
                          ? 'Desativar conta'
                          : 'Reativar conta'}
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
      </section>

      {/* Dialog Criar / Editar Usuário */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="max-w-2xl">
          <DialogTitle>
            {formState.id ? 'Editar usuário e permissões' : 'Novo usuário'}
          </DialogTitle>
          <DialogDescription>
            {formState.id
              ? 'Ajuste e-mail, perfil, status ou permissões granulares. Alterações de acesso revogam sessões ativas do colaborador.'
              : 'Autorize um novo colaborador informando o e-mail que ele utilizará para entrar via Firebase Authentication.'}
          </DialogDescription>

          <form onSubmit={handleSaveUser} className="space-y-4 mt-1" noValidate>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="sm:col-span-2">
                <label
                  htmlFor="usr-form-nome"
                  className="block text-xs font-medium text-foreground mb-1"
                >
                  Nome completo
                </label>
                <input
                  id="usr-form-nome"
                  type="text"
                  value={formState.nome_completo}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      nome_completo: e.target.value,
                    }))
                  }
                  placeholder="Ex.: Mariana Souza"
                  required
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                />
              </div>

              <div>
                <label
                  htmlFor="usr-form-email"
                  className="block text-xs font-medium text-slate-200 mb-1.5"
                >
                  E-mail autorizado
                </label>
                <input
                  id="usr-form-email"
                  type="email"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={formState.email}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, email: e.target.value }))
                  }
                  placeholder="mariana@odysseytur.com.br"
                  required
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                />
                <p className="mt-1 text-[11px] text-slate-400">
                  O login ocorre com este e-mail e senha no Firebase Auth.
                </p>
              </div>

              <div>
                <label
                  htmlFor="usr-form-username"
                  className="block text-xs font-medium text-slate-200 mb-1.5"
                >
                  Identificador (@usuário, opcional)
                </label>
                <input
                  id="usr-form-username"
                  type="text"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={formState.username}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, username: e.target.value }))
                  }
                  placeholder="Gerado automaticamente pelo e-mail"
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
                />
              </div>

              <div>
                <label
                  htmlFor="usr-form-perfil"
                  className="block text-xs font-medium text-slate-200 mb-1.5"
                >
                  Perfil de acesso
                </label>
                <select
                  id="usr-form-perfil"
                  value={formState.perfil}
                  disabled={formState.perfil === 'PROPRIETARIO_MASTER'}
                  onChange={(e) =>
                    handlePerfilChange(e.target.value as PerfilUsuario)
                  }
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300 disabled:opacity-60"
                >
                  {editableRoles.map((p) => (
                    <option key={p} value={p}>
                      {PERFIL_LABELS[p]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-slate-400">
                  {PERFIL_DESCRIPTIONS[formState.perfil]}
                </p>
              </div>

              <div>
                <label
                  htmlFor="usr-form-status"
                  className="block text-xs font-medium text-slate-200 mb-1.5"
                >
                  Situação da conta
                </label>
                <select
                  id="usr-form-status"
                  value={formState.status}
                  disabled={formState.perfil === 'PROPRIETARIO_MASTER'}
                  onChange={(e) =>
                    setFormState((s) => ({
                      ...s,
                      status: e.target.value as 'ATIVO' | 'INATIVO',
                    }))
                  }
                  className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-2.5 text-sm text-slate-100 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300 disabled:opacity-60"
                >
                  <option value="ATIVO">Ativo</option>
                  <option value="INATIVO">Inativo</option>
                </select>
              </div>
            </div>

            {/* Matriz de Permissões Granulares */}
            <div className="border-t border-white/10 pt-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold text-slate-100">
                    Permissões granulares por módulo
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {isFullAccessProfile(formState.perfil)
                      ? 'Proprietário Master e Administradores possuem acesso total irrestrito.'
                      : 'Marque ou desmarque permissões além do padrão do perfil.'}
                  </p>
                </div>
                {!isFullAccessProfile(formState.perfil) && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handlePerfilChange(formState.perfil)}
                  >
                    <RotateCcw size={13} />
                    Restaurar padrão
                  </Button>
                )}
              </div>

              {isFullAccessProfile(formState.perfil) ? (
                <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-100">
                  O perfil {PERFIL_LABELS[formState.perfil]} inclui todas as
                  permissões operacionais, financeiras, de auditoria, backup e
                  gestão de usuários.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-64 overflow-y-auto pr-1">
                  {PERMISSION_CATALOG.map((group) => (
                    <div
                      key={group.group}
                      className="rounded-xl border border-white/10 bg-white/[0.04] p-3 space-y-2"
                    >
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                        {group.group}
                      </div>
                      <div className="space-y-1.5">
                        {group.items.map((perm) => {
                          const checked = formState.selectedPermissions.includes(
                            perm.key
                          );
                          const isDefault = PERMISSOES_POR_PERFIL[
                            formState.perfil
                          ].includes(perm.key);
                          return (
                            <label
                              key={perm.key}
                              className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer select-none"
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  handleTogglePermission(perm.key)
                                }
                                className="mt-0.5 h-3.5 w-3.5 rounded border-white/20 bg-black/30 accent-sky-400"
                              />
                              <span className="leading-snug">
                                {perm.label}
                                {checked !== isDefault && (
                                  <span
                                    className={`ml-1 text-[10px] font-medium ${
                                      checked
                                        ? 'text-emerald-400'
                                        : 'text-amber-400'
                                    }`}
                                  >
                                    {checked ? '(+extra)' : '(revogada)'}
                                  </span>
                                )}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{formError}</span>
              </div>
            )}

            <div className="form-footer">
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={isSavingUser}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isSavingUser}>
                {isSavingUser ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Salvando...
                  </>
                ) : formState.id ? (
                  'Salvar alterações'
                ) : (
                  'Criar usuário'
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Revogar Acessos */}
      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent className="max-w-md">
          <DialogTitle>Revogar acessos do usuário</DialogTitle>
          <DialogDescription>
            {revokeTarget
              ? `Encerre imediatamente as sessões ativas de ${revokeTarget.nome_completo} (${revokeTarget.email || `@${revokeTarget.username}`}).`
              : ''}
          </DialogDescription>

          <form
            onSubmit={handleRevokeAccessSubmit}
            className="space-y-4 mt-1"
            noValidate
          >
            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-100">
              Todos os tokens Google emitidos até agora para este colaborador
              serão invalidados imediatamente pelo backend. Para bloquear novos
              logins, desative também a conta na lista.
            </div>

            <div>
              <label
                htmlFor="usr-revoke-motivo"
                className="block text-xs font-medium text-slate-200 mb-1.5"
              >
                Motivo (auditoria, opcional)
              </label>
              <input
                id="usr-revoke-motivo"
                type="text"
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Ex.: Troca de dispositivo ou desligamento"
                className="h-10 w-full rounded-xl border border-white/10 bg-black/25 px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none focus:ring-2 focus:ring-sky-400/30 transition-all duration-300"
              />
            </div>

            {revokeError && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-400/25 bg-red-500/10 px-3 py-2 text-xs text-red-200"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
                <span>{revokeError}</span>
              </div>
            )}

            <div className="form-footer">
              <Button
                type="button"
                variant="outline"
                onClick={() => setRevokeTarget(null)}
                disabled={isRevokingAccess}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={isRevokingAccess}>
                {isRevokingAccess ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Revogando...
                  </>
                ) : (
                  'Confirmar revogação'
                )}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Wrapper>
  );
}
