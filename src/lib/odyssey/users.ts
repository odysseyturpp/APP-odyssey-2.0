import type {
  PerfilUsuario,
  PermissaoSistema,
  SalvarUsuarioPayload,
  UsuarioSistema,
} from '../../types/odyssey';

export type GranularPermission = Exclude<PermissaoSistema, '*'>;

export const PERFIL_LABELS: Record<PerfilUsuario, string> = {
  PROPRIETARIO_MASTER: 'Proprietário Master',
  ADMINISTRADOR: 'Administrador',
  SOCIO: 'Sócio',
  FINANCEIRO: 'Financeiro',
  OPERACIONAL: 'Operacional',
  CONSULTA: 'Consulta',
};

export function formatPerfil(perfil?: PerfilUsuario | string | null): string {
  if (!perfil) return 'Sem perfil';
  return PERFIL_LABELS[perfil as PerfilUsuario] ?? String(perfil).replace(/_/g, ' ');
}

export const PERFIL_DESCRIPTIONS: Record<PerfilUsuario, string> = {
  PROPRIETARIO_MASTER:
    'Autoridade máxima da agência. Perfil único, criado apenas na configuração inicial.',
  ADMINISTRADOR:
    'Acesso irrestrito ao sistema, usuários, configurações, backups e LGPD.',
  SOCIO:
    'Gestão completa de excursões, reservas, financeiro, auditoria e simulações.',
  FINANCEIRO:
    'Controle financeiro, pagamentos, estornos, despesas e consulta de reservas.',
  OPERACIONAL:
    'Operação de excursões, reservas, passageiros, check-in e cadastros.',
  CONSULTA:
    'Visualização somente leitura de excursões, reservas, clientes e cadastros.',
};

export const PERMISSOES_POR_PERFIL: Record<
  PerfilUsuario,
  ReadonlyArray<PermissaoSistema>
> = {
  PROPRIETARIO_MASTER: ['*'],
  ADMINISTRADOR: ['*'],
  SOCIO: [
    'excursoes:ler',
    'excursoes:escrever',
    'excursoes:concluir',
    'reservas:ler',
    'reservas:escrever',
    'reservas:cancelar',
    'clientes:ler',
    'clientes:escrever',
    'clientes:documento_completo',
    'passageiros:ler',
    'passageiros:escrever',
    'passageiros:documento_completo',
    'passageiros:sensivel',
    'financeiro:ler',
    'financeiro:escrever',
    'financeiro:estornar',
    'financeiro:despesas',
    'cadastros:ler',
    'cadastros:escrever',
    'produtos:ler',
    'produtos:escrever',
    'crm:ler',
    'crm:escrever',
    'cotacoes:ler',
    'cotacoes:escrever',
    'vendas:ler',
    'vendas:escrever',
    'vendas:cancelar',
    'auditoria:ler',
    'simulacoes:ler',
    'simulacoes:escrever',
  ],
  FINANCEIRO: [
    'excursoes:ler',
    'reservas:ler',
    'clientes:ler',
    'clientes:documento_completo',
    'passageiros:ler',
    'financeiro:ler',
    'financeiro:escrever',
    'financeiro:estornar',
    'financeiro:despesas',
    'cadastros:ler',
    'cadastros:escrever',
    'produtos:ler',
    'crm:ler',
    'cotacoes:ler',
    'vendas:ler',
    'vendas:escrever',
    'simulacoes:ler',
    'simulacoes:escrever',
  ],
  OPERACIONAL: [
    'excursoes:ler',
    'excursoes:escrever',
    'reservas:ler',
    'reservas:escrever',
    'reservas:cancelar',
    'clientes:ler',
    'clientes:escrever',
    'passageiros:ler',
    'passageiros:escrever',
    'passageiros:documento_completo',
    'passageiros:sensivel',
    'cadastros:ler',
    'cadastros:escrever',
    'produtos:ler',
    'produtos:escrever',
    'crm:ler',
    'crm:escrever',
    'cotacoes:ler',
    'cotacoes:escrever',
    'vendas:ler',
    'vendas:escrever',
    'vendas:cancelar',
    'simulacoes:ler',
  ],
  CONSULTA: [
    'excursoes:ler',
    'reservas:ler',
    'clientes:ler',
    'passageiros:ler',
    'cadastros:ler',
    'produtos:ler',
    'crm:ler',
    'cotacoes:ler',
    'vendas:ler',
    'simulacoes:ler',
  ],
};

export interface PermissionCatalogGroup {
  group: string;
  items: Array<{ key: GranularPermission; label: string }>;
}

