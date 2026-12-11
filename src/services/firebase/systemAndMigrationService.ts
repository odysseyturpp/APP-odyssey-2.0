import {
  fromCentavos,
  parsePtBrNumber,
  toCentavos,
} from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  cleanText,
  computeCategoriaEtaria,
  generateId,
  maskCpf,
  maskDocument,
  normalizeEmail,
  sanitizeId,
  sha256Hex,
} from './helpers';
import { OdysseyServiceError, type OdysseyStore } from './storeAdapter';
import type {
  LegacyImportIssue,
  LegacyImportReport,
  LegacyImportSummaryItem,
  LegacySheetTabName,
  RestaurarBackupPayload,
} from '../../types/odyssey';

const BACKUP_COLLECTIONS = [
  'usuarios',
  'perfis',
  'permissoes',
  'clientes',
  'passageiros',
  'dependentes',
  'fornecedores',
  'veiculos',
  'pontos_embarque',
  'excursoes',
  'assentos',
  'embarques',
  'excursao_roteiro',
  'excursao_servicos',
  'reservas',
  'reserva_passageiros',
  'lista_espera',
  'pagamentos',
  'parcelas',
  'alocacoes_pagamento',
  'estornos_pagamentos',
  'despesas',
  'pagamentos_despesas',
  'custos',
  'receitas',
  'fluxo_caixa',
  'lancamentos_financeiros',
  'produtos',
  'pacotes',
  'crm_leads',
  'crm_interacoes',
  'crm_tarefas',
  'cotacoes',
  'cotacao_opcoes',
  'vendas',
  'venda_passageiros',
  'configuracoes',
  'auditoria',
  'notificacoes',
] as const;

export async function verificarIntegridadeAuditoria(
  store: OdysseyStore
): Promise<{
  ok: boolean;
  total_registros: number;
  inconsistencias: Array<{
    id: string;
    motivo: string;
  }>;
  verificado_em: string;
}> {
  await requireAuthenticatedActor(store, 'auditoria:ler');
  const logs = await store.listDocs<Record<string, unknown>>('auditoria', {
    limitCount: 2000,
  });

  const sorted = [...logs].sort((a, b) =>
    String(a.data_hora || '').localeCompare(String(b.data_hora || ''))
  );

  const inconsistencias: Array<{ id: string; motivo: string }> = [];

  for (let i = 0; i < sorted.length; i++) {
    const item = sorted[i];
    const id = String(item.id || '');
    const expectedHash = await sha256Hex(
      [
        id,
        String(item.usuario_id || ''),
        String(item.usuario_uid || ''),
        String(item.usuario_email || ''),
        String(item.acao || ''),
        String(item.aba_entidade || ''),
        String(item.id_entidade || ''),
        cleanText(item.motivo, 500),
        String(item.dados_antes || ''),
        String(item.dados_depois || ''),
        String(item.hash_anterior || ''),
        String(item.data_hora || ''),
      ].join('|')
    );

    if (item.hash_atual && String(item.hash_atual) !== expectedHash) {
      inconsistencias.push({
        id,
        motivo: 'Hash SHA-256 divergente do conteúdo canônico (possível adulteração).',
      });
    }
  }

  return {
    ok: inconsistencias.length === 0,
    total_registros: sorted.length,
    inconsistencias,
    verificado_em: store.nowIso(),
  };
}

