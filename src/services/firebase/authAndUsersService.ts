import {
  getFirebaseDatabaseId,
  getFirebaseProjectId,
} from '../../lib/firebase';
import {
  ALL_GRANULAR_PERMISSIONS,
  PERFIL_DESCRIPTIONS,
  PERMISSOES_POR_PERFIL,
  deriveUsernameFromEmail,
  isRestrictedFinanceOrAuditPermission,
  parseCustomPermissions,
  resolveEffectivePermissions,
  validateAuthorizedEmail,
  validateUsernameFormat,
} from '../../lib/odyssey/users';
import {
  MASTER_OWNER_EMAIL,
  cleanText,
  generateId,
  normalizeEmail,
} from './helpers';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import { OdysseyServiceError, type OdysseyStore } from './storeAdapter';
import type {
  AtualizarConfiguracaoPayload,
  AuthLogoutPayload,
  AuthLogoutResponse,
  AuthMePayload,
  AuthMeResponse,
  AuthStatusResponse,
  AuthUsuario,
  ConfiguracaoSistema,
  PerfilUsuario,
  PermissaoSistema,
  RevogarSessoesUsuarioPayload,
  RevogarSessoesUsuarioResponse,
  SalvarUsuarioPayload,
  UsuarioSistema,
} from '../../types/odyssey';