export const PERMISSION_CATALOG: PermissionCatalogGroup[] = [
  {
    group: 'Excursões',
    items: [
      { key: 'excursoes:ler', label: 'Visualizar excursões' },
      { key: 'excursoes:escrever', label: 'Criar e editar excursões' },
      { key: 'excursoes:concluir', label: 'Concluir excursões' },
    ],
  },
  {
    group: 'Comercial (Produtos, CRM, Cotações e Vendas)',
    items: [
      { key: 'produtos:ler', label: 'Visualizar catálogo de produtos' },
      { key: 'produtos:escrever', label: 'Cadastrar e editar produtos e tarifas' },
      { key: 'crm:ler', label: 'Visualizar funil CRM e tarefas' },
      { key: 'crm:escrever', label: 'Gerenciar leads, interações e tarefas' },
      { key: 'cotacoes:ler', label: 'Visualizar cotações comerciais' },
      { key: 'cotacoes:escrever', label: 'Criar cotações e converter em venda' },
      { key: 'vendas:ler', label: 'Visualizar vendas intermediadas' },
      { key: 'vendas:escrever', label: 'Registrar vendas intermediadas' },
      { key: 'vendas:cancelar', label: 'Cancelar vendas intermediadas' },
    ],
  },
  {
    group: 'Reservas de Excursões',
    items: [
      { key: 'reservas:ler', label: 'Visualizar reservas e assentos' },
      { key: 'reservas:escrever', label: 'Criar reservas e check-in' },
      { key: 'reservas:cancelar', label: 'Cancelar reservas e no-show' },
    ],
  },
  {
    group: 'Clientes',
    items: [
      { key: 'clientes:ler', label: 'Visualizar clientes' },
      { key: 'clientes:escrever', label: 'Cadastrar e editar clientes' },
      {
        key: 'clientes:documento_completo',
        label: 'Ver CPF completo de clientes',
      },
    ],
  },
  {
    group: 'Passageiros',
    items: [
      { key: 'passageiros:ler', label: 'Visualizar passageiros' },
      { key: 'passageiros:escrever', label: 'Cadastrar e editar passageiros' },
      {
        key: 'passageiros:documento_completo',
        label: 'Ver documento completo',
      },
      {
        key: 'passageiros:sensivel',
        label: 'Acessar observações sensíveis',
      },
    ],
  },
  {
    group: 'Financeiro',
    items: [
      { key: 'financeiro:ler', label: 'Visualizar painel financeiro' },
      { key: 'financeiro:escrever', label: 'Registrar e confirmar pagamentos' },
      { key: 'financeiro:estornar', label: 'Executar estornos' },
      { key: 'financeiro:despesas', label: 'Lançar e pagar despesas' },
    ],
  },
  {
    group: 'Cadastros, Simulações e Auditoria',
    items: [
      { key: 'cadastros:ler', label: 'Ver veículos, fornecedores e pontos' },
      {
        key: 'cadastros:escrever',
        label: 'Gerenciar veículos, fornecedores e pontos',
      },
      { key: 'simulacoes:ler', label: 'Visualizar simulações' },
      { key: 'simulacoes:escrever', label: 'Criar cenários de simulação' },
      { key: 'auditoria:ler', label: 'Consultar auditoria e integridade' },
    ],
  },
];

export const ALL_GRANULAR_PERMISSIONS: ReadonlyArray<GranularPermission> =
  PERMISSION_CATALOG.flatMap((group) => group.items.map((item) => item.key));

export interface CustomPermissionsMap {
  conceder: GranularPermission[];
  revogar: GranularPermission[];
}

export function parseCustomPermissions(rawJson?: string): CustomPermissionsMap {
  if (!rawJson || !rawJson.trim()) {
    return { conceder: [], revogar: [] };
  }
  try {
    const parsed = JSON.parse(rawJson) as {
      conceder?: unknown;
      revogar?: unknown;
    };
    const known = new Set<string>(ALL_GRANULAR_PERMISSIONS);
    const conceder = Array.isArray(parsed?.conceder)
      ? parsed.conceder
          .map((p) => String(p || '').trim())
          .filter((p): p is GranularPermission => p !== '*' && known.has(p))
      : [];
    const revogar = Array.isArray(parsed?.revogar)
      ? parsed.revogar
          .map((p) => String(p || '').trim())
          .filter((p): p is GranularPermission => p !== '*' && known.has(p))
      : [];
    return { conceder, revogar };
  } catch {
    return { conceder: [], revogar: [] };
  }
}

export function isRestrictedFinanceOrAuditPermission(
  perm: string
): boolean {
  return perm.startsWith('financeiro:') || perm.startsWith('auditoria:');
}

export function resolveEffectivePermissions(
  perfil: PerfilUsuario,
  rawCustomJson?: string
): PermissaoSistema[] {
  if (perfil === 'ADMINISTRADOR' || perfil === 'PROPRIETARIO_MASTER') {
    return ['*'];
  }
  const base = new Set<PermissaoSistema>(PERMISSOES_POR_PERFIL[perfil] ?? []);
  const restrictedProfile = perfil === 'OPERACIONAL' || perfil === 'CONSULTA';
  const custom = parseCustomPermissions(rawCustomJson);
  for (const p of custom.conceder) {
    if (restrictedProfile && isRestrictedFinanceOrAuditPermission(p)) {
      continue;
    }
    base.add(p);
  }
  for (const p of custom.revogar) {
    base.delete(p);
  }
  return Array.from(base);
}