export async function reconciliarSistema(
  store: OdysseyStore
): Promise<{
  ok: boolean;
  executado_em: string;
  reservas_verificadas: number;
  excursoes_recalculadas: number;
  reparos_aplicados: number;
  divergencias: Array<{ entidade: string; id: string; detalhe: string }>;
}> {
  const { actor } = await requireAuthenticatedActor(store, 'auditoria:ler');
  const [excursoes, assentos, reservas, pagamentos, estornos] = await Promise.all([
    store.listDocs<Record<string, unknown>>('excursoes', { limitCount: 400 }),
    store.listDocs<Record<string, unknown>>('assentos', { limitCount: 3000 }),
    store.listDocs<Record<string, unknown>>('reservas', { limitCount: 1500 }),
    store.listDocs<Record<string, unknown>>('pagamentos', { limitCount: 2000 }),
    store.listDocs<Record<string, unknown>>('estornos_pagamentos', {
      limitCount: 1000,
    }),
  ]);

  const divergencias: Array<{ entidade: string; id: string; detalhe: string }> = [];
  let reparos = 0;

  const estByPag = new Map<string, number>();
  for (const e of estornos) {
    const pid = String(e.id_pagamento || '');
    estByPag.set(
      pid,
      (estByPag.get(pid) || 0) + Number(e.valor_estornado_centavos ?? 0)
    );
  }

  const resMap = new Map(reservas.map((r) => [String(r.id), r]));

  // 1. Verifica assentos com reserva ausente ou cancelada
  for (const a of assentos) {
    const rid = String(a.id_reserva_atual || '');
    if (
      (a.status_assento === 'PRE_RESERVADO' || a.status_assento === 'CONFIRMADO') &&
      rid
    ) {
      const res = resMap.get(rid);
      if (
        !res ||
        res.status_reserva === 'CANCELADA' ||
        res.status_reserva === 'EXPIRADA'
      ) {
        divergencias.push({
          entidade: 'ASSENTOS',
          id: String(a.id),
          detalhe: `Assento ${a.numero_assento} estava preso à reserva ${rid} (${res?.status_reserva || 'INEXISTENTE'}) e foi liberado.`,
        });
        await store.updateDoc('assentos', String(a.id), {
          status_assento: 'LIVRE',
          id_reserva_atual: '',
          id_passageiro_atual: '',
          updatedAt: store.serverTimestampValue(),
        });
        a.status_assento = 'LIVRE';
        reparos++;
      }
    }
  }

  // 2. Recalcula contadores derivados em excursões
  let excursoesRecalculadas = 0;
  for (const exc of excursoes) {
    const excId = String(exc.id);
    const excSeats = assentos.filter((a) => a.id_excursao === excId);
    const ocupados = excSeats.filter(
      (a) => a.status_assento === 'PRE_RESERVADO' || a.status_assento === 'CONFIRMADO'
    ).length;
    const bloqueados = excSeats.filter(
      (a) => a.status_assento === 'BLOQUEADO'
    ).length;

    if (
      Number(exc.assentos_reservados_count ?? 0) !== ocupados ||
      Number(exc.qtd_assentos_bloqueados ?? 0) !== bloqueados
    ) {
      divergencias.push({
        entidade: 'EXCURSOES',
        id: excId,
        detalhe: `Contadores de assentos recalculados (ocupados=${ocupados}, bloqueados=${bloqueados}).`,
      });
      await store.updateDoc('excursoes', excId, {
        assentos_reservados_count: ocupados,
        qtd_assentos_bloqueados: bloqueados,
        updatedAt: store.serverTimestampValue(),
      });
      reparos++;
    }
    excursoesRecalculadas++;
  }

  // 3. Reconcilia valor_pago_centavos das reservas vs pagamentos líquidos confirmados
  for (const res of reservas) {
    const rid = String(res.id);
    const pagLiquidoCent = pagamentos
      .filter(
        (p) =>
          p.id_origem === rid &&
          p.status_pagamento === 'CONFIRMADO'
      )
      .reduce((acc, p) => {
        const bruto = Number(p.valor_centavos ?? 0);
        const est = estByPag.get(String(p.id)) || 0;
        return acc + Math.max(0, bruto - est);
      }, 0);

    const totalLiq = Number(res.valor_liquido_centavos ?? 0);
    const saldoEsperado = Math.max(0, totalLiq - pagLiquidoCent);

    if (
      Number(res.valor_pago_centavos ?? 0) !== pagLiquidoCent ||
      Number(res.saldo_pendente_centavos ?? 0) !== saldoEsperado
    ) {
      if (res.status_reserva !== 'CANCELADA') {
        divergencias.push({
          entidade: 'RESERVAS',
          id: rid,
          detalhe: `Saldo da reserva recalculado (pago=${fromCentavos(pagLiquidoCent)}, pendente=${fromCentavos(saldoEsperado)}).`,
        });
        const stFin =
          pagLiquidoCent <= 0
            ? 'PENDENTE'
            : saldoEsperado <= 0
              ? 'QUITADO'
              : 'SINAL_PAGO';
        await store.updateDoc('reservas', rid, {
          valor_pago_centavos: pagLiquidoCent,
          saldo_pendente_centavos: saldoEsperado,
          status_financeiro: stFin,
          updatedAt: store.serverTimestampValue(),
        });
        reparos++;
      }
    }
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'RECONCILIAR_SISTEMA',
    aba_entidade: 'SISTEMA',
    id_entidade: 'RECONCILIACAO',
    dados_depois: {
      excursoes_recalculadas: excursoesRecalculadas,
      reservas_verificadas: reservas.length,
      reparos_aplicados: reparos,
    },
  });

  return {
    ok: divergencias.length === 0,
    executado_em: store.nowIso(),
    reservas_verificadas: reservas.length,
    excursoes_recalculadas: excursoesRecalculadas,
    reparos_aplicados: reparos,
    divergencias,
  };
}

export async function recuperarOperacoesPendentes(
  store: OdysseyStore
): Promise<{
  verificado_em: string;
  pre_reservas_vencidas: number;
  pagamentos_pendentes_conferencia: number;
  pagamentos_a_liquidar: number;
  detalhes: {
    reservas_vencidas_ids: string[];
    pagamentos_conferencia_ids: string[];
  };
}> {
  await requireAuthenticatedActor(store, 'auditoria:ler');
  const nowIso = store.nowIso();
  const [reservas, pagamentos] = await Promise.all([
    store.listDocs<Record<string, unknown>>('reservas', { limitCount: 1500 }),
    store.listDocs<Record<string, unknown>>('pagamentos', { limitCount: 1500 }),
  ]);

  const vencidas = reservas.filter(
    (r) =>
      (r.status_reserva === 'PRE_RESERVA' ||
        r.status_reserva === 'AGUARDANDO_SINAL') &&
      r.expira_em &&
      String(r.expira_em) <= nowIso
  );
  const pendConf = pagamentos.filter(
    (p) => p.status_pagamento === 'PENDENTE_CONFERENCIA'
  );
  const aLiquidar = pagamentos.filter(
    (p) =>
      p.status_pagamento === 'CONFIRMADO' &&
      p.situacao_liquidacao === 'A_LIQUIDAR'
  );

  return {
    verificado_em: nowIso,
    pre_reservas_vencidas: vencidas.length,
    pagamentos_pendentes_conferencia: pendConf.length,
    pagamentos_a_liquidar: aLiquidar.length,
    detalhes: {
      reservas_vencidas_ids: vencidas.map((r) => String(r.id)),
      pagamentos_conferencia_ids: pendConf.map((p) => String(p.id)),
    },
  };
}