interface UsuarioFirestoreDoc {
  id: string;
  username: string;
  nome_completo: string;
  email: string;
  firebase_uid?: string;
  perfil: PerfilUsuario;
  permissoes?: string[];
  permissoes_extras?: string[];
  permissoes_customizadas_json?: string;
  ativo: boolean;
  session_ttl_horas?: number;
  sessoes_invalidas_antes_em?: string;
  ultimo_login_em?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface AuthUidIndexDoc {
  uid: string;
  id_usuario: string;
  email: string;
  createdAt?: string;
  updatedAt?: string;
}

interface ConfigFirestoreDoc {
  id: string;
  chave: string;
  valor: string;
  tipo_valor?: string;
  categoria?: string;
  descricao?: string;
  editavel_ui?: boolean;
  status?: string;
  updatedAt?: string;
  atualizado_por?: string;
}

const DEFAULT_CONFIGS: Array<{
  id: string;
  chave: string;
  valor: string;
  tipo_valor: string;
  categoria: string;
  descricao: string;
  editavel_ui: boolean;
}> = [
  {
    id: 'cfg_agencia_nome',
    chave: 'AGENCIA_NOME',
    valor: 'Odyssey Tur',
    tipo_valor: 'STRING',
    categoria: 'AGENCIA',
    descricao: 'Nome comercial da agência exibido em relatórios e manifestos.',
    editavel_ui: true,
  },
  {
    id: 'cfg_prazo_prereserva_horas',
    chave: 'PRAZO_PRERESERVA_HORAS',
    valor: '24',
    tipo_valor: 'NUMBER',
    categoria: 'OPERACIONAL',
    descricao: 'Prazo padrão em horas antes da expiração automática de pré-reservas.',
    editavel_ui: true,
  },
  {
    id: 'cfg_sinal_minimo_pct',
    chave: 'SINAL_MINIMO_PERCENTUAL_PADRAO',
    valor: '30',
    tipo_valor: 'NUMBER',
    categoria: 'FINANCEIRO',
    descricao: 'Percentual mínimo padrão de sinal para confirmação de reserva.',
    editavel_ui: true,
  },
  {
    id: 'cfg_session_ttl_horas',
    chave: 'SESSION_TTL_HORAS',
    valor: '12',
    tipo_valor: 'NUMBER',
    categoria: 'SEGURANCA',
    descricao: 'Validade informativa da sessão operacional em horas.',
    editavel_ui: true,
  },
  {
    id: 'cfg_retencao_lgpd_dias',
    chave: 'RETENCAO_DADOS_INATIVOS_DIAS',
    valor: '1825',
    tipo_valor: 'NUMBER',
    categoria: 'LGPD',
    descricao: 'Prazo padrão de retenção de registros inativos antes de revisão LGPD.',
    editavel_ui: true,
  },
  {
    id: 'cfg_moeda_padrao',
    chave: 'MOEDA_PADRAO',
    valor: 'BRL',
    tipo_valor: 'STRING',
    categoria: 'FINANCEIRO',
    descricao: 'Moeda padrão de exibição (armazenamento interno em centavos inteiros).',
    editavel_ui: false,
  },
];

const DEFAULT_CATEGORIAS_FINANCEIRAS: Array<{
  id: string;
  nome: string;
  tipo: 'RECEITA' | 'DESPESA';
  classificacao: 'FIXO' | 'VARIAVEL' | 'AMBOS';
}> = [
  { id: 'cat_rec_excursoes', nome: 'VENDA_EXCURSAO', tipo: 'RECEITA', classificacao: 'AMBOS' },
  { id: 'cat_rec_pacotes', nome: 'VENDA_INTERMEDIADA', tipo: 'RECEITA', classificacao: 'AMBOS' },
  { id: 'cat_rec_multas', nome: 'MULTA_CANCELAMENTO', tipo: 'RECEITA', classificacao: 'VARIAVEL' },
  { id: 'cat_desp_transporte', nome: 'TRANSPORTE', tipo: 'DESPESA', classificacao: 'FIXO' },
  { id: 'cat_desp_combustivel', nome: 'COMBUSTIVEL', tipo: 'DESPESA', classificacao: 'VARIAVEL' },
  { id: 'cat_desp_motorista', nome: 'MOTORISTA', tipo: 'DESPESA', classificacao: 'FIXO' },
  { id: 'cat_desp_hospedagem', nome: 'HOSPEDAGEM', tipo: 'DESPESA', classificacao: 'VARIAVEL' },
  { id: 'cat_desp_agua', nome: 'AGUA_BORDO', tipo: 'DESPESA', classificacao: 'VARIAVEL' },
  { id: 'cat_desp_ingressos', nome: 'INGRESSOS', tipo: 'DESPESA', classificacao: 'VARIAVEL' },
  { id: 'cat_desp_repasse', nome: 'REPASSE_FORNECEDOR', tipo: 'DESPESA', classificacao: 'VARIAVEL' },
];

function docToAuthUsuario(doc: UsuarioFirestoreDoc): AuthUsuario {
  const permissoes = resolveEffectivePermissions(
    doc.perfil,
    doc.permissoes_customizadas_json
  );
  return {
    id: doc.id,
    nome_completo: doc.nome_completo,
    username: doc.username,
    email: doc.email,
    perfil: doc.perfil,
    permissoes,
  };
}

function docToUsuarioSistema(doc: UsuarioFirestoreDoc): UsuarioSistema {
  return {
    id: doc.id,
    nome_completo: doc.nome_completo,
    username: doc.username,
    email: doc.email,
    perfil: doc.perfil,
    permissoes_customizadas_json: doc.permissoes_customizadas_json || '{}',
    ultimo_login_em: doc.ultimo_login_em || '',
    firebase_vinculado: Boolean(doc.firebase_uid),
    sessoes_invalidas_antes_em: doc.sessoes_invalidas_antes_em || '',
    status: doc.ativo ? 'ATIVO' : 'INATIVO',
    criado_em: doc.createdAt || '',
    atualizado_em: doc.updatedAt || '',
    criado_por: '',
    atualizado_por: '',
    excluido_logico: false,
    excluido_em: '',
    excluido_por: '',
  };
}

function docToConfigSistema(doc: ConfigFirestoreDoc): ConfiguracaoSistema {
  return {
    id: doc.id,
    chave: doc.chave,
    valor: doc.valor,
    tipo_valor: doc.tipo_valor || 'STRING',
    categoria: doc.categoria || 'SISTEMA',
    descricao: doc.descricao || '',
    editavel_ui: doc.editavel_ui !== false,
    status: doc.status || 'ATIVO',
    criado_em: '',
    atualizado_em: doc.updatedAt || '',
    atualizado_por: doc.atualizado_por || '',
  };
}

/**
 * Executa seed idempotente único das coleções base (perfis, permissões, configurações e
 * categorias financeiras), protegido por sentinela `configuracoes/cfg_bootstrap_seed`.
 */
export async function ensureBaselineCatalogsSeeded(
  store: OdysseyStore,
  actorEmail: string
): Promise<void> {
  const sentinel = await store.getDoc<ConfigFirestoreDoc>(
    'configuracoes',
    'cfg_bootstrap_seed'
  );
  if (sentinel) return;

  const ts = store.serverTimestampValue();
  const nowIso = store.nowIso();

  const perfis: PerfilUsuario[] = [
    'PROPRIETARIO_MASTER',
    'ADMINISTRADOR',
    'SOCIO',
    'FINANCEIRO',
    'OPERACIONAL',
    'CONSULTA',
  ];
  for (let i = 0; i < perfis.length; i++) {
    const p = perfis[i];
    await store.setDoc('perfis', p, {
      id: p,
      nome: p,
      descricao: PERFIL_DESCRIPTIONS[p],
      permissoes: [...PERMISSOES_POR_PERFIL[p]],
      nivel_hierarquia: perfis.length - i,
      updatedAt: ts,
    });
  }

  for (const perm of ALL_GRANULAR_PERMISSIONS) {
    const id = `perm_${perm.replace(/:/g, '_')}`;
    const [modulo] = perm.split(':');
    await store.setDoc('permissoes', id, {
      id,
      chave: perm,
      modulo: modulo.toUpperCase(),
      descricao: perm,
      restrita_financeiro_auditoria: isRestrictedFinanceOrAuditPermission(perm),
      updatedAt: ts,
    });
  }

  for (const cfg of DEFAULT_CONFIGS) {
    const existing = await store.getDoc('configuracoes', cfg.id);
    if (!existing) {
      await store.setDoc('configuracoes', cfg.id, {
        ...cfg,
        status: 'ATIVO',
        atualizado_por: actorEmail,
        updatedAt: ts,
      });
    }
  }

  for (const cat of DEFAULT_CATEGORIAS_FINANCEIRAS) {
    const existing = await store.getDoc('categorias_financeiras', cat.id);
    if (!existing) {
      await store.setDoc('categorias_financeiras', cat.id, {
        ...cat,
        ativo: true,
        updatedAt: ts,
      });
    }
  }

  await store.setDoc('configuracoes', 'cfg_bootstrap_seed', {
    id: 'cfg_bootstrap_seed',
    chave: 'SYSTEM_SEED_INITIALIZED_AT',
    valor: nowIso,
    tipo_valor: 'STRING',
    categoria: 'SISTEMA',
    descricao: 'Marcador de inicialização idempotente dos catálogos base no Cloud Firestore.',
    editavel_ui: false,
    status: 'ATIVO',
    atualizado_por: actorEmail,
    updatedAt: ts,
  });
}

export async function resolveAuthUsuarioFromStore(
  store: OdysseyStore,
  uid: string,
  emailRaw: string,
  emailVerified: boolean,
  options?: { allowMasterBootstrap?: boolean }
): Promise<AuthUsuario | null> {
  const email = normalizeEmail(emailRaw);
  if (!uid || !email || !emailVerified) return null;

  const idx = await store.getDoc<AuthUidIndexDoc>('auth_uid_index', uid);
  let userDoc: UsuarioFirestoreDoc | null = null;
  if (idx?.id_usuario) {
    userDoc = await store.getDoc<UsuarioFirestoreDoc>('usuarios', idx.id_usuario);
  }

  if (!userDoc) {
    const byEmail = await store.listDocs<UsuarioFirestoreDoc>('usuarios', {
      filters: [{ field: 'email', op: '==', value: email }],
      limitCount: 5,
    });
    userDoc = byEmail[0] ?? null;
  }

  if (!userDoc && options?.allowMasterBootstrap && email === MASTER_OWNER_EMAIL) {
    const masterId = 'usr_master_viny';
    const ts = store.serverTimestampValue();
    userDoc = {
      id: masterId,
      username: 'odysseyturpp',
      nome_completo: 'Vinicius Alonso (Master)',
      email: MASTER_OWNER_EMAIL,
      firebase_uid: uid,
      perfil: 'PROPRIETARIO_MASTER',
      permissoes: ['*'],
      permissoes_extras: [],
      permissoes_customizadas_json: '{}',
      ativo: true,
      session_ttl_horas: 12,
      ultimo_login_em: store.nowIso(),
    };
    await store.setDoc('usuarios', masterId, {
      ...userDoc,
      createdAt: ts,
      updatedAt: ts,
    });
    await store.setDoc('auth_uid_index', uid, {
      uid,
      id_usuario: masterId,
      email: MASTER_OWNER_EMAIL,
      createdAt: ts,
      updatedAt: ts,
    });
    await ensureBaselineCatalogsSeeded(store, MASTER_OWNER_EMAIL);
  }

  if (!userDoc || !userDoc.ativo) {
    return null;
  }
  return docToAuthUsuario(userDoc);
}

export async function getAuthStatus(
  store: OdysseyStore
): Promise<AuthStatusResponse> {
  let possuiAdminAtivo = false;
  try {
    const admins = await store.listDocs<UsuarioFirestoreDoc>('usuarios', {
      filters: [{ field: 'ativo', op: '==', value: true }],
      limitCount: 10,
    });
    possuiAdminAtivo = admins.some(
      (u) => u.perfil === 'PROPRIETARIO_MASTER' || u.perfil === 'ADMINISTRADOR'
    );
  } catch {
    // Antes do login, a consulta pública a /usuarios é bloqueada pelas regras de segurança.
    possuiAdminAtivo = true;
  }
  return {
    auth_mode: 'FIREBASE_EMAIL_PASSWORD',
    firebase_project_id: getFirebaseProjectId(),
    firestore_database_id: getFirebaseDatabaseId(),
    possui_admin_ativo: possuiAdminAtivo,
    requer_configuracao_inicial: false,
  };
}

export async function getMe(
  store: OdysseyStore,
  payload?: AuthMePayload
): Promise<AuthMeResponse> {
  const auth = await store.getAuthContext();
  if (!auth || !auth.uid || !auth.email) {
    throw new OdysseyServiceError(
      'AUTH_NAO_AUTENTICADO',
      'Faça login com seu e-mail e senha autorizados.'
    );
  }
  if (!auth.emailVerified) {
    throw new OdysseyServiceError(
      'AUTH_EMAIL_NAO_VERIFICADO',
      'Seu e-mail ainda não foi verificado no Firebase Authentication.'
    );
  }

  const email = normalizeEmail(auth.email);
  const idx = await store.getDoc<AuthUidIndexDoc>('auth_uid_index', auth.uid);
  let userDoc: UsuarioFirestoreDoc | null = null;
  if (idx?.id_usuario) {
    userDoc = await store.getDoc<UsuarioFirestoreDoc>('usuarios', idx.id_usuario);
  }
  if (!userDoc) {
    const matches = await store.listDocs<UsuarioFirestoreDoc>('usuarios', {
      filters: [{ field: 'email', op: '==', value: email }],
      limitCount: 5,
    });
    userDoc = matches[0] ?? null;
  }

  // Bootstrap automático do Proprietário Master caso ainda não exista na base Firestore
  if (!userDoc && email === MASTER_OWNER_EMAIL) {
    const resolved = await resolveAuthUsuarioFromStore(
      store,
      auth.uid,
      email,
      true,
      { allowMasterBootstrap: true }
    );
    if (resolved) {
      userDoc = await store.getDoc<UsuarioFirestoreDoc>('usuarios', resolved.id);
    }
  }

  if (!userDoc) {
    throw new OdysseyServiceError(
      'AUTH_NAO_AUTORIZADO',
      `O e-mail ${email} não está liberado na lista de colaboradores autorizados da Odyssey Tur. Solicite ao administrador o cadastro em Configurações → Usuários.`
    );
  }

  if (!userDoc.ativo) {
    throw new OdysseyServiceError(
      'USUARIO_INATIVO',
      'Seu usuário está desativado no sistema Odyssey Tur. Contate o administrador.'
    );
  }

  // Garante vínculo UID ↔ Usuário e atualiza registro de login
  const ts = store.serverTimestampValue();
  const nowIso = store.nowIso();
  if (!idx || idx.id_usuario !== userDoc.id) {
    await store.setDoc('auth_uid_index', auth.uid, {
      uid: auth.uid,
      id_usuario: userDoc.id,
      email,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  const shouldRecordLogin = Boolean(payload?.registrar_login);
  // O usuário Master é autenticado pelo bootstrap seguro do e-mail verificado.
  // Não atualize automaticamente usuarios/usr_master_viny durante o login:
  // a sincronização de campos do perfil pode ser bloqueada pelas regras do
  // Firestore e impedir o próprio acesso do proprietário. O registro de login
  // continua sendo gravado em auditoria logo abaixo quando solicitado.
  const isMasterBootstrapUser =
    userDoc.id === 'usr_master_viny' && email === MASTER_OWNER_EMAIL;

  if (
    !isMasterBootstrapUser &&
    (shouldRecordLogin || userDoc.firebase_uid !== auth.uid)
  ) {
    await store.updateDoc('usuarios', userDoc.id, {
      firebase_uid: auth.uid,
      ultimo_login_em: nowIso,
      updatedAt: ts,
    });
    userDoc = {
      ...userDoc,
      firebase_uid: auth.uid,
      ultimo_login_em: nowIso,
    };
  }

  if (
    userDoc.perfil === 'PROPRIETARIO_MASTER' ||
    userDoc.perfil === 'ADMINISTRADOR'
  ) {
    await ensureBaselineCatalogsSeeded(store, email);
  }

  const authUsuario = docToAuthUsuario(userDoc);
  if (shouldRecordLogin) {
    await appendAuditRecord(
      store,
      null,
      { id: userDoc.id, uid: auth.uid, email },
      {
        acao: 'LOGIN',
        aba_entidade: 'AUTENTICACAO',
        id_entidade: userDoc.id,
        motivo: cleanText(
          payload?.origem_dispositivo || 'Login Firebase Auth E-mail/Senha',
          200
        ),
        dados_depois: { perfil: userDoc.perfil, email },
      }
    );
  }

  const ttlHours = Math.max(1, Number(userDoc.session_ttl_horas || 12));
  const expiraEm = new Date(Date.now() + ttlHours * 3600_000).toISOString();

  return {
    usuario: authUsuario,
    sessao: {
      expira_em: expiraEm,
      provedor: 'firebase',
      firebase_uid: auth.uid,
    },
  };
}

export async function logout(
  store: OdysseyStore,
  payload?: AuthLogoutPayload
): Promise<AuthLogoutResponse> {
  try {
    const auth = await store.getAuthContext();
    if (auth?.uid && auth.email && auth.usuario) {
      await appendAuditRecord(
        store,
        null,
        { id: auth.usuario.id, uid: auth.uid, email: auth.email },
        {
          acao: 'LOGOUT',
          aba_entidade: 'AUTENTICACAO',
          id_entidade: auth.usuario.id,
          motivo: cleanText(payload?.motivo || 'Logout do usuário', 200),
        }
      );
    }
  } catch {
    // Nunca impede o signOut local
  }
  return { ok: true };
}

function assertAdminOrMaster(user: AuthUsuario): void {
  if (
    user.perfil !== 'PROPRIETARIO_MASTER' &&
    user.perfil !== 'ADMINISTRADOR'
  ) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      'Somente Administrador ou Proprietário Master pode gerenciar usuários e configurações.'
    );
  }
}

export async function listarUsuarios(
  store: OdysseyStore
): Promise<UsuarioSistema[]> {
  const { user } = await requireAuthenticatedActor(store);
  assertAdminOrMaster(user);
  const docs = await store.listDocs<UsuarioFirestoreDoc>('usuarios', {
    limitCount: 300,
  });
  return docs
    .map(docToUsuarioSistema)
    .sort((a, b) => a.nome_completo.localeCompare(b.nome_completo, 'pt-BR'));
}

export async function salvarUsuario(
  store: OdysseyStore,
  payload: SalvarUsuarioPayload
): Promise<UsuarioSistema> {
  const { user, actor } = await requireAuthenticatedActor(store);
  assertAdminOrMaster(user);

  const emailErr = validateAuthorizedEmail(payload.email);
  if (emailErr) {
    throw new OdysseyServiceError('VALIDACAO_EMAIL', emailErr);
  }
  const email = normalizeEmail(payload.email);
  const nomeCompleto = cleanText(payload.nome_completo, 160);
  if (nomeCompleto.length < 2) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe o nome completo do colaborador.'
    );
  }

