/**
 * Suite de validação de segurança das regras Firestore (Dirty Dozen + Matriz RBAC).
 *
 * Em ambiente sem emulador Firestore JVM ativo, valida estaticamente:
 * 1) Presença de todas as coleções do `firebase-blueprint.json` no `firestore.rules`.
 * 2) Ausência de padrões inseguros (wildcard allow, list aberto, write sem validação).
 * 3) Presença explícita dos 12 vetores de ataque (Dirty Dozen) bloqueados pelas regras.
 *
 * Quando executado com Firebase Emulator (`FIRESTORE_EMULATOR_HOST`), também pode
 * ser estendido com `@firebase/rules-unit-testing`.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

interface DirtyDozenCase {
  id: string;
  name: string;
  targetCollection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  assertRuleProtection: (rulesContent: string) => void;
}

const rootDir = process.cwd();
const blueprintPath = path.join(rootDir, 'firebase-blueprint.json');
const rulesPath = fs.existsSync(path.join(rootDir, 'firestore.rules'))
  ? path.join(rootDir, 'firestore.rules')
  : path.join(rootDir, 'DRAFT_firestore.rules');

const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8')) as {
  firestore: Record<string, { schema: { $ref: string }; description: string }>;
};
const rulesContent = fs.readFileSync(rulesPath, 'utf8');

const ownerEmail = 'odysseyturpp@gmail.com';

assert.match(rulesContent, new RegExp("authEmailLower\\(\\) == '" + ownerEmail + "'"));
assert.match(rulesContent, new RegExp("incoming\\(\\)\\.email == '" + ownerEmail + "'"));
assert.doesNotMatch(rulesContent, /vinyalonso3@gmail\\.com/);

const dirtyDozenPayloads: DirtyDozenCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated read/write on excursoes',
    targetCollection: 'excursoes',
    operation: 'get',
    payload: { id: 'exc_1' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;/);
      assert.match(rules, /function isEmailVerifiedSignedIn\(\)[\s\S]*request\.auth != null/);
    },
  },
  {
    id: 'DD-02',
    name: 'Unverified email admin spoof attack',
    targetCollection: 'usuarios',
    operation: 'create',
    payload: { email: 'odysseyturpp@gmail.com', email_verified: false, perfil: 'PROPRIETARIO_MASTER' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /request\.auth\.token\.email_verified == true/);
    },
  },
  {
    id: 'DD-03',
    name: 'Self-privilege escalation on usuarios',
    targetCollection: 'usuarios',
    operation: 'update',
    payload: { perfil: 'ADMINISTRADOR', permissoes_extras: ['*'] },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/usuarios\/\{usuarioId\}[\s\S]*allow update:[\s\S]*isAdmin\(\)/);
    },
  },
  {
    id: 'DD-04',
    name: 'Cross-email allowlist hijack on auth_uid_index',
    targetCollection: 'auth_uid_index',
    operation: 'create',
    payload: { uid: 'attacker_uid', id_usuario: 'usr_master', email: 'attacker@evil.com' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/auth_uid_index\/\{uid\}[\s\S]*email == authEmailLower\(\)/);
      assert.match(rules, /match \/sistema_bootstrap\/\{lockId\}[\s\S]*lockId == 'master_lock'[\s\S]*allow update, delete: if false;/);
      assert.match(rules, /existsAfter\(\/databases\/\$\(database\)\/documents\/sistema_bootstrap\/master_lock\)/);
    },
  },
  {
    id: 'DD-05',
    name: 'Financial collection access by OPERACIONAL role',
    targetCollection: 'pagamentos',
    operation: 'list',
    payload: { role: 'OPERACIONAL' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/pagamentos\/\{pagamentoId\}[\s\S]*allow get:[\s\S]*canReadFinance\(\)/);
      assert.match(rules, /match \/despesas\/\{despesaId\}[\s\S]*allow get:[\s\S]*canReadFinance\(\)/);
    },
  },
  {
    id: 'DD-06',
    name: 'Write attempt by CONSULTA role on clientes/reservas',
    targetCollection: 'reservas',
    operation: 'create',
    payload: { role: 'CONSULTA', id: 'res_evil' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/reservas\/\{reservaId\}[\s\S]*allow create:[\s\S]*canWriteOperations\(\)/);
      const fnMatch = rules.match(/function canWriteOperations\(\)\s*\{([^}]+)\}/);
      assert.ok(fnMatch, 'canWriteOperations deve existir');
      assert.match(fnMatch[1], /'OPERACIONAL'/);
      assert.doesNotMatch(fnMatch[1], /'CONSULTA'/);
    },
  },
  {
    id: 'DD-07',
    name: 'Float or negative monetary centavos injection',
    targetCollection: 'excursoes',
    operation: 'create',
    payload: { preco_venda_padrao_centavos: 199.95 },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /preco_venda_padrao_centavos is int/);
      assert.match(rules, /valor_centavos is int/);
    },
  },
  {
    id: 'DD-08',
    name: 'Shadow ghost field injection (isVerifiedOverride)',
    targetCollection: 'clientes',
    operation: 'create',
    payload: { id: 'cli_1', nome_completo: 'Teste', isVerifiedOverride: true },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /data\.keys\(\)\.hasOnly\(/);
    },
  },
  {
    id: 'DD-09',
    name: 'Invalid document ID / size overflow poisoning',
    targetCollection: 'reservas',
    operation: 'create',
    payload: { id: '../admin', titulo: 'x'.repeat(50000) },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /function isValidId\(id\)[\s\S]*id\.matches\('\^\[a-zA-Z0-9_\\\\-\]\+\$'\)/);
    },
  },
  {
    id: 'DD-10',
    name: 'Audit log update/delete or author spoofing',
    targetCollection: 'auditoria',
    operation: 'delete',
    payload: { usuario_uid: 'other_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /match \/auditoria\/\{auditId\}[\s\S]*allow update, delete: if false;/);
      assert.match(rules, /function isValidAuditoria\(data\)[\s\S]*data\.usuario_uid == request\.auth\.uid/);
    },
  },
  {
    id: 'DD-11',
    name: 'Terminal state update bypass on cancelled reservation / converted quote',
    targetCollection: 'cotacoes',
    operation: 'update',
    payload: { status: 'ENVIADA' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /existing\(\)\.status != 'CONVERTIDA'/);
      assert.match(rules, /existing\(\)\.status_reserva != 'CANCELADA'/);
    },
  },
  {
    id: 'DD-12',
    name: 'Client-provided fake createdAt/updatedAt timestamp',
    targetCollection: 'clientes',
    operation: 'create',
    payload: { createdAt: '1999-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    assertRuleProtection: (rules) => {
      assert.match(rules, /incoming\(\)\.createdAt == request\.time/);
      assert.match(rules, /incoming\(\)\.updatedAt == request\.time/);
    },
  },
];

// 1. Verify every blueprint path is explicitly matched in rules
const blueprintPaths = Object.keys(blueprint.firestore);
assert.ok(blueprintPaths.length >= 40, 'Esperava todas as coleções do blueprint mapeadas.');

for (const collectionPath of blueprintPaths) {
  const collectionName = collectionPath.split('/')[1];
  const regex = new RegExp(`match \\/${collectionName}\\/\\{`);
  assert.match(
    rulesContent,
    regex,
    `Coleção do blueprint ausente em firestore.rules: /${collectionName}`
  );
}

// 2. Verify Dirty Dozen rules assertions
for (const dd of dirtyDozenPayloads) {
  dd.assertRuleProtection(rulesContent);
}

// 3. Verify updated Fases 3-5 schema fields and permissions in firestore.rules
assert.match(rulesContent, /function isOptMapList\(/);
assert.match(rulesContent, /isOptMapList\(data, 'cidades_roteiro', 20\)/);
assert.match(rulesContent, /isOptStr\(data, 'id_servico_catalogo', 128\)/);
assert.match(rulesContent, /isOptStr\(data, 'grupo_categoria', 40\)/);
assert.match(rulesContent, /isOptBool\(data, 'combustivel_incluso'\)/);
assert.match(rulesContent, /isOptIntNonNeg\(data, 'qtd_pessoas'\)/);
assert.match(rulesContent, /isOptIntNonNeg\(data, 'qtd_noites'\)/);
assert.match(rulesContent, /isOptIntNonNeg\(data, 'valor_realizado_centavos'\)/);
assert.match(rulesContent, /isOptMapList\(data, 'passeios_inclusos', 40\)/);
assert.match(rulesContent, /match \/produtos\/\{produtoId\}[\s\S]*allow delete: if isValidId\(produtoId\) && canWriteSales\(\);/);
assert.match(rulesContent, /function isValidServicoCatalogo\(data\)[\s\S]*duracao_horas[\s\S]*inclui_transporte/);
assert.match(rulesContent, /match \/usuarios\/\{usuarioId\}[\s\S]*allow update:[\s\S]*isValidUsuario\(incoming\(\)\)[\s\S]*existing\(\)\.createdAt is timestamp[\s\S]*!isValidUsuario\(existing\(\)\)/);
assert.match(rulesContent, /match \/auth_uid_index\/\{uid\}[\s\S]*allow update:[\s\S]*isValidAuthUidIndex\(incoming\(\)\)/);

console.log(
  `OK: ${blueprintPaths.length} coleções do blueprint protegidas e ${dirtyDozenPayloads.length}/12 vetores Dirty Dozen validados em ${path.basename(rulesPath)}.`
);