export async function executarBackup(store: OdysseyStore): Promise<{
  versao_snapshot: string;
  gerado_em: string;
  gerado_por: string;
  checksum_sha256: string;
  total_documentos: number;
  colecoes: Record<string, Array<Record<string, unknown>>>;
}> {
  const { actor } = await requireAuthenticatedActor(store, 'auditoria:ler');
  const colecoes: Record<string, Array<Record<string, unknown>>> = {};
  let totalDocs = 0;

  for (const colName of BACKUP_COLLECTIONS) {
    const docs = await store.listDocs<Record<string, unknown>>(colName, {
      limitCount: 3000,
    });
    colecoes[colName] = docs;
    totalDocs += docs.length;
  }

  // Inclui coleções sensíveis caso acessíveis
  for (const sensCol of [
    'clientes_sensivel',
    'passageiros_sensivel',
    'fornecedores_sensivel',
  ]) {
    try {
      const docs = await store.listDocs<Record<string, unknown>>(sensCol, {
        limitCount: 3000,
      });
      colecoes[sensCol] = docs;
      totalDocs += docs.length;
    } catch {
      // Ignora caso o perfil não possua leitura do cofre sensível
    }
  }

  const geradoEm = store.nowIso();
  const checksum = await sha256Hex(JSON.stringify(colecoes));

  await appendAuditRecord(store, null, actor, {
    acao: 'EXPORTAR_BACKUP_JSON',
    aba_entidade: 'SISTEMA',
    id_entidade: 'BACKUP',
    dados_depois: { total_documentos: totalDocs, checksum_sha256: checksum },
  });

  return {
    versao_snapshot: 'odyssey-firestore-backup-v1',
    gerado_em: geradoEm,
    gerado_por: actor.email,
    checksum_sha256: checksum,
    total_documentos: totalDocs,
    colecoes,
  };
}

export async function restaurarBackup(
  store: OdysseyStore,
  payload: RestaurarBackupPayload
): Promise<{
  modo: 'ISOLADO' | 'PRODUCAO';
  valido: boolean;
  checksum_conferido: boolean;
  total_colecoes: number;
  total_documentos: number;
  restaurados: number;
  executado_em: string;
}> {
  const { actor } = await requireAuthenticatedActor(store, 'auditoria:ler');
  const raw = payload.backup_json as
    | {
        checksum_sha256?: string;
        colecoes?: Record<string, Array<Record<string, unknown>>>;
      }
    | undefined;

  if (!raw || typeof raw !== 'object' || !raw.colecoes || typeof raw.colecoes !== 'object') {
    throw new OdysseyServiceError(
      'BACKUP_INVALIDO',
      'Arquivo JSON de backup inválido: propriedade "colecoes" ausente.'
    );
  }

  const computedChecksum = await sha256Hex(JSON.stringify(raw.colecoes));
  const checksumOk =
    !raw.checksum_sha256 || raw.checksum_sha256 === computedChecksum;
  if (!checksumOk) {
    throw new OdysseyServiceError(
      'CHECKSUM_INVALIDO',
      'O checksum SHA-256 do snapshot de backup não confere. Restauração abortada.'
    );
  }

  const entries = Object.entries(raw.colecoes).filter(
    ([, docs]) => Array.isArray(docs)
  );
  const totalDocs = entries.reduce((acc, [, docs]) => acc + docs.length, 0);
  const modo =
    payload.modo === 'PRODUCAO' && payload.confirmar_sobrescrita_producao
      ? 'PRODUCAO'
      : 'ISOLADO';

  let restaurados = 0;
  if (modo === 'PRODUCAO') {
    const nowTs = store.serverTimestampValue();
    for (const [colName, docs] of entries) {
      if (colName === 'auditoria' || colName === 'sistema_bootstrap') continue; // auditoria e trava master são imutáveis
      for (const docItem of docs) {
        const id = sanitizeId(String(docItem.id || ''), colName.slice(0, 4));
        const existingDoc = await store.getDoc<Record<string, unknown>>(colName, id);
        if (existingDoc) {
          const patch: Record<string, unknown> = { ...docItem };
          delete patch.id;
          delete patch.createdAt;
          if ('updatedAt' in patch || colName !== 'fluxo_caixa') {
            patch.updatedAt = nowTs;
          }
          await store.updateDoc(colName, id, patch);
        } else {
          const toWrite: Record<string, unknown> = {
            ...docItem,
            id,
          };
          if ('updatedAt' in toWrite || colName !== 'fluxo_caixa') {
            toWrite.updatedAt = nowTs;
          }
          if ('createdAt' in toWrite || !['configuracoes', 'perfis', 'permissoes', 'categorias_financeiras', 'parcelas', 'reserva_passageiros', 'participantes', 'assentos', 'embarques', 'excursao_roteiro', 'excursao_servicos', 'pacotes', 'servicos', 'cotacao_opcoes', 'venda_passageiros', 'custos', 'alocacoes_pagamento', '_meta_contadores', 'clientes_sensivel', 'passageiros_sensivel', 'fornecedores_sensivel'].includes(colName)) {
            toWrite.createdAt = nowTs;
          }
          await store.setDoc(colName, id, toWrite);
        }
        restaurados++;
      }
    }

    await appendAuditRecord(store, null, actor, {
      acao: 'RESTAURAR_BACKUP_PRODUCAO',
      aba_entidade: 'SISTEMA',
      id_entidade: 'RESTORE',
      motivo: payload.motivo || 'Restauração controlada via JSON',
      dados_depois: { restaurados, checksum_sha256: computedChecksum },
    });
  }

  return {
    modo,
    valido: true,
    checksum_conferido: checksumOk,
    total_colecoes: entries.length,
    total_documentos: totalDocs,
    restaurados,
    executado_em: store.nowIso(),
  };
}