  const usernameInput = cleanText(payload.username, 80).toLowerCase();
  if (usernameInput) {
    const uErr = validateUsernameFormat(usernameInput);
    if (uErr) throw new OdysseyServiceError('VALIDACAO_USERNAME', uErr);
  }
  const username = usernameInput || deriveUsernameFromEmail(email);

  const existingList = await store.listDocs<UsuarioFirestoreDoc>('usuarios', {
    limitCount: 300,
  });

  const target = payload.id
    ? existingList.find((u) => u.id === payload.id) ?? null
    : null;

  if (payload.id && !target) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Usuário não encontrado para edição.'
    );
  }

  // Imutabilidade do Proprietário Master
  if (target?.perfil === 'PROPRIETARIO_MASTER') {
    if (user.perfil !== 'PROPRIETARIO_MASTER') {
      throw new OdysseyServiceError(
        'MASTER_PROTEGIDO',
        'O Proprietário Master só pode ser alterado por ele mesmo e não pode ser rebaixado ou desativado.'
      );
    }
    if (payload.perfil !== 'PROPRIETARIO_MASTER' || payload.status === 'INATIVO') {
      throw new OdysseyServiceError(
        'MASTER_PROTEGIDO',
        'Não é permitido alterar o perfil ou desativar o Proprietário Master.'
      );
    }
  } else if (payload.perfil === 'PROPRIETARIO_MASTER') {
    throw new OdysseyServiceError(
      'MASTER_UNICO',
      'O perfil Proprietário Master é único no sistema.'
    );
  }

  const emailConflict = existingList.find(
    (u) => u.email.toLowerCase() === email && u.id !== target?.id
  );
  if (emailConflict) {
    throw new OdysseyServiceError(
      'EMAIL_DUPLICADO',
      `Já existe um colaborador cadastrado com o e-mail ${email}.`
    );
  }

  const customMap = parseCustomPermissions(payload.permissoes_customizadas_json);
  const restricted =
    payload.perfil === 'OPERACIONAL' || payload.perfil === 'CONSULTA';
  const filteredConceder = customMap.conceder.filter(
    (p) => !(restricted && isRestrictedFinanceOrAuditPermission(p))
  );
  const customJson =
    payload.perfil === 'ADMINISTRADOR' || payload.perfil === 'PROPRIETARIO_MASTER'
      ? '{}'
      : JSON.stringify({ conceder: filteredConceder, revogar: customMap.revogar });

  const effectivePerms = resolveEffectivePermissions(payload.perfil, customJson);
  const ativo = payload.status ? payload.status === 'ATIVO' : target?.ativo ?? true;
  const id = target?.id || generateId('usr');
  const ts = store.serverTimestampValue();

  const nextDoc: UsuarioFirestoreDoc = {
    id,
    username,
    nome_completo: nomeCompleto,
    email,
    firebase_uid: target?.firebase_uid || '',
    perfil: payload.perfil,
    permissoes: effectivePerms,
    permissoes_extras: filteredConceder,
    permissoes_customizadas_json: customJson,
    ativo,
    session_ttl_horas: target?.session_ttl_horas ?? 12,
    sessoes_invalidas_antes_em: target?.sessoes_invalidas_antes_em || '',
    ultimo_login_em: target?.ultimo_login_em || '',
    createdAt: target?.createdAt ?? (ts as string),
    updatedAt: ts as string,
  };

  if (target) {
    await store.updateDoc('usuarios', id, {
      username: nextDoc.username,
      nome_completo: nextDoc.nome_completo,
      email: nextDoc.email,
      perfil: nextDoc.perfil,
      permissoes: nextDoc.permissoes,
      permissoes_extras: nextDoc.permissoes_extras,
      permissoes_customizadas_json: nextDoc.permissoes_customizadas_json,
      ativo: nextDoc.ativo,
      updatedAt: ts,
    });
  } else {
    await store.setDoc('usuarios', id, {
      ...nextDoc,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: target ? 'EDITAR_USUARIO' : 'CRIAR_USUARIO',
    aba_entidade: 'USUARIOS',
    id_entidade: id,
    motivo: `Usuário ${email} (${payload.perfil})`,
    dados_antes: target ?? null,
    dados_depois: nextDoc,
  });

  return docToUsuarioSistema({
    ...nextDoc,
    createdAt: target?.createdAt || store.nowIso(),
    updatedAt: store.nowIso(),
  });
}

