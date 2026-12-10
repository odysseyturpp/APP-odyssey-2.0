import type {
  AtualizarExcursaoPayload,
  CriarExcursaoPayload,
  ExcursaoCidadeRoteiro,
  ExcursaoDetalheResponse,
  ExcursaoRegistro,
  ModalidadeExcursao,
  RegimeHospedagem,
  StatusExcursao,
  VeiculoRegistro,
} from '../../types/odyssey';
import type { EventType, Excursion, Status } from './data';
import { parsePtBrNumber } from './money';

export interface ExcursionFormState {
  titulo: string;
  destino: string;
  uf_destino: string;
  modalidade: ModalidadeExcursao | string;
  data_saida: string;
  hora_saida: string;
  data_retorno: string;
  hora_retorno: string;
  data_limite_quitacao: string;
  id_veiculo: string;
  capacidade_legal_passageiros: string;
  qtd_base_planejada: string;
  preco_venda_padrao: string;
  sinal_minimo_percentual: string;
  id_ponto_embarque: string;
  horario_embarque: string;
  equipe_motorista_responsavel: string;
  observacoes_regras_especificas: string;
  regime_hospedagem_padrao: RegimeHospedagem | string;
  inclui_hospedagem_passageiros: boolean;
  cidades_roteiro: ExcursaoCidadeRoteiro[];
  status: StatusExcursao;
  motivo_edicao: string;
}

export type ExcursionFormErrors = Partial<
  Record<keyof ExcursionFormState, string>
>;

export interface ExcursionValidationResult {
  valid: boolean;
  errors: ExcursionFormErrors;
  firstError: string | null;
  capacidadeNum: number;
  qtdBaseNum: number;
  precoNum: number;
  sinalRatio: number;
}

export const EXCURSAO_STATUS_LABELS: Record<StatusExcursao, string> = {
  PLANEJAMENTO: 'Planejamento',
  ABERTA: 'Aberta',
  LOTADA: 'Lotada',
  CONFIRMADA: 'Confirmada',
  EM_ANDAMENTO: 'Em andamento',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
};

export const MODALIDADE_LABELS: Record<ModalidadeExcursao, string> = {
  BATE_VOLTA: 'Bate e volta',
  PERNOITE_CURTA: 'Pernoite curta',
  MULTI_DIAS: 'Multi-dias',
  PACOTE_SEMANAL: 'Pacote semanal',
  PERSONALIZADA: 'Personalizada',
};

export const REGIME_HOSPEDAGEM_LABELS: Record<RegimeHospedagem, string> = {
  NAO_APLICA: 'Não se aplica',
  SOMENTE_CAFE: 'Somente café da manhã',
  MEIA_PENSAO: 'Meia pensão',
  PENSAO_COMPLETA: 'Pensão completa',
  ALL_INCLUSIVE: 'All inclusive',
  PERSONALIZADO: 'Personalizado',
};

const TRANSICOES_STATUS_EXCURSAO: Record<StatusExcursao, StatusExcursao[]> = {
  PLANEJAMENTO: ['ABERTA', 'CANCELADA'],
  ABERTA: ['LOTADA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CANCELADA'],
  LOTADA: ['ABERTA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CANCELADA'],
  CONFIRMADA: ['LOTADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'],
  EM_ANDAMENTO: ['CONCLUIDA', 'CANCELADA'],
  CONCLUIDA: [],
  CANCELADA: [],
};

export function getAllowedNextStatuses(
  currentStatus: StatusExcursao | string,
  canConclude: boolean
): StatusExcursao[] {
  const key = (currentStatus || 'PLANEJAMENTO') as StatusExcursao;
  const base = TRANSICOES_STATUS_EXCURSAO[key] ?? [];
  return base.filter((st) => {
    if (st === 'CANCELADA') return false;
    if (st === 'CONCLUIDA' && !canConclude) return false;
    return true;
  });
}

export function normalizeIsoDate(value?: string | null): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : trimmed;
}