// ==================== IMPORTADOR LEGADO (GOOGLE SHEETS JSON / CSV) ====================

export interface LegacyImportPayload {
  jsonData?: unknown;
  csvTab?: LegacySheetTabName | string;
  csvText?: string;
}

const TAB_ALIASES: Record<string, LegacySheetTabName> = {
  USUARIOS: 'USUARIOS',
  CONFIGURACOES: 'CONFIGURACOES',
  FORNECEDORES: 'FORNECEDORES',
  VEICULOS: 'VEICULOS',
  PONTOS_EMBARQUE: 'PONTOS_EMBARQUE',
  CLIENTES: 'CLIENTES',
  PASSAGEIROS: 'PASSAGEIROS',
  EXCURSOES: 'EXCURSOES',
  ASSENTOS: 'ASSENTOS',
  RESERVAS: 'RESERVAS',
  RESERVA_PASSAGEIROS: 'RESERVA_PASSAGEIROS',
  PAGAMENTOS: 'PAGAMENTOS',
  PARCELAS: 'PARCELAS',
  DESPESAS: 'DESPESAS',
  PRODUTOS: 'PRODUTOS',
  CRM_LEADS: 'CRM_LEADS',
  COTACOES: 'COTACOES',
  VENDAS: 'VENDAS_INTERMEDIADAS',
  VENDAS_INTERMEDIADAS: 'VENDAS_INTERMEDIADAS',
  LANCAMENTOS_FINANCEIROS: 'LANCAMENTOS_FINANCEIROS',
};

const TAB_TO_COLLECTION: Record<LegacySheetTabName, string> = {
  USUARIOS: 'usuarios',
  CONFIGURACOES: 'configuracoes',
  FORNECEDORES: 'fornecedores',
  VEICULOS: 'veiculos',
  PONTOS_EMBARQUE: 'pontos_embarque',
  CLIENTES: 'clientes',
  PASSAGEIROS: 'passageiros',
  EXCURSOES: 'excursoes',
  ASSENTOS: 'assentos',
  RESERVAS: 'reservas',
  RESERVA_PASSAGEIROS: 'reserva_passageiros',
  PAGAMENTOS: 'pagamentos',
  PARCELAS: 'parcelas',
  DESPESAS: 'despesas',
  PRODUTOS: 'produtos',
  CRM_LEADS: 'crm_leads',
  COTACOES: 'cotacoes',
  VENDAS_INTERMEDIADAS: 'vendas',
  LANCAMENTOS_FINANCEIROS: 'lancamentos_financeiros',
};

const IMPORT_ORDER: LegacySheetTabName[] = [
  'CONFIGURACOES',
  'USUARIOS',
  'FORNECEDORES',
  'VEICULOS',
  'PONTOS_EMBARQUE',
  'CLIENTES',
  'PASSAGEIROS',
  'EXCURSOES',
  'ASSENTOS',
  'RESERVAS',
  'RESERVA_PASSAGEIROS',
  'PARCELAS',
  'PAGAMENTOS',
  'DESPESAS',
  'PRODUTOS',
  'CRM_LEADS',
  'COTACOES',
  'VENDAS_INTERMEDIADAS',
  'LANCAMENTOS_FINANCEIROS',
];

function normalizeTabKey(raw: string): LegacySheetTabName | null {
  const key = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return TAB_ALIASES[key] || null;
}

export function parseCsvRows(csvRaw: string): Array<Record<string, string>> {
  const clean = csvRaw.replace(/^\uFEFF/, '').trim();
  if (!clean) return [];
  const firstLine = clean.split(/\r?\n/)[0] || '';
  const delimiter =
    (firstLine.match(/;/g)?.length || 0) > (firstLine.match(/,/g)?.length || 0)
      ? ';'
      : ',';

  const rows: string[][] = [];
  let current: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];
    if (ch === '"') {
      if (inQuotes && next === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      current.push(cell.trim());
      cell = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && next === '\n') i++;
      current.push(cell.trim());
      if (current.some((c) => c.length > 0)) {
        rows.push(current);
      }
      current = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  current.push(cell.trim());
  if (current.some((c) => c.length > 0)) {
    rows.push(current);
  }

  if (rows.length < 2) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((vals) => {
    const obj: Record<string, string> = {};
    for (let j = 0; j < headers.length; j++) {
      if (headers[j]) {
        obj[headers[j]] = vals[j] ?? '';
      }
    }
    return obj;
  });
}

function normalizeDateBrOrIso(raw: unknown): string {
  const s = cleanText(raw, 40);
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(s);
  if (br) return `${br[3]}-${br[2]}-${br[1]}`;
  return '';
}