export function buildCustomPermissionsJson(
  perfil: PerfilUsuario,
  selectedPermissions: ReadonlyArray<GranularPermission>
): string {
  if (perfil === 'ADMINISTRADOR' || perfil === 'PROPRIETARIO_MASTER') {
    return '{}';
  }
  const restrictedProfile = perfil === 'OPERACIONAL' || perfil === 'CONSULTA';
  const base = new Set<string>(PERMISSOES_POR_PERFIL[perfil] ?? []);
  const selected = new Set<string>(
    selectedPermissions.filter(
      (p) =>
        ALL_GRANULAR_PERMISSIONS.includes(p) &&
        !(restrictedProfile && isRestrictedFinanceOrAuditPermission(p))
    )
  );

  const conceder = ALL_GRANULAR_PERMISSIONS.filter(
    (p) =>
      !base.has(p) &&
      selected.has(p) &&
      !(restrictedProfile && isRestrictedFinanceOrAuditPermission(p))
  );
  const revogar = ALL_GRANULAR_PERMISSIONS.filter(
    (p) => base.has(p) && !selected.has(p)
  );

  if (conceder.length === 0 && revogar.length === 0) {
    return '{}';
  }
  return JSON.stringify({ conceder, revogar });
}

export function validateUsernameFormat(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) {
    return null;
  }
  if (!/^[a-z0-9][a-z0-9._@-]{2,79}$/.test(clean)) {
    return 'Identificador deve ter de 3 a 80 caracteres, iniciando por letra ou número e usando apenas letras minúsculas, números, ".", "_", "@" ou "-".';
  }
  return null;
}

export function validateAuthorizedEmail(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) {
    return 'Informe o e-mail autorizado do colaborador.';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(clean)) {
    return 'Informe um endereço de e-mail válido.';
  }
  return null;
}

export const validateAuthorizedGoogleEmail = validateAuthorizedEmail;

export function deriveUsernameFromEmail(email: string): string {
  const clean = email.trim().toLowerCase();
  if (!clean) return '';
  const local = (clean.split('@')[0] || '')
    .replace(/[^a-z0-9._-]/g, '.')
    .replace(/^[^a-z0-9]+/, '');
  if (/^[a-z0-9][a-z0-9._@-]{2,79}$/.test(local)) {
    return local;
  }
  return clean.slice(0, 80);
}

export interface UserFormState {
  id?: string;
  nome_completo: string;
  username: string;
  email: string;
  perfil: PerfilUsuario;
  status: 'ATIVO' | 'INATIVO';
  selectedPermissions: GranularPermission[];
}

export function createDefaultUserFormState(): UserFormState {
  const defaultRole: PerfilUsuario = 'OPERACIONAL';
  return {
    nome_completo: '',
    username: '',
    email: '',
    perfil: defaultRole,
    status: 'ATIVO',
    selectedPermissions: PERMISSOES_POR_PERFIL[defaultRole].filter(
      (p): p is GranularPermission => p !== '*'
    ),
  };
}

export function userFormStateFromRecord(user: UsuarioSistema): UserFormState {
  const effective = resolveEffectivePermissions(
    user.perfil,
    user.permissoes_customizadas_json
  ).filter((p): p is GranularPermission => p !== '*');
  return {
    id: user.id,
    nome_completo: user.nome_completo,
    username: user.username,
    email: user.email || '',
    perfil: user.perfil,
    status: user.status,
    selectedPermissions:
      user.perfil === 'ADMINISTRADOR' || user.perfil === 'PROPRIETARIO_MASTER'
        ? [...ALL_GRANULAR_PERMISSIONS]
        : effective,
  };
}

export function buildSalvarUsuarioPayload(
  form: UserFormState
): SalvarUsuarioPayload {
  const emailNormalized = form.email.trim().toLowerCase();
  const usernameNormalized =
    form.username.trim().toLowerCase() ||
    deriveUsernameFromEmail(emailNormalized);

  return {
    ...(form.id ? { id: form.id } : {}),
    nome_completo: form.nome_completo.trim(),
    username: usernameNormalized,
    email: emailNormalized,
    perfil: form.perfil,
    status: form.status,
    permissoes_customizadas_json: buildCustomPermissionsJson(
      form.perfil,
      form.selectedPermissions
    ),
  };
}

export function formatLastLoginPtBr(iso?: string): string {
  if (!iso || !iso.trim()) {
    return 'Nunca acessou';
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return 'Nunca acessou';
  }
  return parsed.toLocaleString('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
}