export async function revogarSessoesUsuario(
  store: OdysseyStore,
  payload: RevogarSessoesUsuarioPayload
): Promise<RevogarSessoesUsuarioResponse> {
  const { user, actor } = await requireAuthenticatedActor(store);
  assertAdminOrMaster(user);

  const target = await store.getDoc<UsuarioFirestoreDoc>(
    'usuarios',
    payload.id_usuario
  );
  if (!target) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Usuário não encontrado.');
  }
  const nowIso = store.nowIso();
  const ts = store.serverTimestampValue();
  await store.updateDoc('usuarios', target.id, {
    sessoes_invalidas_antes_em: nowIso,
    updatedAt: ts,
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'REVOGAR_SESSOES',
    aba_entidade: 'USUARIOS',
    id_entidade: target.id,
    motivo: cleanText(payload.motivo || 'Revogação administrativa de sessões', 300),
  });

  return {
    usuario: docToUsuarioSistema({
      ...target,
      sessoes_invalidas_antes_em: nowIso,
      updatedAt: nowIso,
    }),
    sessoes_revogadas: 1,
  };
}

export async function listarConfiguracoes(
  store: OdysseyStore
): Promise<ConfiguracaoSistema[]> {
  await requireAuthenticatedActor(store);
  const docs = await store.listDocs<ConfigFirestoreDoc>('configuracoes', {
    limitCount: 200,
  });
  return docs
    .map(docToConfigSistema)
    .sort((a, b) => a.chave.localeCompare(b.chave, 'pt-BR'));
}