function parseMoneyCentavos(
  row: Record<string, unknown>,
  centavosKey: string,
  reaisKeys: string[]
): number {
  if (
    row[centavosKey] !== undefined &&
    row[centavosKey] !== null &&
    String(row[centavosKey]).trim() !== ''
  ) {
    const n = Number(row[centavosKey]);
    if (Number.isFinite(n)) return Math.round(n);
  }
  for (const rk of reaisKeys) {
    if (row[rk] !== undefined && row[rk] !== null && String(row[rk]).trim() !== '') {
      const parsed = parsePtBrNumber(row[rk] as string | number);
      return toCentavos(parsed);
    }
  }
  return 0;
}

function extractTabsFromPayload(
  payload: LegacyImportPayload
): Partial<Record<LegacySheetTabName, Array<Record<string, unknown>>>> {
  const result: Partial<Record<LegacySheetTabName, Array<Record<string, unknown>>>> =
    {};

  if (payload.csvText && payload.csvTab) {
    const tab = normalizeTabKey(String(payload.csvTab));
    if (!tab) {
      throw new OdysseyServiceError(
        'ABA_INVALIDA',
        `Aba CSV "${payload.csvTab}" não reconhecida para importação.`
      );
    }
    result[tab] = parseCsvRows(payload.csvText);
    return result;
  }

  const raw = payload.jsonData;
  if (!raw || typeof raw !== 'object') {
    throw new OdysseyServiceError(
      'IMPORTACAO_INVALIDA',
      'Envie um JSON exportado do Google Sheets ou um arquivo CSV válido.'
    );
  }

  const container =
    'abas' in (raw as Record<string, unknown>) &&
    typeof (raw as { abas?: unknown }).abas === 'object'
      ? ((raw as { abas: Record<string, unknown> }).abas)
      : 'colecoes' in (raw as Record<string, unknown>) &&
          typeof (raw as { colecoes?: unknown }).colecoes === 'object'
        ? ((raw as { colecoes: Record<string, unknown> }).colecoes)
        : (raw as Record<string, unknown>);

  for (const [key, val] of Object.entries(container)) {
    const tab = normalizeTabKey(key);
    if (tab && Array.isArray(val)) {
      result[tab] = val.filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) && typeof item === 'object'
      );
    }
  }
  return result;
}

