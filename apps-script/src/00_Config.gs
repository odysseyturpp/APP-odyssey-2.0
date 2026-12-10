/**
 * 00_Config.gs
 * Constantes globais, chaves de PropertiesService e matriz de permissões (RBAC).
 */

const ODYSSEY_CONFIG = {
  NOME_PASTA_RAIZ: 'OdysseyTur_Sistema',
  SUBPASTAS: ['Comprovantes', 'Backups', 'Documentos_Viagem'],
  NOME_PLANILHA: 'OdysseyTur_DB_HOMOLOGACAO',
  ID_PLANILHA_HOMOLOGACAO_ESPERADO: '15hYFLVXgMJXI6uItMgDmWMpNFVHKt-zkQLZGgJDyLdE',
  LOCALE: 'pt_BR',
  TIMEZONE: 'America/Sao_Paulo',

  // Chaves armazenadas em PropertiesService.getScriptProperties()
  PROP_SPREADSHEET_ID: 'ODYSSEY_SPREADSHEET_ID',
  PROP_FOLDER_ID: 'ODYSSEY_ROOT_FOLDER_ID',
  PROP_SUBFOLDERS_JSON: 'ODYSSEY_SUBFOLDERS_JSON',
  PROP_SHEET_IDS: 'ODYSSEY_SHEET_IDS_JSON',
  PROP_BOOTSTRAP_DONE: 'ODYSSEY_BOOTSTRAP_COMPLETED',
  PROP_BOOTSTRAP_STATE: 'ODYSSEY_BOOTSTRAP_STATE',
  PROP_FIRST_ADMIN_CLAIMED: 'ODYSSEY_FIRST_ADMIN_CLAIMED',
  PROP_FIRST_ADMIN_SETUP_SECRET: 'ODYSSEY_FIRST_ADMIN_SETUP_SECRET',
  PROP_AUDIT_SECRET: 'ODYSSEY_AUDIT_HMAC_SECRET',
  PROP_SESSION_PEPPER: 'ODYSSEY_SESSION_PEPPER',
  PROP_DOC_PEPPER: 'ODYSSEY_DOC_HASH_PEPPER',
  PROP_AUDIT_LAST_SEQ: 'ODYSSEY_AUDIT_LAST_SEQ',
  PROP_AUDIT_LAST_HMAC: 'ODYSSEY_AUDIT_LAST_HMAC',
  PROP_SCHEMA_VERSION: 'ODYSSEY_SCHEMA_VERSION',
  PROP_PENDENCIAS_RECONCILIACAO: 'ODYSSEY_PENDENCIAS_RECONCILIACAO_JSON',
  PROP_FIREBASE_PROJECT_ID: 'ODYSSEY_FIREBASE_PROJECT_ID',
  PROP_OWNER_EMAIL: 'ODYSSEY_OWNER_EMAIL',

  BACKEND_VERSION: '2.3.0',
  SCHEMA_VERSION: '2.3.0',
  AUDIT_FORMAT_VERSION: 'v2',
  BACKUP_FORMAT_VERSION: '1.0',

  // Autenticação Firebase (E-mail e Senha + verificação RS256 via JWKS oficial)
  FIREBASE_PROJECT_ID: 'gen-lang-client-0303327763',
  FIREBASE_JWKS_URL: 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com',
  FIREBASE_JWKS_CACHE_KEY: 'firebase_securetoken_jwks_v1',
  FIREBASE_JWKS_REFRESH_COOLDOWN_KEY: 'firebase_jwks_refresh_cooldown_v1',
  FIREBASE_CLOCK_SKEW_SEGUNDOS: 60,

  // Política criptográfica herdada (mantida para compatibilidade de utilitários)
  PBKDF2_ITERATIONS: 10000,
  PBKDF2_SALT_BYTES: 32,
  PBKDF2_KEY_LEN_BYTES: 32,
  SENHA_MIN_LENGTH: 8,
  SENHA_MAX_LENGTH: 128,

  MIN_SECRET_LENGTH: 32,
  CHALLENGE_TTL_MINUTOS: 5,
  CHALLENGE_RATE_LIMIT_MAX_MINUTO: 30,
  CHALLENGE_RATE_LIMIT_MAX_POR_ORIGEM: 10,
  LOGIN_RATE_LIMIT_MAX_TENTATIVAS: 5,
  LOGIN_LOCKOUT_MINUTOS: 15,
  SESSAO_PADRAO_HORAS: 8,
  SESSAO_ESTENDIDA_HORAS: 168,
  SESSAO_MIN_HORAS: 1,
  SESSAO_MAX_HORAS: 24,
  SESSAO_MAX_ATIVAS_POR_USUARIO: 5,
  LOCK_TIMEOUT_MS: 20000,
  MAX_PAYLOAD_BYTES: 102400,
  BACKUPS_DIARIOS_MANTER: 30
};

/**
 * Perfis suportados e permissões granulares por domínio.
 * Nunca confiar em perfil enviado pelo frontend: sempre resolver via SESSOES + USUARIOS.
 */
const PERMISSOES_POR_PERFIL = {
  PROPRIETARIO_MASTER: ['*'],
  ADMINISTRADOR: ['*'],
  SOCIO: [
    'excursoes:ler', 'excursoes:escrever', 'excursoes:concluir',
    'reservas:ler', 'reservas:escrever', 'reservas:cancelar',
    'clientes:ler', 'clientes:escrever', 'clientes:documento_completo',
    'passageiros:ler', 'passageiros:escrever', 'passageiros:documento_completo', 'passageiros:sensivel',
    'financeiro:ler', 'financeiro:escrever', 'financeiro:estornar', 'financeiro:despesas',
    'cadastros:ler', 'cadastros:escrever',
    'produtos:ler', 'produtos:escrever',
    'crm:ler', 'crm:escrever',
    'cotacoes:ler', 'cotacoes:escrever',
    'vendas:ler', 'vendas:escrever', 'vendas:cancelar',
    'auditoria:ler', 'simulacoes:ler', 'simulacoes:escrever'
  ],
  FINANCEIRO: [
    'excursoes:ler',
    'reservas:ler',
    'clientes:ler', 'clientes:documento_completo',
    'passageiros:ler',
    'financeiro:ler', 'financeiro:escrever', 'financeiro:estornar', 'financeiro:despesas',
    'cadastros:ler', 'cadastros:escrever',
    'produtos:ler',
    'crm:ler',
    'cotacoes:ler',
    'vendas:ler', 'vendas:escrever',
    'simulacoes:ler', 'simulacoes:escrever'
  ],
  OPERACIONAL: [
    'excursoes:ler', 'excursoes:escrever',
    'reservas:ler', 'reservas:escrever', 'reservas:cancelar',
    'clientes:ler', 'clientes:escrever',
    'passageiros:ler', 'passageiros:escrever', 'passageiros:documento_completo', 'passageiros:sensivel',
    'cadastros:ler', 'cadastros:escrever',
    'produtos:ler', 'produtos:escrever',
    'crm:ler', 'crm:escrever',
    'cotacoes:ler', 'cotacoes:escrever',
    'vendas:ler', 'vendas:escrever', 'vendas:cancelar',
    'simulacoes:ler'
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
    'simulacoes:ler'
  ]
};