export async function atualizarConfiguracao(
  store: OdysseyStore,
  payload: AtualizarConfiguracaoPayload
): Promise<ConfiguracaoSistema> {
  const { user, actor } = await requireAuthenticatedActor(store);
  assertAdminOrMaster(user);

  const chave = cleanText(payload.chave, 120);
  if (!chave) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe a chave da configuração.'
    );
  }
  const list = await store.listDocs<ConfigFirestoreDoc>('configuracoes', {
    filters: [{ field: 'chave', op: '==', value: chave }],
    limitCount: 5,
  });
  const existing = list[0] ?? null;
  const id = existing?.id || `cfg_${chave.toLowerCase().replace(/[^a-z0-9_]/g, '_')}`;
  const ts = store.serverTimestampValue();
  const nowIso = store.nowIso();
  const valor = cleanText(String(payload.valor ?? ''), 3900);

  if (existing && existing.editavel_ui === false) {
    throw new OdysseyServiceError(
      'CONFIG_SOMENTE_LEITURA',
      `A configuração ${chave} é protegida pelo sistema e não pode ser alterada manualmente.`
    );
  }

  const next: ConfigFirestoreDoc = {
    id,
    chave,
    valor,
    tipo_valor: existing?.tipo_valor || 'STRING',
    categoria: existing?.categoria || 'SISTEMA',
    descricao: existing?.descricao || '',
    editavel_ui: existing?.editavel_ui ?? true,
    status: 'ATIVO',
    atualizado_por: actor.email,
    updatedAt: ts as string,
  };

  await store.setDoc('configuracoes', id, next as unknown as Record<string, unknown>);
  await appendAuditRecord(store, null, actor, {
    acao: 'ATUALIZAR_CONFIGURACAO',
    aba_entidade: 'CONFIGURACOES',
    id_entidade: id,
    motivo: cleanText(payload.motivo || `Atualização de ${chave}`, 300),
    dados_antes: existing,
    dados_depois: { chave, valor },
  });

  return docToConfigSistema({ ...next, updatedAt: nowIso });
}

export async function getSystemConfigNumber(
  store: OdysseyStore,
  chave: string,
  fallback: number
): Promise<number> {
  const list = await store.listDocs<ConfigFirestoreDoc>('configuracoes', {
    filters: [{ field: 'chave', op: '==', value: chave }],
    limitCount: 3,
  });
  const val = Number(list[0]?.valor);
  return Number.isFinite(val) ? val : fallback;
}