async function runLegacyImportInternal(
  store: OdysseyStore,
  payload: LegacyImportPayload,
  dryRun: boolean
): Promise<LegacyImportReport> {
  const { actor } = await requireAuthenticatedActor(store, 'auditoria:ler');
  const tabs = extractTabsFromPayload(payload);
  const erros: LegacyImportIssue[] = [];
  const avisos: LegacyImportIssue[] = [];
  const resumo_por_aba: LegacyImportSummaryItem[] = [];

  // Carrega IDs existentes para validação de FKs e contagem de novos vs atualizados
  const existingIdsByCol = new Map<string, Set<string>>();
  const stagedIdsByCol = new Map<string, Set<string>>();
  for (const tab of IMPORT_ORDER) {
    const col = TAB_TO_COLLECTION[tab];
    if (!existingIdsByCol.has(col)) {
      const docs = await store.listDocs<{ id: string }>(col, { limitCount: 3000 });
      existingIdsByCol.set(col, new Set(docs.map((d) => String(d.id))));
      stagedIdsByCol.set(col, new Set());
    }
  }

  const hasId = (col: string, id: string): boolean => {
    if (!id) return false;
    return (
      Boolean(existingIdsByCol.get(col)?.has(id)) ||
      Boolean(stagedIdsByCol.get(col)?.has(id))
    );
  };

  interface StagedWrite {
    col: string;
    id: string;
    data: Record<string, unknown>;
  }
  const stagedWrites: StagedWrite[] = [];
  const seenSeatKeys = new Set<string>();
  const existingSeats = await store.listDocs<{
    id_excursao?: string;
    numero_assento?: number;
  }>('assentos', { limitCount: 3000 });
  for (const s of existingSeats) {
    if (s.id_excursao && s.numero_assento) {
      seenSeatKeys.add(`${s.id_excursao}#${s.numero_assento}`);
    }
  }

  const nowTs = store.serverTimestampValue();
  let totalLidos = 0;

  for (const tab of IMPORT_ORDER) {
    const rows = tabs[tab];
    if (!rows || rows.length === 0) continue;

    const col = TAB_TO_COLLECTION[tab];
    let novos = 0;
    let existentes = 0;
    let ignorados = 0;

    for (let idx = 0; idx < rows.length; idx++) {
      const row = rows[idx];
      const lineNum = idx + 2;
      totalLidos++;

      const rawId = cleanText(row.id || row.ID, 128);
      const docId = rawId
        ? sanitizeId(rawId, col.slice(0, 4))
        : generateId(col.slice(0, 4));
      const isExisting = Boolean(existingIdsByCol.get(col)?.has(docId));
      stagedIdsByCol.get(col)?.add(docId);

      const errCountBefore = erros.length;

      if (tab === 'CLIENTES') {
        const nome = cleanText(row.nome_completo || row.nome, 160);
        if (!nome) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: 'nome_completo',
            severidade: 'ERRO',
            mensagem: 'Cliente sem nome_completo.',
          });
        }
        const cpfRaw = cleanText(row.cpf_numero || row.cpf, 32);
        const docData: Record<string, unknown> = {
          id: docId,
          codigo_cliente: cleanText(row.codigo_cliente, 40) || `IMP-${idx + 1}`,
          nome_completo: nome || 'Sem Nome',
          cpf_mascarado: cpfRaw ? maskCpf(cpfRaw) : cleanText(row.cpf_mascarado, 32),
          data_nascimento: normalizeDateBrOrIso(row.data_nascimento),
          telefone_whatsapp: cleanText(
            row.telefone_whatsapp || row.telefone,
            40
          ),
          email: normalizeEmail(row.email),
          cidade_uf: cleanText(row.cidade_uf, 100),
          origem_contato: cleanText(row.origem_contato || row.origem_cadastro, 60) || 'PLANILHA_LEGADA',
          observacoes: cleanText(row.observacoes, 1000),
          status: ['ATIVO', 'INATIVO', 'BLOQUEADO'].includes(
            String(row.status || '').toUpperCase()
          )
            ? String(row.status).toUpperCase()
            : 'ATIVO',
          createdAt: nowTs,
          updatedAt: nowTs,
        };
        stagedWrites.push({ col, id: docId, data: docData });
        if (cpfRaw) {
          stagedWrites.push({
            col: 'clientes_sensivel',
            id: docId,
            data: {
              id: docId,
              id_cliente: docId,
              cpf_numero: cpfRaw,
              updatedAt: nowTs,
            },
          });
        }
      } else if (tab === 'PASSAGEIROS') {
        const nome = cleanText(row.nome_completo || row.nome, 160);
        if (!nome) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: 'nome_completo',
            severidade: 'ERRO',
            mensagem: 'Passageiro sem nome_completo.',
          });
        }
        const dataNasc = normalizeDateBrOrIso(row.data_nascimento);
        const etaria = computeCategoriaEtaria(dataNasc);
        const docRaw = cleanText(row.documento_numero, 40);
        const idCliente = cleanText(row.id_cliente || row.id_cliente_pessoa, 128);
        if (idCliente && !hasId('clientes', idCliente)) {
          avisos.push({
            aba: tab,
            linha: lineNum,
            campo: 'id_cliente',
            severidade: 'AVISO',
            mensagem: `Cliente vinculado "${idCliente}" não localizado.`,
          });
        }
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            id_cliente: idCliente,
            id_responsavel_financeiro: cleanText(
              row.id_responsavel_financeiro || row.id_cliente_responsavel_padrao,
              128
            ),
            nome_completo: nome || 'Passageiro',
            data_nascimento: dataNasc,
            categoria_etaria: etaria.categoria_etaria,
            crianca_colo: etaria.crianca_colo,
            documento_tipo: cleanText(row.documento_tipo, 40) || 'RG',
            documento_mascarado: docRaw
              ? maskDocument(docRaw)
              : cleanText(row.documento_mascarado, 40),
            telefone: cleanText(row.telefone || row.telefone_contato, 40),
            status: 'ATIVO',
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
        if (docRaw) {
          stagedWrites.push({
            col: 'passageiros_sensivel',
            id: docId,
            data: {
              id: docId,
              id_passageiro: docId,
              documento_numero: docRaw,
              updatedAt: nowTs,
            },
          });
        }
      } else if (tab === 'FORNECEDORES') {
        const razao = cleanText(
          row.razao_social_ou_nome || row.nome || row.nome_fantasia,
          180
        );
        if (!razao) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: 'razao_social_ou_nome',
            severidade: 'ERRO',
            mensagem: 'Fornecedor sem razão social ou nome.',
          });
        }
        const docRaw = cleanText(row.documento_numero, 40);
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            razao_social_ou_nome: razao || 'Fornecedor',
            nome_fantasia: cleanText(row.nome_fantasia, 180),
            tipo_pessoa:
              String(row.tipo_pessoa || '').toUpperCase() === 'PF' ? 'PF' : 'PJ',
            documento_mascarado: docRaw
              ? maskDocument(docRaw)
              : cleanText(row.documento_mascarado, 40),
            categoria: cleanText(row.categoria, 60),
            telefone_principal: cleanText(row.telefone_principal, 40),
            email: normalizeEmail(row.email),
            cidade_uf: cleanText(row.cidade_uf, 100),
            status: 'ATIVO',
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'VEICULOS') {
        const nomeId = cleanText(row.nome_identificacao || row.nome, 160);
        const cap = Math.max(1, Math.round(Number(row.capacidade_legal_passageiros || 46)));
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            id_fornecedor: cleanText(row.id_fornecedor, 128),
            nome_identificacao: nomeId || `Veículo ${docId}`,
            tipo_transporte:
              cleanText(row.tipo_transporte, 60) || 'ONIBUS_EXECUTIVO',
            capacidade_legal_passageiros: cap,
            qtd_assentos_fisicos_passageiros: Math.max(
              cap,
              Math.round(Number(row.qtd_assentos_fisicos_passageiros || cap))
            ),
            status: 'ATIVO',
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'PONTOS_EMBARQUE') {
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            nome_ponto: cleanText(row.nome_ponto, 160) || `Ponto ${docId}`,
            cidade: cleanText(row.cidade, 100) || 'São Paulo',
            uf: cleanText(row.uf, 10).toUpperCase() || 'SP',
            endereco_completo: cleanText(row.endereco_completo, 300),
            ponto_referencia: cleanText(row.ponto_referencia, 200),
            status: 'ATIVO',
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'EXCURSOES') {
        const titulo = cleanText(row.titulo, 200);
        const destino = cleanText(row.destino, 160);
        const dataSaida = normalizeDateBrOrIso(row.data_saida);
        if (!titulo || !destino || !dataSaida) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: !titulo ? 'titulo' : !destino ? 'destino' : 'data_saida',
            severidade: 'ERRO',
            mensagem: 'Excursão requer título, destino e data_saida válida.',
          });
        }
        const precoCent = parseMoneyCentavos(row, 'preco_venda_padrao_centavos', [
          'preco_venda_padrao',
          'preco',
        ]);
        const cap = Math.max(1, Math.round(Number(row.capacidade_legal_passageiros || 46)));
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            codigo_excursao: cleanText(row.codigo_excursao, 40) || `EXC-${idx + 1}`,
            titulo: titulo || 'Excursão',
            destino: destino || 'Destino',
            uf_destino: cleanText(row.uf_destino, 10).toUpperCase(),
            modalidade: cleanText(row.modalidade, 40) || 'BATE_VOLTA',
            data_saida: dataSaida || '2026-01-01',
            data_retorno:
              normalizeDateBrOrIso(row.data_retorno) || dataSaida || '2026-01-01',
            id_veiculo: cleanText(row.id_veiculo, 128),
            capacidade_legal_passageiros: cap,
            qtd_assentos_fisicos_passageiros: cap,
            qtd_base_planejada: Math.max(
              1,
              Math.round(Number(row.qtd_base_planejada || cap))
            ),
            preco_venda_padrao_centavos: precoCent,
            status: [
              'PLANEJAMENTO',
              'ABERTA',
              'LOTADA',
              'CONFIRMADA',
              'EM_ANDAMENTO',
              'CONCLUIDA',
              'CANCELADA',
            ].includes(String(row.status || '').toUpperCase())
              ? String(row.status).toUpperCase()
              : 'ABERTA',
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'ASSENTOS') {
        const idExc = cleanText(row.id_excursao, 128);
        const num = Math.max(1, Math.round(Number(row.numero_assento || 1)));
        const seatKey = `${idExc}#${num}`;
        if (!hasId('excursoes', idExc)) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: 'id_excursao',
            severidade: 'ERRO',
            mensagem: `Assento ${num} referencia excursão inexistente "${idExc}".`,
          });
        }
        if (seenSeatKeys.has(seatKey) && !isExisting) {
          avisos.push({
            aba: tab,
            linha: lineNum,
            campo: 'numero_assento',
            severidade: 'AVISO',
            mensagem: `Assento ${num} duplicado na excursão ${idExc}.`,
          });
        }
        seenSeatKeys.add(seatKey);
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            id_excursao: idExc,
            numero_assento: num,
            status_assento: ['LIVRE', 'PRE_RESERVADO', 'CONFIRMADO', 'BLOQUEADO'].includes(
              String(row.status_assento || '').toUpperCase()
            )
              ? String(row.status_assento).toUpperCase()
              : 'LIVRE',
            id_reserva_atual: cleanText(row.id_reserva_atual, 128),
            id_passageiro_atual: cleanText(row.id_passageiro_atual, 128),
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'RESERVAS') {
        const idExc = cleanText(row.id_excursao, 128);
        const idCli = cleanText(row.id_cliente_titular || row.id_cliente, 128);
        if (!hasId('excursoes', idExc) || !hasId('clientes', idCli)) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: !hasId('excursoes', idExc) ? 'id_excursao' : 'id_cliente_titular',
            severidade: 'ERRO',
            mensagem: `Reserva referencia excursão (${idExc}) ou cliente (${idCli}) inexistente.`,
          });
        }
        const totalCent = parseMoneyCentavos(row, 'valor_total_centavos', [
          'valor_total_bruto',
          'valor_total',
        ]);
        const descCent = parseMoneyCentavos(row, 'desconto_centavos', [
          'desconto_valor',
        ]);
        const liqCent =
          parseMoneyCentavos(row, 'valor_liquido_centavos', [
            'valor_total_liquido',
          ]) || Math.max(0, totalCent - descCent);
        const pagoCent = parseMoneyCentavos(row, 'valor_pago_centavos', [
          'valor_liquido_recebido',
          'valor_pago',
        ]);
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            codigo_reserva: cleanText(row.codigo_reserva, 40) || `RES-${idx + 1}`,
            id_excursao: idExc,
            id_cliente_titular: idCli,
            quantidade_assentos: Math.max(
              1,
              Math.round(Number(row.quantidade_assentos || row.qtd_passageiros || 1))
            ),
            valor_total_centavos: totalCent || liqCent,
            desconto_centavos: descCent,
            valor_liquido_centavos: liqCent,
            valor_pago_centavos: pagoCent,
            saldo_pendente_centavos: Math.max(0, liqCent - pagoCent),
            status_reserva: cleanText(row.status_reserva || row.status, 30) || 'CONFIRMADA',
            status_financeiro:
              pagoCent >= liqCent && liqCent > 0
                ? 'QUITADO'
                : pagoCent > 0
                  ? 'SINAL_PAGO'
                  : 'PENDENTE',
            data_reserva: normalizeDateBrOrIso(row.data_reserva) || store.nowIso().slice(0, 10),
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'PAGAMENTOS') {
        const valorCent = parseMoneyCentavos(row, 'valor_centavos', [
          'valor_recebido_bruto',
          'valor',
        ]);
        if (valorCent <= 0) {
          erros.push({
            aba: tab,
            linha: lineNum,
            campo: 'valor_recebido_bruto',
            severidade: 'ERRO',
            mensagem: 'Pagamento precisa de valor positivo.',
          });
        }
        const taxaCent = parseMoneyCentavos(row, 'taxa_operadora_centavos', [
          'taxa_operadora_valor',
        ]);
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            id_origem: cleanText(row.id_origem || row.id_reserva, 128),
            tipo_origem: 'RESERVA',
            id_excursao: cleanText(row.id_excursao, 128),
            valor_centavos: Math.max(1, valorCent),
            taxa_operadora_centavos: taxaCent,
            valor_liquido_centavos: Math.max(0, valorCent - taxaCent),
            forma_pagamento: cleanText(row.forma_pagamento, 60) || 'PIX',
            status_pagamento:
              cleanText(row.status_pagamento || row.status, 30) || 'CONFIRMADO',
            data_pagamento:
              normalizeDateBrOrIso(row.data_pagamento) ||
              store.nowIso().slice(0, 10),
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else if (tab === 'DESPESAS') {
        const valCent = parseMoneyCentavos(row, 'valor_real_centavos', [
          'valor_obrigacao',
          'valor',
        ]);
        const pagoCent = parseMoneyCentavos(row, 'valor_pago_centavos', [
          'valor_pago',
        ]);
        stagedWrites.push({
          col,
          id: docId,
          data: {
            id: docId,
            id_excursao: cleanText(row.id_excursao, 128),
            id_fornecedor: cleanText(row.id_fornecedor, 128),
            categoria: cleanText(row.categoria, 80) || 'OUTRAS_DESPESAS',
            descricao: cleanText(row.descricao, 300) || 'Despesa importada',
            valor_previsto_centavos: valCent,
            valor_real_centavos: valCent,
            valor_pago_centavos: pagoCent,
            status_pagamento:
              pagoCent >= valCent && valCent > 0
                ? 'PAGA'
                : pagoCent > 0
                  ? 'PARCIAL'
                  : 'PENDENTE',
            data_vencimento: normalizeDateBrOrIso(row.data_vencimento),
            createdAt: nowTs,
            updatedAt: nowTs,
          },
        });
      } else {
        // Demais abas suportadas (CONFIGURACOES, USUARIOS, PRODUTOS, CRM_LEADS, COTACOES, VENDAS_INTERMEDIADAS, LANCAMENTOS_FINANCEIROS, PARCELAS, RESERVA_PASSAGEIROS)
        const mapped: Record<string, unknown> = {
          ...row,
          id: docId,
          updatedAt: nowTs,
        };
        if (!['CONFIGURACOES', 'PARCELAS', 'RESERVA_PASSAGEIROS'].includes(tab)) {
          mapped.createdAt = nowTs;
        }
        stagedWrites.push({ col, id: docId, data: mapped });
      }

      if (erros.length > errCountBefore) {
        ignorados++;
      } else if (isExisting) {
        existentes++;
      } else {
        novos++;
      }
    }

    resumo_por_aba.push({
      aba: tab,
      colecao_destino: col,
      total_linhas: rows.length,
      novos,
      existentes_atualizados: existentes,
      ignorados,
    });
  }

  let totalGravados = 0;
  if (!dryRun) {
    if (erros.length > 0) {
      throw new OdysseyServiceError(
        'IMPORTACAO_COM_ERROS',
        `A importação foi bloqueada porque existem ${erros.length} erro(s) de validação.`,
        { erros, avisos, resumo_por_aba }
      );
    }
    for (const w of stagedWrites) {
      if (existingIdsByCol.get(w.col)?.has(w.id)) {
        const patch = { ...w.data };
        delete patch.id;
        delete patch.createdAt;
        await store.updateDoc(w.col, w.id, patch);
      } else {
        await store.setDoc(w.col, w.id, w.data);
      }
      totalGravados++;
    }
    await appendAuditRecord(store, null, actor, {
      acao: 'IMPORTACAO_PLANILHA_LEGADA',
      aba_entidade: 'SISTEMA',
      id_entidade: 'IMPORTADOR_LEGADO',
      dados_depois: {
        total_registros_lidos: totalLidos,
        total_gravados: totalGravados,
      },
    });
  }

  return {
    modo: dryRun ? 'DRY_RUN' : 'IMPORTACAO_REAL',
    executado_em: store.nowIso(),
    total_registros_lidos: totalLidos,
    total_gravados: totalGravados,
    erros,
    avisos,
    resumo_por_aba,
  };
}

export async function previewImportacaoPlanilhaLegada(
  store: OdysseyStore,
  payload: LegacyImportPayload
): Promise<LegacyImportReport> {
  return runLegacyImportInternal(store, payload, true);
}

export async function importarPlanilhaLegada(
  store: OdysseyStore,
  payload: LegacyImportPayload
): Promise<LegacyImportReport> {
  return runLegacyImportInternal(store, payload, false);
}