export function normalizeShortTime(value?: string | null): string {
  if (!value) return '';
  const trimmed = String(value).trim();
  const match = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return trimmed;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

export function formatDateBr(value?: string | null): string {
  const iso = normalizeIsoDate(value);
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return value ? String(value) : '—';
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function calcularDuracaoDiasNoites(
  dataSaida?: string | null,
  dataRetorno?: string | null
): { dias: number; noites: number } | null {
  const sai = normalizeIsoDate(dataSaida);
  const ret = normalizeIsoDate(dataRetorno);
  if (!isValidIsoDate(sai) || !isValidIsoDate(ret)) return null;
  if (ret < sai) return null;
  if (ret === sai) return { dias: 1, noites: 0 };
  const [ys, ms, ds] = sai.split('-').map(Number);
  const [yr, mr, dr] = ret.split('-').map(Number);
  const msSaida = Date.UTC(ys, ms - 1, ds);
  const msRetorno = Date.UTC(yr, mr - 1, dr);
  const noites = Math.max(0, Math.round((msRetorno - msSaida) / 86_400_000));
  return { dias: noites + 1, noites };
}

export function normalizeCidadesRoteiro(
  cidades?: ExcursaoCidadeRoteiro[]
): ExcursaoCidadeRoteiro[] {
  if (!Array.isArray(cidades)) return [];
  return cidades
    .map((item, idx) => ({
      cidade: String(item.cidade || '').trim().slice(0, 140),
      uf: String(item.uf || '')
        .trim()
        .toUpperCase()
        .slice(0, 2),
      ordem: idx + 1,
      qtd_noites:
        item.qtd_noites !== undefined &&
        item.qtd_noites !== null &&
        Number.isFinite(Number(item.qtd_noites))
          ? Math.max(0, Math.trunc(Number(item.qtd_noites)))
          : 0,
      observacoes: String(item.observacoes || '').trim().slice(0, 300),
    }))
    .filter((item) => item.cidade.length > 0);
}

export function formatCurrencyBrl(value?: number | null): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return 'R$ 0,00';
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function formatStatusExcursao(status?: string | null): string {
  if (!status) return 'Planejamento';
  return (
    EXCURSAO_STATUS_LABELS[status as StatusExcursao] ??
    String(status).replace(/_/g, ' ')
  );
}

export function getExcursionVisualStatus(
  exc: Pick<
    ExcursaoRegistro,
    | 'status'
    | 'vagas_disponiveis'
    | 'capacidade_legal_passageiros'
    | 'qtd_passageiros_totais_ativos'
  >
): Status {
  const st = String(exc.status || '').toUpperCase();
  if (st === 'CANCELADA') return 'cancelled';
  if (st === 'LOTADA') return 'attention';
  const vagas = calculateAvailableSpots(exc);
  const cap = Number(exc.capacidade_legal_passageiros || 0);
  if (cap > 0 && vagas > 0 && vagas <= Math.max(3, Math.ceil(cap * 0.12))) {
    return 'attention';
  }
  if (st === 'CONFIRMADA' || st === 'EM_ANDAMENTO' || st === 'CONCLUIDA') {
    return 'confirmed';
  }
  return 'scheduled';
}

export function calculateAvailableSpots(
  exc: Pick<
    ExcursaoRegistro,
    | 'vagas_disponiveis'
    | 'capacidade_legal_passageiros'
    | 'qtd_passageiros_totais_ativos'
    | 'qtd_pessoas_tripulacao_salao'
  >
): number {
  if (
    exc.vagas_disponiveis !== undefined &&
    exc.vagas_disponiveis !== null &&
    Number.isFinite(Number(exc.vagas_disponiveis))
  ) {
    return Math.max(0, Number(exc.vagas_disponiveis));
  }
  const cap = Number(exc.capacidade_legal_passageiros || 0);
  const ativos = Number(exc.qtd_passageiros_totais_ativos || 0);
  const trip = Number(exc.qtd_pessoas_tripulacao_salao || 0);
  return Math.max(0, cap - ativos - trip);
}

export function getActiveOccupiedCount(
  exc?: Pick<
    ExcursaoRegistro,
    'qtd_passageiros_totais_ativos' | 'qtd_pessoas_tripulacao_salao'
  > | null
): number {
  if (!exc) return 0;
  return (
    Number(exc.qtd_passageiros_totais_ativos || 0) +
    Number(exc.qtd_pessoas_tripulacao_salao || 0)
  );
}

export function createDefaultExcursionFormState(options?: {
  defaultVehicle?: VeiculoRegistro | null;
  defaultBoardingId?: string;
}): ExcursionFormState {
  const cap = options?.defaultVehicle?.capacidade_legal_passageiros
    ? String(options.defaultVehicle.capacidade_legal_passageiros)
    : '44';
  const basePlanejada = options?.defaultVehicle?.capacidade_legal_passageiros
    ? String(
        Math.max(
          1,
          Math.round(options.defaultVehicle.capacidade_legal_passageiros * 0.7)
        )
      )
    : '30';

  return {
    titulo: '',
    destino: '',
    uf_destino: 'SP',
    modalidade: 'MULTI_DIAS',
    data_saida: '',
    hora_saida: '06:00',
    data_retorno: '',
    hora_retorno: '22:00',
    data_limite_quitacao: '',
    id_veiculo: options?.defaultVehicle?.id ?? '',
    capacidade_legal_passageiros: cap,
    qtd_base_planejada: basePlanejada,
    preco_venda_padrao: '',
    sinal_minimo_percentual: '30',
    id_ponto_embarque: options?.defaultBoardingId ?? '',
    horario_embarque: '05:45',
    equipe_motorista_responsavel: '',
    observacoes_regras_especificas: '',
    regime_hospedagem_padrao: 'NAO_APLICA',
    inclui_hospedagem_passageiros: false,
    cidades_roteiro: [],
    status: 'ABERTA',
    motivo_edicao: '',
  };
}

export function formStateFromExcursionDetail(
  detail: ExcursaoDetalheResponse
): ExcursionFormState {
  const exc = detail.excursao;
  const primeiroEmbarque = detail.embarques.find(
    (eb) => eb.status !== 'CANCELADO'
  );
  const rawSinal = Number(exc.sinal_minimo_percentual);
  const sinalPercent =
    exc.sinal_minimo_percentual !== undefined &&
    exc.sinal_minimo_percentual !== null &&
    Number.isFinite(rawSinal)
      ? rawSinal <= 1
        ? Math.round(rawSinal * 100)
        : Math.round(rawSinal)
      : 30;

  return {
    titulo: String(exc.titulo || ''),
    destino: String(exc.destino || ''),
    uf_destino: String(exc.uf_destino || ''),
    modalidade: String(exc.modalidade || 'MULTI_DIAS'),
    data_saida: normalizeIsoDate(exc.data_saida),
    hora_saida: normalizeShortTime(exc.hora_saida) || '06:00',
    data_retorno: normalizeIsoDate(exc.data_retorno),
    hora_retorno: normalizeShortTime(exc.hora_retorno) || '22:00',
    data_limite_quitacao: normalizeIsoDate(exc.data_limite_quitacao),
    id_veiculo: String(exc.id_veiculo || ''),
    capacidade_legal_passageiros: String(exc.capacidade_legal_passageiros ?? ''),
    qtd_base_planejada: String(exc.qtd_base_planejada ?? ''),
    preco_venda_padrao:
      exc.preco_venda_padrao !== undefined && exc.preco_venda_padrao !== null
        ? String(exc.preco_venda_padrao)
        : '',
    sinal_minimo_percentual: String(sinalPercent),
    id_ponto_embarque: primeiroEmbarque?.id_ponto_embarque ?? '',
    horario_embarque:
      normalizeShortTime(primeiroEmbarque?.horario_embarque) ||
      normalizeShortTime(exc.hora_saida) ||
      '06:00',
    equipe_motorista_responsavel: String(exc.equipe_motorista_responsavel || ''),
    observacoes_regras_especificas: String(
      exc.observacoes_regras_especificas || ''
    ),
    regime_hospedagem_padrao: String(
      exc.regime_hospedagem_padrao || 'NAO_APLICA'
    ),
    inclui_hospedagem_passageiros: Boolean(exc.inclui_hospedagem_passageiros),
    cidades_roteiro: normalizeCidadesRoteiro(exc.cidades_roteiro),
    status: (exc.status || 'PLANEJAMENTO') as StatusExcursao,
    motivo_edicao: '',
  };
}

function isValidIsoDate(val: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function validateExcursionForm(
  state: ExcursionFormState,
  options?: {
    vehicles?: VeiculoRegistro[];
    occupiedCount?: number;
    isEdit?: boolean;
  }
): ExcursionValidationResult {
  const errors: ExcursionFormErrors = {};

  if (!state.titulo.trim() || state.titulo.trim().length < 3) {
    errors.titulo = 'Informe o nome da excursão (mínimo 3 caracteres).';
  }
  if (!state.destino.trim() || state.destino.trim().length < 2) {
    errors.destino = 'Informe o destino da viagem.';
  }
  const uf = state.uf_destino.trim().toUpperCase();
  if (uf && !/^[A-Z]{2}$/.test(uf)) {
    errors.uf_destino = 'Informe a UF com 2 letras (ex.: SP, RJ, SC).';
  }

  if (!state.data_saida || !isValidIsoDate(state.data_saida)) {
    errors.data_saida = 'Informe uma data de saída válida.';
  }
  if (!state.data_retorno || !isValidIsoDate(state.data_retorno)) {
    errors.data_retorno = 'Informe uma data de retorno válida.';
  } else if (
    state.data_saida &&
    isValidIsoDate(state.data_saida) &&
    state.data_retorno < state.data_saida
  ) {
    errors.data_retorno =
      'A data de retorno deve ser igual ou posterior à data de saída.';
  }

  if (
    state.data_saida &&
    state.data_retorno &&
    state.data_saida === state.data_retorno &&
    state.hora_saida &&
    state.hora_retorno &&
    state.hora_retorno < state.hora_saida
  ) {
    errors.hora_retorno =
      'No bate e volta, o horário de retorno deve ser posterior à saída.';
  }

  if (state.data_limite_quitacao && !isValidIsoDate(state.data_limite_quitacao)) {
    errors.data_limite_quitacao = 'Informe uma data limite de quitação válida.';
  }

  if (!state.id_veiculo.trim()) {
    errors.id_veiculo = 'Selecione um veículo ativo para a excursão.';
  }

  const capStr = state.capacidade_legal_passageiros.trim();
  const capNum = Number(capStr);
  const selectedVehicle = options?.vehicles?.find(
    (v) => v.id === state.id_veiculo
  );
  if (
    !capStr ||
    !Number.isInteger(capNum) ||
    capNum < 1
  ) {
    errors.capacidade_legal_passageiros =
      'Informe uma capacidade total inteira maior que zero.';
  } else {
    if (
      selectedVehicle &&
      capNum > Number(selectedVehicle.capacidade_legal_passageiros || 0)
    ) {
      errors.capacidade_legal_passageiros = `Capacidade não pode exceder o limite legal do veículo (${selectedVehicle.capacidade_legal_passageiros} lugares).`;
    }
    if (
      options?.isEdit &&
      options.occupiedCount !== undefined &&
      capNum < options.occupiedCount
    ) {
      errors.capacidade_legal_passageiros = `Capacidade não pode ser menor que a ocupação atual (${options.occupiedCount} passageiros/tripulação).`;
    }
  }

  const qtdBaseStr = state.qtd_base_planejada.trim();
  const qtdBaseNum = Number(qtdBaseStr);
  if (!qtdBaseStr || !Number.isInteger(qtdBaseNum) || qtdBaseNum < 1) {
    errors.qtd_base_planejada =
      'Informe a meta mínima de passageiros (inteiro >= 1).';
  } else if (Number.isInteger(capNum) && capNum >= 1 && qtdBaseNum > capNum) {
    errors.qtd_base_planejada =
      'A meta planejada não pode superar a capacidade total.';
  }

  const precoRaw = state.preco_venda_padrao.trim();
  const hasDigits = /\d/.test(precoRaw);
  const precoNum = hasDigits ? parsePtBrNumber(precoRaw) : Number.NaN;
  if (!precoRaw || !hasDigits || !Number.isFinite(precoNum)) {
    errors.preco_venda_padrao = 'Informe um valor por passageiro válido.';
  } else if (precoNum < 0) {
    errors.preco_venda_padrao =
      'O valor por passageiro não pode ser negativo.';
  }

  const sinalRaw = state.sinal_minimo_percentual.trim();
  const sinalNum = sinalRaw === '' ? 30 : parsePtBrNumber(sinalRaw);
  if (!Number.isFinite(sinalNum) || sinalNum < 0 || sinalNum > 100) {
    errors.sinal_minimo_percentual =
      'O sinal mínimo deve estar entre 0% e 100%.';
  }

  const errorList = Object.values(errors).filter(Boolean) as string[];
  return {
    valid: errorList.length === 0,
    errors,
    firstError: errorList[0] ?? null,
    capacidadeNum: Number.isInteger(capNum) ? capNum : 0,
    qtdBaseNum: Number.isInteger(qtdBaseNum) ? qtdBaseNum : 1,
    precoNum: Number.isFinite(precoNum) ? precoNum : 0,
    sinalRatio: Number.isFinite(sinalNum) ? Number((sinalNum / 100).toFixed(4)) : 0.3,
  };
}

export function buildCriarExcursaoPayload(
  state: ExcursionFormState,
  validation: ExcursionValidationResult,
  chaveIdempotencia: string
): CriarExcursaoPayload {
  return {
    chave_idempotencia: chaveIdempotencia,
    titulo: state.titulo.trim(),
    destino: state.destino.trim(),
    uf_destino: state.uf_destino.trim().toUpperCase(),
    modalidade: state.modalidade || undefined,
    data_saida: state.data_saida,
    hora_saida: state.hora_saida || '06:00',
    data_retorno: state.data_retorno,
    hora_retorno: state.hora_retorno || '22:00',
    data_limite_quitacao: state.data_limite_quitacao || state.data_saida,
    id_veiculo: state.id_veiculo,
    capacidade_legal_passageiros: validation.capacidadeNum,
    qtd_base_planejada: validation.qtdBaseNum,
    preco_venda_padrao: validation.precoNum,
    sinal_minimo_percentual: validation.sinalRatio,
    equipe_motorista_responsavel: state.equipe_motorista_responsavel.trim(),
    observacoes_regras_especificas: state.observacoes_regras_especificas.trim(),
    inclui_hospedagem_passageiros: state.inclui_hospedagem_passageiros,
    regime_hospedagem_padrao: state.regime_hospedagem_padrao || 'NAO_APLICA',
    cidades_roteiro: normalizeCidadesRoteiro(state.cidades_roteiro),
    status: state.status === 'ABERTA' ? 'ABERTA' : 'PLANEJAMENTO',
    embarques: state.id_ponto_embarque
      ? [
          {
            id_ponto_embarque: state.id_ponto_embarque,
            ordem_parada: 1,
            horario_embarque:
              state.horario_embarque || state.hora_saida || '06:00',
          },
        ]
      : undefined,
  };
}

export function buildAtualizarExcursaoPayload(
  idExcursao: string,
  state: ExcursionFormState,
  validation: ExcursionValidationResult,
  existingDetail: ExcursaoDetalheResponse
): AtualizarExcursaoPayload {
  const existingEmbarque = existingDetail.embarques.find(
    (eb) => eb.status !== 'CANCELADO'
  );
  let embarquesPayload: AtualizarExcursaoPayload['embarques'];
  if (state.id_ponto_embarque) {
    if (
      existingEmbarque &&
      existingEmbarque.id_ponto_embarque === state.id_ponto_embarque
    ) {
      embarquesPayload = [
        {
          id: existingEmbarque.id,
          id_ponto_embarque: state.id_ponto_embarque,
          ordem_parada: existingEmbarque.ordem_parada || 1,
          horario_embarque:
            state.horario_embarque || state.hora_saida || '06:00',
        },
      ];
    } else {
      embarquesPayload = [];
      if (existingEmbarque) {
        embarquesPayload.push({
          id: existingEmbarque.id,
          excluir: true,
        });
      }
      embarquesPayload.push({
        id_ponto_embarque: state.id_ponto_embarque,
        ordem_parada: 1,
        horario_embarque:
          state.horario_embarque || state.hora_saida || '06:00',
      });
    }
  }

  return {
    id_excursao: idExcursao,
    titulo: state.titulo.trim(),
    destino: state.destino.trim(),
    uf_destino: state.uf_destino.trim().toUpperCase(),
    modalidade: state.modalidade || undefined,
    data_saida: state.data_saida,
    hora_saida: state.hora_saida || '06:00',
    data_retorno: state.data_retorno,
    hora_retorno: state.hora_retorno || '22:00',
    data_limite_quitacao: state.data_limite_quitacao || state.data_saida,
    id_veiculo: state.id_veiculo,
    capacidade_legal_passageiros: validation.capacidadeNum,
    qtd_base_planejada: validation.qtdBaseNum,
    preco_venda_padrao: validation.precoNum,
    sinal_minimo_percentual: validation.sinalRatio,
    equipe_motorista_responsavel: state.equipe_motorista_responsavel.trim(),
    observacoes_regras_especificas: state.observacoes_regras_especificas.trim(),
    inclui_hospedagem_passageiros: state.inclui_hospedagem_passageiros,
    regime_hospedagem_padrao: state.regime_hospedagem_padrao || 'NAO_APLICA',
    cidades_roteiro: normalizeCidadesRoteiro(state.cidades_roteiro),
    status: state.status,
    embarques: embarquesPayload,
    motivo:
      state.motivo_edicao.trim() ||
      'Atualização cadastral pelo módulo de Excursões.',
  };
}

export function generateExcursionIdempotencyKey(): string {
  if (
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return `exc_${globalThis.crypto.randomUUID()}`;
  }
  return `exc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function stableNumericId(str: string, fallback: number): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const positive = hash >>> 0;
  return positive > 0 ? positive : fallback + 1;
}

export function mapExcursaoRegistroToCalendarEvent(
  exc: ExcursaoRegistro,
  index = 0
): Excursion {
  const dataIso = normalizeIsoDate(exc.data_saida) || '2026-01-01';
  const hora = normalizeShortTime(exc.hora_saida) || '06:00';
  const mod = String(exc.modalidade || '').toUpperCase();
  const type: EventType =
    mod === 'BATE_VOLTA'
      ? 'Fim de semana'
      : mod === 'PERNOITE_CURTA'
        ? 'Feriado'
        : 'Excursão';

  return {
    id: stableNumericId(exc.id || exc.codigo_excursao || String(index), index),
    excursaoId: exc.id,
    name: exc.titulo || 'Excursão sem título',
    destination: exc.uf_destino
      ? `${exc.destino} - ${exc.uf_destino}`
      : exc.destino || 'Destino não informado',
    date: dataIso,
    time: hora,
    status: getExcursionVisualStatus(exc),
    type,
    passengers: Number(exc.qtd_passageiros_totais_ativos ?? 0),
    capacity: Number(exc.capacidade_legal_passageiros ?? 0),
    price: Number(exc.preco_venda_padrao ?? 0),
    boarding: exc.local_embarque_resumo || 'Embarque a definir',
  };
}
