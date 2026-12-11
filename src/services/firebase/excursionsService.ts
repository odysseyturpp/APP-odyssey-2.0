import {
  calcPercentCentavos,
  fromCentavos,
  roundPercent,
  toCentavos,
} from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  calcularDiasNoites,
  cleanText,
  datasSeSobrepoem,
  generateId,
  nextSequentialCode,
  sha256Hex,
} from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';
import type {
  AssentoExcursaoRegistro,
  AtualizarExcursaoPayload,
  AtualizarStatusExcursaoPayload,
  BloquearAssentoPayload,
  CancelarExcursaoPayload,
  CriarExcursaoPayload,
  CriarSimulacaoOcupacaoPayload,
  EmbarqueExcursaoRegistro,
  ExcursaoCancelamentoResponse,
  ExcursaoCidadeRoteiro,
  ExcursaoDetalheResponse,
  ExcursaoRegistro,
  ListarExcursoesPayload,
  OcupacaoLiveExcursao,
  PainelFinanceiroExcursaoResponse,
  PassageiroVinculadoExcursao,
  PontoEmbarqueRegistro,
  ReservaResumoExcursao,
  RoteiroItemExcursaoRegistro,
  SalvarCustoExcursaoPayload,
  SalvarItensExcursaoPayload,
  ServicoExcursaoRegistro,
  StatusExcursao,
  VeiculoRegistro,
} from '../../types/odyssey';

export interface ExcursaoDoc {
  id: string;
  codigo_excursao: string;
  titulo: string;
  destino: string;
  uf_destino?: string;
  categoria?: string;
  tipo_excursao?: string;
  modalidade?: string;
  data_saida: string;
  hora_saida?: string;
  data_retorno?: string;
  hora_retorno?: string;
  qtd_dias?: number;
  qtd_noites?: number;
  inclui_hospedagem_passageiros?: boolean;
  regime_hospedagem_padrao?: string;
  id_veiculo?: string;
  tipo_transporte?: string;
  equipe_motorista_responsavel?: string;
  equipe_demais_integrantes?: string;
  observacoes_regras_especificas?: string;
  capacidade_legal_passageiros: number;
  qtd_assentos_fisicos_passageiros?: number;
  qtd_assentos_bloqueados?: number;
  assentos_reservados_count?: number;
  qtd_minima_viabilidade?: number;
  qtd_base_planejada?: number;
  cidades_roteiro?: ExcursaoCidadeRoteiro[];
  preco_venda_padrao_centavos: number;
  sinal_minimo_percentual?: number;
  data_limite_quitacao?: string;
  local_embarque_principal?: string;
  descricao_comercial?: string;
  regras_cancelamento?: string;
  chave_idempotencia?: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

function sanitizeCidadesRoteiro(
  cidades?: ExcursaoCidadeRoteiro[]
): ExcursaoCidadeRoteiro[] {
  if (!Array.isArray(cidades)) return [];
  const result: ExcursaoCidadeRoteiro[] = [];
  for (const item of cidades.slice(0, 25)) {
    const cidade = cleanText(item?.cidade, 140);
    if (!cidade) continue;
    const entry: ExcursaoCidadeRoteiro = {
      cidade,
      uf: cleanText(item?.uf, 2).toUpperCase(),
      ordem: result.length + 1,
      qtd_noites:
        item?.qtd_noites !== undefined &&
        item?.qtd_noites !== null &&
        Number.isFinite(Number(item.qtd_noites))
          ? Math.max(0, Math.trunc(Number(item.qtd_noites)))
          : 0,
      observacoes: cleanText(item?.observacoes, 300),
    };
    result.push(entry);
  }
  return result;
}

export interface AssentoDoc {
  id: string;
  id_excursao: string;
  numero_assento: number;
  andar?: number;
  fileira?: number;
  posicao_layout?: string;
  tipo_assento?: string;
  status_assento: 'LIVRE' | 'PRE_RESERVADO' | 'CONFIRMADO' | 'BLOQUEADO';
  tipo_bloqueio?: string;
  id_reserva_atual?: string;
  id_passageiro_atual?: string;
  motivo_bloqueio?: string;
  updatedAt?: string;
}

interface ReservaDoc {
  id: string;
  codigo_reserva: string;
  id_excursao: string;
  id_cliente_titular: string;
  quantidade_assentos: number;
  valor_total_centavos?: number;
  desconto_centavos?: number;
  valor_liquido_centavos: number;
  valor_pago_centavos?: number;
  saldo_pendente_centavos?: number;
  valor_multa_retida_centavos?: number;
  canal_venda?: string;
  status_reserva: string;
  status_financeiro: string;
  data_reserva?: string;
  createdAt?: string;
}

interface ReservaPassageiroDoc {
  id: string;
  id_reserva: string;
  id_excursao: string;
  id_passageiro: string;
  id_assento?: string;
  numero_assento?: number;
  id_ponto_embarque?: string;
  categoria_tarifa?: string;
  ocupa_assento?: boolean;
  crianca_colo?: boolean;
  valor_individual_centavos?: number;
  embarcou_ida?: boolean;
  status_checkin?: string;
  status: string;
}

interface CustoDoc {
  id: string;
  id_excursao: string;
  id_fornecedor?: string;
  grupo_categoria?: string;
  combustivel_incluso?: boolean;
  qtd_pessoas?: number;
  qtd_noites?: number;
  categoria: string;
  subtipo_aplicacao?: string;
  tipo_custo: 'FIXO' | 'VARIAVEL' | 'VARIAVEL_PASSAGEIRO';
  unidade_medida?: string;
  descricao?: string;
  valor_centavos: number;
  valor_unitario_previsto_centavos?: number;
  fator_quantidade?: number;
  valor_realizado_centavos?: number;
  data_contratacao_prevista?: string;
  data_vencimento_prevista?: string;
  observacoes?: string;
  status?: string;
  updatedAt?: string;
}

interface DespesaDoc {
  id: string;
  id_excursao?: string;
  id_fornecedor?: string;
  categoria: string;
  descricao: string;
  valor_real_centavos: number;
  valor_pago_centavos?: number;
  status_pagamento: string;
  id_custo_planejado?: string;
  data_vencimento?: string;
}

interface PagamentoDoc {
  id: string;
  id_origem: string;
  tipo_origem: string;
  id_excursao?: string;
  valor_centavos: number;
  taxa_operadora_centavos?: number;
  valor_liquido_centavos?: number;
  situacao_liquidacao?: string;
  status_pagamento: string;
}

interface EstornoDoc {
  id: string;
  id_pagamento: string;
  valor_estornado_centavos: number;
}

export function mapAssentoDocToDto(a: AssentoDoc): AssentoExcursaoRegistro {
  return {
    id: a.id,
    id_excursao: a.id_excursao,
    numero_assento: String(a.numero_assento),
    andar: a.andar ?? 1,
    fileira: a.fileira ?? Math.ceil(a.numero_assento / 4),
    posicao: a.posicao_layout || '',
    tipo_assento: a.tipo_assento || 'PADRAO',
    status_configuracao:
      a.status_assento === 'BLOQUEADO' ? 'BLOQUEADO' : 'LIBERADO',
    status_ocupacao: a.status_assento,
    id_reserva_atual: a.id_reserva_atual || '',
    id_passageiro_atual: a.id_passageiro_atual || '',
    tipo_bloqueio: a.tipo_bloqueio || '',
    motivo_bloqueio: a.motivo_bloqueio || '',
  };
}

export function computeOcupacaoLive(
  exc: ExcursaoDoc,
  assentos: AssentoDoc[],
  reservas: ReservaDoc[],
  resPax: ReservaPassageiroDoc[]
): OcupacaoLiveExcursao {
  const activeResIds = new Set(
    reservas
      .filter((r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva))
      .map((r) => r.id)
  );
  const confirmedResIds = new Set(
    reservas
      .filter((r) => ['CONFIRMADA', 'CONCLUIDA'].includes(r.status_reserva))
      .map((r) => r.id)
  );

  const activePax = resPax.filter(
    (rp) => rp.status === 'ATIVO' && activeResIds.has(rp.id_reserva)
  );
  const noShowPax = resPax.filter((rp) => rp.status === 'NO_SHOW').length;
  const assentosOcupados = assentos.filter(
    (a) => a.status_assento === 'PRE_RESERVADO' || a.status_assento === 'CONFIRMADO'
  ).length;
  const assentosBloqueados = assentos.filter(
    (a) => a.status_assento === 'BLOQUEADO'
  ).length;
  const tripulacaoSalao = assentos.filter(
    (a) => a.status_assento === 'BLOQUEADO' && a.tipo_bloqueio === 'TRIPULACAO'
  ).length;

  const passageirosSemAssento = activePax.filter(
    (rp) => rp.ocupa_assento === false || rp.crianca_colo === true
  ).length;
  const passageirosTotaisAtivos = activePax.length;
  const passageirosConfirmados = activePax.filter((rp) =>
    confirmedResIds.has(rp.id_reserva)
  ).length;

  const totalFisicos = Math.max(
    assentos.length,
    Number(exc.qtd_assentos_fisicos_passageiros || exc.capacidade_legal_passageiros || 0)
  );
  const vagasAssentoDisponiveis = Math.max(
    0,
    totalFisicos - assentosOcupados - assentosBloqueados
  );
  const vagasLegaisDisponiveis = Math.max(
    0,
    Number(exc.capacidade_legal_passageiros || totalFisicos) -
      passageirosTotaisAtivos
  );
  const vagasDisponiveis = Math.min(
    vagasAssentoDisponiveis,
    vagasLegaisDisponiveis
  );
  const baseCapacidade = Math.max(1, Number(exc.capacidade_legal_passageiros || totalFisicos || 1));
  const taxaOcupacao = roundPercent(
    (passageirosTotaisAtivos / baseCapacidade) * 100,
    1
  );

  return {
    assentos_ocupados: assentosOcupados,
    passageiros_sem_assento: passageirosSemAssento,
    passageiros_no_show: noShowPax,
    passageiros_totais_ativos: passageirosTotaisAtivos,
    passageiros_confirmados: passageirosConfirmados,
    assentos_bloqueados: assentosBloqueados,
    tripulacao_salao: tripulacaoSalao,
    vagas_assento_disponiveis: vagasAssentoDisponiveis,
    vagas_legais_disponiveis: vagasLegaisDisponiveis,
    vagas_disponiveis: vagasDisponiveis,
    taxa_ocupacao: taxaOcupacao,
  };
}

export function mapExcursaoDocToDto(
  exc: ExcursaoDoc,
  veiculo?: VeiculoRegistro | null,
  ocupacao?: OcupacaoLiveExcursao,
  embarquesCount = 0,
  localResumo = '',
  totalReservasAtivas = 0
): ExcursaoRegistro {
  const { dias, noites } = calcularDiasNoites(exc.data_saida, exc.data_retorno);
  return {
    id: exc.id,
    codigo_excursao: exc.codigo_excursao,
    titulo: exc.titulo,
    destino: exc.destino,
    uf_destino: exc.uf_destino || '',
    modalidade: exc.modalidade || exc.tipo_excursao || 'BATE_VOLTA',
    data_saida: exc.data_saida,
    hora_saida: exc.hora_saida || '',
    data_retorno: exc.data_retorno || exc.data_saida,
    hora_retorno: exc.hora_retorno || '',
    qtd_dias: exc.qtd_dias ?? dias,
    qtd_noites: exc.qtd_noites ?? noites,
    inclui_hospedagem_passageiros: Boolean(exc.inclui_hospedagem_passageiros),
    regime_hospedagem_padrao: exc.regime_hospedagem_padrao || 'NAO_APLICA',
    id_veiculo: exc.id_veiculo || '',
    tipo_transporte_snapshot: exc.tipo_transporte || veiculo?.tipo_transporte || '',
    equipe_motorista_responsavel: exc.equipe_motorista_responsavel || '',
    equipe_demais_integrantes: exc.equipe_demais_integrantes || '',
    observacoes_regras_especificas: exc.observacoes_regras_especificas || '',
    capacidade_legal_passageiros: exc.capacidade_legal_passageiros,
    qtd_assentos_veiculo:
      exc.qtd_assentos_fisicos_passageiros ?? veiculo?.qtd_assentos_fisicos_passageiros ?? exc.capacidade_legal_passageiros,
    qtd_base_planejada: exc.qtd_base_planejada ?? exc.qtd_minima_viabilidade ?? exc.capacidade_legal_passageiros,
    qtd_minima_viabilidade: exc.qtd_minima_viabilidade ?? exc.qtd_base_planejada ?? exc.capacidade_legal_passageiros,
    cidades_roteiro: Array.isArray(exc.cidades_roteiro) ? exc.cidades_roteiro : [],
    preco_venda_padrao: fromCentavos(exc.preco_venda_padrao_centavos),
    sinal_minimo_percentual: exc.sinal_minimo_percentual ?? 30,
    data_limite_quitacao: exc.data_limite_quitacao || '',
    status: exc.status,
    qtd_assentos_ocupados: ocupacao?.assentos_ocupados ?? exc.assentos_reservados_count ?? 0,
    qtd_passageiros_sem_assento: ocupacao?.passageiros_sem_assento ?? 0,
    qtd_passageiros_totais_ativos: ocupacao?.passageiros_totais_ativos ?? exc.assentos_reservados_count ?? 0,
    qtd_passageiros_confirmados: ocupacao?.passageiros_confirmados ?? 0,
    qtd_assentos_bloqueados: ocupacao?.assentos_bloqueados ?? exc.qtd_assentos_bloqueados ?? 0,
    qtd_pessoas_tripulacao_salao: ocupacao?.tripulacao_salao ?? 0,
    vagas_assento_disponiveis: ocupacao?.vagas_assento_disponiveis ?? exc.capacidade_legal_passageiros,
    vagas_legais_disponiveis: ocupacao?.vagas_legais_disponiveis ?? exc.capacidade_legal_passageiros,
    vagas_disponiveis: ocupacao?.vagas_disponiveis ?? exc.capacidade_legal_passageiros,
    taxa_ocupacao: ocupacao?.taxa_ocupacao ?? 0,
    total_reservas_ativas: totalReservasAtivas,
    veiculo_nome: veiculo?.nome_identificacao || '',
    fornecedor_nome: veiculo?.fornecedor_nome || '',
    local_embarque_resumo: localResumo || exc.local_embarque_principal || '',
    qtd_pontos_embarque: embarquesCount,
    criado_em: exc.createdAt || '',
    atualizado_em: exc.updatedAt || '',
  };
}

export async function buildPainelFinanceiroExcursaoData(
  store: OdysseyStore,
  exc: ExcursaoDoc,
  ocupacao: OcupacaoLiveExcursao,
  custos: CustoDoc[],
  despesas: DespesaDoc[],
  reservas: ReservaDoc[]
): Promise<PainelFinanceiroExcursaoResponse> {
  const activeCustos = custos.filter((c) => c.status !== 'CANCELADO' && c.status !== 'INATIVO');
  let custoFixoPrevCent = 0;
  let custoVarUnitCent = 0;
  for (const c of activeCustos) {
    if (c.tipo_custo === 'FIXO') {
      custoFixoPrevCent += Number(c.valor_centavos || 0);
    } else {
      custoVarUnitCent += Number(
        c.valor_unitario_previsto_centavos ?? c.valor_centavos ?? 0
      );
    }
  }

  const basePlanejada = Math.max(1, Number(exc.qtd_base_planejada ?? exc.capacidade_legal_passageiros ?? 1));
  const paxOcup = ocupacao.passageiros_totais_ativos;
  const orcMetaCent = custoFixoPrevCent + custoVarUnitCent * basePlanejada;
  const orcOcupCent = custoFixoPrevCent + custoVarUnitCent * paxOcup;

  const activeDespesas = despesas.filter((d) => d.status_pagamento !== 'CANCELADA');
  const despIncorridasCent = activeDespesas.reduce(
    (sum, d) => sum + Number(d.valor_real_centavos || 0),
    0
  );
  // Uma despesa vinculada substitui o realizado manual do custo planejado.
  // Custos sem despesa vinculada usam valor_realizado_centavos como fonte do realizado.
  const custosComDespesaVinculada = new Set(
    activeDespesas
      .map((d) => String(d.id_custo_planejado || ''))
      .filter(Boolean)
  );
  const custosRealizadosSemDespesaCent = activeCustos.reduce(
    (sum, c) =>
      sum +
      (custosComDespesaVinculada.has(c.id)
        ? 0
        : Number(c.valor_realizado_centavos || 0)),
    0
  );
  const custosRealizadosCent = despIncorridasCent + custosRealizadosSemDespesaCent;
  const despPagasCent = activeDespesas.reduce(
    (sum, d) => sum + Number(d.valor_pago_centavos || 0),
    0
  );
  const despPendCent = Math.max(0, despIncorridasCent - despPagasCent);

  const custoFinalProjCent = Math.max(orcOcupCent, custosRealizadosCent);
  const custoPorPaxCent =
    paxOcup > 0 ? Math.round(custoFinalProjCent / paxOcup) : 0;

  const margemContribUnitCent =
    Number(exc.preco_venda_padrao_centavos || 0) - custoVarUnitCent;
  const pontoEquilibrioQtd: number | 'INVIAVEL' =
    margemContribUnitCent > 0
      ? Math.ceil(custoFixoPrevCent / margemContribUnitCent)
      : 'INVIAVEL';

  const resConfirmadas = reservas.filter((r) =>
    ['CONFIRMADA', 'CONCLUIDA'].includes(r.status_reserva)
  );
  const resPre = reservas.filter((r) =>
    ['PRE_RESERVADA', 'PRE_RESERVA', 'AGUARDANDO_SINAL'].includes(r.status_reserva)
  );
  const resCanceladas = reservas.filter((r) =>
    ['CANCELADA', 'NO_SHOW'].includes(r.status_reserva)
  );

  const recContratadaCent = resConfirmadas.reduce(
    (s, r) => s + Number(r.valor_liquido_centavos || 0),
    0
  );
  const recPreCent = resPre.reduce(
    (s, r) => s + Number(r.valor_liquido_centavos || 0),
    0
  );
  const recMultasCent = resCanceladas.reduce(
    (s, r) => s + Number(r.valor_multa_retida_centavos || 0),
    0
  );
  const valorBrutoCanceladasCent = resCanceladas.reduce(
    (s, r) => s + Number(r.valor_liquido_centavos || 0),
    0
  );

  const resIds = new Set(reservas.map((r) => r.id));
  const allPags =
    resIds.size > 0
      ? (
          await store.listDocs<PagamentoDoc>('pagamentos', { limitCount: 1000 })
        ).filter((p) => p.tipo_origem === 'RESERVA' && resIds.has(p.id_origem))
      : [];

  const validPags = allPags.filter(
    (p) => p.status_pagamento === 'CONFIRMADO' || p.status_pagamento === 'ESTORNADO'
  );
  const allEstornos =
    validPags.length > 0
      ? await store.listDocs<EstornoDoc>('estornos_pagamentos', {
          limitCount: 500,
        })
      : [];
  const pagIdSet = new Set(validPags.map((p) => p.id));
  const estornosRel = allEstornos.filter((e) => pagIdSet.has(e.id_pagamento));

  const recBrutaPagaCent = validPags.reduce(
    (s, p) => s + Number(p.valor_centavos || 0),
    0
  );
  const totalEstornadoCent = estornosRel.reduce(
    (s, e) => s + Number(e.valor_estornado_centavos || 0),
    0
  );
  const recLiqEstornosCent = Math.max(0, recBrutaPagaCent - totalEstornadoCent);
  const totalTaxasCent = validPags.reduce(
    (s, p) => s + Number(p.taxa_operadora_centavos || 0),
    0
  );
  const valorLiqCaixaCent = validPags
    .filter((p) => p.situacao_liquidacao !== 'A_LIQUIDAR')
    .reduce(
      (s, p) =>
        s +
        Number(
          p.valor_liquido_centavos ??
            Math.max(0, p.valor_centavos - (p.taxa_operadora_centavos || 0))
        ),
      0
    ) - totalEstornadoCent;

  const valorALiquidarCent = validPags
    .filter((p) => p.situacao_liquidacao === 'A_LIQUIDAR')
    .reduce(
      (s, p) =>
        s +
        Number(
          p.valor_liquido_centavos ??
            Math.max(0, p.valor_centavos - (p.taxa_operadora_centavos || 0))
        ),
      0
    );

  const aReceberClientesCent = [...resConfirmadas, ...resPre].reduce(
    (s, r) => s + Number(r.saldo_pendente_centavos || 0),
    0
  );

  const resultadoProjetadoCent =
    recContratadaCent + recPreCent + recMultasCent - custoFinalProjCent;
  const resultadoEconContratadoCent =
    recContratadaCent + recMultasCent - custosRealizadosCent;
  const resultadoOpRealizadoCent =
    recLiqEstornosCent - totalTaxasCent - despPagasCent;
  const fluxoCaixaEfetivoCent = valorLiqCaixaCent - despPagasCent;
  const fluxoCaixaProjCent =
    valorLiqCaixaCent + valorALiquidarCent - despPagasCent - despPendCent;

  return {
    custo_fixo_previsto: fromCentavos(custoFixoPrevCent),
    custo_variavel_unitario: fromCentavos(custoVarUnitCent),
    orcamento_atualizado_meta: fromCentavos(orcMetaCent),
    orcamento_atualizado_ocupacao: fromCentavos(orcOcupCent),
    orcamento_nao_incorrido: fromCentavos(Math.max(0, orcOcupCent - custosRealizadosCent)),
    despesas_incorridas: fromCentavos(despIncorridasCent),
    custos_realizados: fromCentavos(custosRealizadosCent),
    despesas_pagas: fromCentavos(despPagasCent),
    despesas_pendentes: fromCentavos(despPendCent),
    custo_final_projetado: fromCentavos(custoFinalProjCent),
    custo_por_passageiro_efetivo: fromCentavos(custoPorPaxCent),
    margem_contribuicao_unitaria: fromCentavos(margemContribUnitCent),
    ponto_equilibrio_qtd: pontoEquilibrioQtd,
    receita_contratada_confirmada: fromCentavos(recContratadaCent),
    receita_multas_cancelamento: fromCentavos(recMultasCent),
    receita_em_pre_reserva: fromCentavos(recPreCent),
    valor_bruto_reservas_canceladas: fromCentavos(valorBrutoCanceladasCent),
    receita_bruta_paga_clientes: fromCentavos(recBrutaPagaCent),
    total_estornado: fromCentavos(totalEstornadoCent),
    receita_liquida_estornos: fromCentavos(recLiqEstornosCent),
    total_taxas_operadora: fromCentavos(totalTaxasCent),
    valor_efetivamente_liquidado_caixa: fromCentavos(valorLiqCaixaCent),
    valor_a_liquidar_operadora: fromCentavos(valorALiquidarCent),
    total_a_receber_clientes: fromCentavos(aReceberClientesCent),
    resultado_projetado: fromCentavos(resultadoProjetadoCent),
    resultado_economico_contratado: fromCentavos(resultadoEconContratadoCent),
    resultado_operacional_realizado: fromCentavos(resultadoOpRealizadoCent),
    fluxo_caixa_efetivo: fromCentavos(fluxoCaixaEfetivoCent),
    fluxo_caixa_projetado_com_aliquidar: fromCentavos(fluxoCaixaProjCent),
  };
}

export async function listarExcursoes(
  store: OdysseyStore,
  payload?: ListarExcursoesPayload
): Promise<ExcursaoRegistro[]> {
  await requireAuthenticatedActor(store, 'excursoes:ler');
  const [excursoes, veiculos, assentos, reservas, resPax, embarques, pontos] =
    await Promise.all([
      store.listDocs<ExcursaoDoc>('excursoes', { limitCount: 400 }),
      store.listDocs<VeiculoRegistro>('veiculos', { limitCount: 300 }),
      store.listDocs<AssentoDoc>('assentos', { limitCount: 3000 }),
      store.listDocs<ReservaDoc>('reservas', { limitCount: 1500 }),
      store.listDocs<ReservaPassageiroDoc>('reserva_passageiros', { limitCount: 2500 }),
      store.listDocs<Record<string, unknown>>('embarques', { limitCount: 1000 }),
      store.listDocs<PontoEmbarqueRegistro>('pontos_embarque', { limitCount: 300 }),
    ]);

  const veiculoMap = new Map(veiculos.map((v) => [v.id, v]));
  const pontoMap = new Map(pontos.map((p) => [p.id, p]));

  const filtered = excursoes.filter((e) => {
    if (payload?.status === 'ATIVAS') {
      if (['CANCELADA', 'CONCLUIDA'].includes(e.status)) return false;
    } else if (payload?.status && e.status !== payload.status) {
      return false;
    }
    if (payload?.modalidade && (e.modalidade || e.tipo_excursao) !== payload.modalidade) {
      return false;
    }
    if (
      payload?.destino &&
      !e.destino.toLowerCase().includes(payload.destino.toLowerCase())
    ) {
      return false;
    }
    if (payload?.data_inicio && e.data_saida < payload.data_inicio) {
      return false;
    }
    if (payload?.data_fim && e.data_saida > payload.data_fim) {
      return false;
    }
    if (payload?.busca) {
      const q = payload.busca.toLowerCase();
      if (
        !e.titulo.toLowerCase().includes(q) &&
        !e.destino.toLowerCase().includes(q) &&
        !e.codigo_excursao.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  });

  return filtered
    .map((exc) => {
      const excAssentos = assentos.filter((a) => a.id_excursao === exc.id);
      const excReservas = reservas.filter((r) => r.id_excursao === exc.id);
      const excResPax = resPax.filter((rp) => rp.id_excursao === exc.id);
      const excEmb = embarques.filter((em) => em.id_excursao === exc.id);
      const ocupacao = computeOcupacaoLive(exc, excAssentos, excReservas, excResPax);
      const firstEmb = excEmb.sort(
        (a, b) => Number(a.ordem || 0) - Number(b.ordem || 0)
      )[0];
      const pontoNome = firstEmb
        ? pontoMap.get(String(firstEmb.id_ponto_embarque))?.nome_ponto || ''
        : '';
      const activeResCount = excReservas.filter(
        (r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva)
      ).length;
      return mapExcursaoDocToDto(
        exc,
        exc.id_veiculo ? veiculoMap.get(exc.id_veiculo) ?? null : null,
        ocupacao,
        excEmb.length,
        pontoNome,
        activeResCount
      );
    })
    .sort((a, b) => a.data_saida.localeCompare(b.data_saida));
}

export async function detalharExcursao(
  store: OdysseyStore,
  id_excursao: string
): Promise<ExcursaoDetalheResponse> {
  const { user } = await requireAuthenticatedActor(store, 'excursoes:ler');
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }

  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  const canSim = checkPermissionOnUser(user, 'simulacoes:ler');

  const [
    veiculo,
    assentos,
    roteiroRaw,
    servicosRaw,
    embarquesRaw,
    pontos,
    reservasRaw,
    resPaxRaw,
    clientes,
    passageiros,
    custosRaw,
    despesasRaw,
    simulacoesRaw,
  ] = await Promise.all([
    exc.id_veiculo
      ? store.getDoc<VeiculoRegistro>('veiculos', exc.id_veiculo)
      : Promise.resolve(null),
    store.listDocs<AssentoDoc>('assentos', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 300,
    }),
    store.listDocs<Record<string, unknown>>('excursao_roteiro', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 200,
    }),
    store.listDocs<Record<string, unknown>>('excursao_servicos', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 200,
    }),
    store.listDocs<Record<string, unknown>>('embarques', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 100,
    }),
    store.listDocs<PontoEmbarqueRegistro>('pontos_embarque', { limitCount: 300 }),
    store.listDocs<ReservaDoc>('reservas', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 500,
    }),
    store.listDocs<ReservaPassageiroDoc>('reserva_passageiros', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 1000,
    }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('passageiros', { limitCount: 500 }),
    canFinance || canSim
      ? store.listDocs<CustoDoc>('custos', {
          filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
          limitCount: 200,
        })
      : Promise.resolve([] as CustoDoc[]),
    canFinance
      ? store.listDocs<DespesaDoc>('despesas', {
          filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
          limitCount: 300,
        })
      : Promise.resolve([] as DespesaDoc[]),
    canSim
      ? store.listDocs<Record<string, unknown>>('simulacoes_ocupacao', {
          filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
          limitCount: 100,
        })
      : Promise.resolve([] as Array<Record<string, unknown>>),
  ]);

  const ocupacao = computeOcupacaoLive(exc, assentos, reservasRaw, resPaxRaw);
  const pontoMap = new Map(pontos.map((p) => [p.id, p]));
  const clienteMap = new Map(clientes.map((c) => [String(c.id), c]));
  const paxMap = new Map(passageiros.map((p) => [String(p.id), p]));
  const resMap = new Map(reservasRaw.map((r) => [r.id, r]));

  const embarques: EmbarqueExcursaoRegistro[] = embarquesRaw
    .map((em) => {
      const p = pontoMap.get(String(em.id_ponto_embarque || ''));
      return {
        id: String(em.id),
        id_excursao,
        id_ponto_embarque: String(em.id_ponto_embarque || ''),
        ordem_parada: Number(em.ordem || 1),
        horario_embarque: String(em.horario_previsto || ''),
        tolerancia_minutos: Number(em.tolerancia_minutos ?? 10),
        orientacao_local: String(em.observacoes || ''),
        status: String(em.status || 'ATIVO'),
        nome_ponto: p?.nome_ponto || '',
        cidade: p?.cidade || '',
        uf: p?.uf || '',
        endereco_completo: p?.endereco_completo || '',
        ponto_referencia: p?.ponto_referencia || '',
      };
    })
    .sort((a, b) => a.ordem_parada - b.ordem_parada);

  const roteiro: RoteiroItemExcursaoRegistro[] = roteiroRaw
    .map((r) => ({
      id: String(r.id),
      id_excursao,
      dia_numero: Number(r.dia_numero || 1),
      data_atividade: String(r.data_atividade || ''),
      hora_inicio: String(r.hora_inicio || r.horario_referencia || ''),
      hora_fim: String(r.hora_fim || ''),
      ordem_no_dia: Number(r.ordem_no_dia || 1),
      tipo_bloco: String(r.tipo_bloco || 'PASSEIO'),
      titulo_atividade: String(r.titulo_dia || ''),
      local_ou_estabelecimento: String(r.local_ou_estabelecimento || ''),
      descricao_detalhada: String(r.descricao_atividades || ''),
      orientacoes_passageiros: String(r.orientacoes_passageiros || ''),
      status: String(r.status || 'ATIVO'),
    }))
    .sort((a, b) => a.dia_numero - b.dia_numero || (a.ordem_no_dia || 0) - (b.ordem_no_dia || 0));

  const servicos: ServicoExcursaoRegistro[] = servicosRaw
    .map((s) => ({
      id: String(s.id),
      id_excursao,
      ...(s.id_servico_catalogo
        ? { id_servico_catalogo: String(s.id_servico_catalogo) }
        : {}),
      categoria_servico: String(s.categoria_servico || 'GERAL'),
      nome_item: String(s.nome_servico || ''),
      esta_incluido: Boolean(s.incluso),
      valor_opcional_referencia: fromCentavos(s.valor_adicional_centavos),
      ordem_exibicao: Number(s.ordem_exibicao || 1),
      observacoes: String(s.observacoes || ''),
      status: String(s.status || 'ATIVO'),
    }))
    .sort((a, b) => (a.ordem_exibicao || 0) - (b.ordem_exibicao || 0));

  const reservasResumo: ReservaResumoExcursao[] = reservasRaw.map((r) => {
    const cli = clienteMap.get(r.id_cliente_titular);
    return {
      id: r.id,
      codigo_reserva: r.codigo_reserva,
      id_cliente: r.id_cliente_titular,
      cliente_nome: String(cli?.nome_completo || 'Cliente'),
      status: r.status_reserva,
      canal_venda: r.canal_venda || '',
      qtd_passageiros: r.quantidade_assentos,
      valor_total_liquido: canFinance ? fromCentavos(r.valor_liquido_centavos) : 0,
      valor_liquido_recebido: canFinance ? fromCentavos(r.valor_pago_centavos ?? 0) : 0,
      saldo_devedor: canFinance ? fromCentavos(r.saldo_pendente_centavos ?? 0) : 0,
      data_reserva: r.data_reserva || r.createdAt || '',
    };
  });

  const embMap = new Map(embarques.map((e) => [e.id, e]));
  const passageirosVinculados: PassageiroVinculadoExcursao[] = resPaxRaw.map((rp) => {
    const pax = paxMap.get(rp.id_passageiro);
    const res = resMap.get(rp.id_reserva);
    const emb = rp.id_ponto_embarque ? embMap.get(rp.id_ponto_embarque) : undefined;
    return {
      id_reserva_passageiro: rp.id,
      id_passageiro: rp.id_passageiro,
      id_reserva: rp.id_reserva,
      codigo_reserva: res?.codigo_reserva || '',
      status_reserva: res?.status_reserva || '',
      nome_completo: String(pax?.nome_completo || 'Passageiro'),
      documento_tipo: String(pax?.documento_tipo || ''),
      documento_mascarado: String(pax?.documento_mascarado || ''),
      categoria_tarifa: rp.categoria_tarifa || 'ADULTO',
      ocupa_assento: rp.ocupa_assento !== false,
      numero_assento: rp.numero_assento ? String(rp.numero_assento) : 'SEM_ASSENTO',
      ponto_embarque_nome: emb?.nome_ponto || '',
      checkin_realizado: Boolean(rp.embarcou_ida),
      status: rp.status,
    };
  });

  const painelFinanceiro = canFinance
    ? await buildPainelFinanceiroExcursaoData(
        store,
        exc,
        ocupacao,
        custosRaw,
        despesasRaw,
        reservasRaw
      )
    : undefined;

  const custosDto = canFinance
    ? custosRaw.map((c) => ({
        ...c,
        valor_unitario_previsto: fromCentavos(
          c.valor_unitario_previsto_centavos ?? c.valor_centavos
        ),
        valor_total_previsto: fromCentavos(c.valor_centavos),
        valor_realizado: fromCentavos(c.valor_realizado_centavos ?? 0),
      }))
    : undefined;

  const despesasDto = canFinance
    ? despesasRaw.map((d) => ({
        ...d,
        valor_obrigacao: fromCentavos(d.valor_real_centavos),
        valor_pago_acumulado: fromCentavos(d.valor_pago_centavos ?? 0),
        saldo_a_pagar: fromCentavos(
          Math.max(0, (d.valor_real_centavos || 0) - (d.valor_pago_centavos || 0))
        ),
      }))
    : undefined;

  const simulacoesDto = canSim
    ? simulacoesRaw.map((s) => ({
        ...s,
        nome_cenario: s.nome_simulacao,
        ocupacao_simulada_qtd: s.passageiros_pagantes,
        preco_simulado_passageiro: fromCentavos(s.preco_medio_centavos),
        receita_estimada: fromCentavos(s.receita_estimada_centavos),
        custo_estimado: fromCentavos(s.custo_estimado_centavos),
        lucro_estimado: fromCentavos(s.lucro_estimado_centavos),
      }))
    : undefined;

  const activeResCount = reservasRaw.filter(
    (r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva)
  ).length;

  return {
    excursao: mapExcursaoDocToDto(
      exc,
      veiculo,
      ocupacao,
      embarques.length,
      embarques[0]?.nome_ponto || '',
      activeResCount
    ),
    veiculo,
    ocupacao_live: ocupacao,
    roteiro,
    servicos,
    embarques,
    assentos: assentos
      .sort((a, b) => a.numero_assento - b.numero_assento)
      .map(mapAssentoDocToDto),
    reservas: reservasResumo,
    passageiros: passageirosVinculados,
    ...(painelFinanceiro ? { painel_financeiro: painelFinanceiro } : {}),
    ...(custosDto ? { custos: custosDto } : {}),
    ...(despesasDto ? { despesas: despesasDto } : {}),
    ...(simulacoesDto ? { simulacoes: simulacoesDto } : {}),
  };
}

export async function criarExcursao(
  store: OdysseyStore,
  payload: CriarExcursaoPayload
): Promise<ExcursaoDetalheResponse> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');

  const titulo = cleanText(payload.titulo, 200);
  const destino = cleanText(payload.destino, 160);
  const dataSaida = cleanText(payload.data_saida, 24);
  const dataRetorno = cleanText(payload.data_retorno || dataSaida, 24);
  const isIsoDate = (value: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  };
  const chaveIdempotencia = cleanText(payload.chave_idempotencia, 160);
  const excId = chaveIdempotencia ? `exc_${await sha256Hex(chaveIdempotencia)}` : generateId('exc');
  if ((payload.cidades_roteiro?.length || 0) > 20) {
    throw new OdysseyServiceError('VALIDACAO_ROTEIRO', 'A excursão aceita no máximo 20 cidades no roteiro.');
  }
  const quantidadeAuxiliar =
    (payload.embarques?.filter((item) => !item.excluir && cleanText(item.id_ponto_embarque, 128)).length || 0) +
    (payload.roteiro?.length || 0) +
    (payload.servicos?.length || 0);
  if (
    (payload.embarques?.length || 0) > 100 ||
    (payload.roteiro?.length || 0) > 100 ||
    (payload.servicos?.length || 0) > 100 ||
    quantidadeAuxiliar > 297
  ) {
    throw new OdysseyServiceError(
      'LIMITE_DOCUMENTOS',
      'A quantidade de itens auxiliares excede o limite seguro de gravação da excursão.'
    );
  }
  const sinalMinimoPercentual = Number(payload.sinal_minimo_percentual ?? 30);
  if (!Number.isFinite(sinalMinimoPercentual) || sinalMinimoPercentual < 0 || sinalMinimoPercentual > 100) {
    throw new OdysseyServiceError('VALIDACAO_SINAL', 'O percentual de sinal deve ficar entre 0 e 100.');
  }
  for (const item of payload.embarques || []) {
    if (item.excluir || !cleanText(item.id_ponto_embarque, 128)) continue;
    const ordem = Number(item.ordem_parada ?? 1);
    const tolerancia = Number(item.tolerancia_minutos ?? 10);
    if (!Number.isInteger(ordem) || ordem < 1 || ordem > 100 || !Number.isInteger(tolerancia) || tolerancia < 0) {
      throw new OdysseyServiceError('VALIDACAO_EMBARQUE', 'Revise a ordem e a tolerância dos pontos de embarque.');
    }
  }
  for (const item of payload.roteiro || []) {
    const dia = Number(item.dia_numero ?? 1);
    const ordem = Number(item.ordem_no_dia ?? 1);
    const tituloDia = cleanText(item.titulo_atividade ?? item.titulo_dia ?? 'Atividade', 180);
    if (!Number.isInteger(dia) || dia < 1 || dia > 60 || !Number.isInteger(ordem) || ordem < 1 || !tituloDia) {
      throw new OdysseyServiceError('VALIDACAO_ROTEIRO', 'Revise o dia, a ordem e o título dos itens do roteiro.');
    }
  }
  for (const item of payload.servicos || []) {
    const valor = Number(item.valor_opcional_referencia ?? item.valor_adicional ?? 0);
    const ordem = Number(item.ordem_exibicao ?? 1);
    const nome = cleanText(item.nome_item ?? item.nome_servico ?? 'Serviço', 180);
    if (!Number.isFinite(valor) || valor < 0 || !Number.isInteger(ordem) || ordem < 1 || !nome) {
      throw new OdysseyServiceError('VALIDACAO_SERVICO', 'Revise o nome, a ordem e o valor dos serviços da excursão.');
    }
  }
  if (!titulo || !destino || !dataSaida || !payload.id_veiculo) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe título, destino, data de saída e veículo da excursão.'
    );
  }
  if (!isIsoDate(dataSaida) || !isIsoDate(dataRetorno)) {
    throw new OdysseyServiceError('VALIDACAO_DATA', 'Informe datas válidas no formato AAAA-MM-DD.');
  }
  if (payload.data_limite_quitacao && !isIsoDate(cleanText(payload.data_limite_quitacao, 24))) {
    throw new OdysseyServiceError('VALIDACAO_DATA', 'A data limite de quitação é inválida.');
  }
  if (!Number.isFinite(Number(payload.preco_venda_padrao))) {
    throw new OdysseyServiceError('VALIDACAO_PRECO', 'Informe um preço de venda válido.');
  }
  if (payload.status && !(['PLANEJAMENTO', 'ABERTA', 'LOTADA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'] as StatusExcursao[]).includes(payload.status)) {
    throw new OdysseyServiceError('VALIDACAO_STATUS', 'O status informado para a excursão é inválido.');
  }
  if (dataRetorno < dataSaida) {
    throw new OdysseyServiceError(
      'VALIDACAO_DATA',
      'A data de retorno não pode ser anterior à data de saída.'
    );
  }

  if (chaveIdempotencia) {
    const dup = await store.getDoc<ExcursaoDoc>('excursoes', excId);
    if (dup) {
      const det = await detalharExcursao(store, excId);
      return { ...det, idempotente: true };
    }
  }

  const precoCentavos = toCentavos(payload.preco_venda_padrao);
  if (precoCentavos < 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_PRECO',
      'O preço padrão não pode ser negativo.'
    );
  }

  let idempotente = false;
  let transacaoConcluida = false;
  for (let tentativaAgenda = 0; tentativaAgenda < 4 && !transacaoConcluida; tentativaAgenda++) {
    const veiculoAgenda = await store.getDoc<VeiculoRegistro>('veiculos', payload.id_veiculo);
    if (!veiculoAgenda) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Veículo não encontrado.');
    }
    const excursoesDoVeiculo = await store.listDocs<ExcursaoDoc>('excursoes', {
      filters: [{ field: 'id_veiculo', op: '==', value: payload.id_veiculo }],
      limitCount: 1000,
    });
    if (excursoesDoVeiculo.length >= 1000) {
      throw new OdysseyServiceError(
        'AGENDA_VEICULO_LIMIT',
        'A agenda deste veículo excedeu o limite de segurança para validação automática. Solicite revisão antes de cadastrar outra excursão.'
      );
    }
    for (const other of excursoesDoVeiculo) {
      if (other.id === excId || ['CANCELADA', 'CONCLUIDA'].includes(other.status)) continue;
      if (
        datasSeSobrepoem(
          dataSaida,
          dataRetorno,
          other.data_saida,
          other.data_retorno || other.data_saida
        )
      ) {
        throw new OdysseyServiceError(
          'CONFLITO_VEICULO',
          `O veículo já está alocado na excursão ${other.codigo_excursao} (${other.titulo}) no mesmo período.`
        );
      }
    }

    try {
      await store.runTransaction(async (tx) => {
    if (chaveIdempotencia) {
      const duplicate = await tx.getDoc<ExcursaoDoc>('excursoes', excId);
      if (duplicate) {
        idempotente = true;
        return;
      }
    }
    const veiculo = await tx.getDoc<VeiculoRegistro>('veiculos', payload.id_veiculo);
    if (!veiculo) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Veículo não encontrado.');
    }
    if (veiculo.status !== 'ATIVO') {
      throw new OdysseyServiceError(
        'VEICULO_INDISPONIVEL',
        `O veículo ${veiculo.nome_identificacao} está com status ${veiculo.status}.`
      );
    }

    // Se o veículo mudou desde a leitura da agenda, aborta e repete a consulta.
    // A gravação de updatedAt abaixo serializa criações concorrentes no mesmo veículo.
    if (
      Number(veiculo.agenda_revision ?? 0) !== Number(veiculoAgenda.agenda_revision ?? 0) ||
      veiculo.updatedAt !== veiculoAgenda.updatedAt
    ) {
      throw new OdysseyServiceError(
        'AGENDA_VEICULO_ALTERADA',
        'A agenda do veículo foi alterada durante o cadastro; a validação será refeita.'
      );
    }

    const capLegal = Math.trunc(Number(
      payload.capacidade_legal_passageiros ?? veiculo.capacidade_legal_passageiros
    ));
    const qtdFisicos = Math.trunc(Number(
      veiculo.qtd_assentos_fisicos_passageiros || capLegal
    ));
    if (
      !Number.isInteger(capLegal) || capLegal < 1 || capLegal > 200 ||
      capLegal > Number(veiculo.capacidade_legal_passageiros) ||
      !Number.isInteger(qtdFisicos) || qtdFisicos < 1 || qtdFisicos > 200 ||
      capLegal > qtdFisicos
    ) {
      throw new OdysseyServiceError(
        'VALIDACAO_CAPACIDADE',
        'A capacidade legal deve ser positiva e não pode exceder a capacidade legal ou física do veículo.'
      );
    }
    const qtdMinima = Math.trunc(Number(
      payload.qtd_minima_viabilidade ?? payload.qtd_base_planejada ?? capLegal
    ));
    const qtdBase = Math.trunc(Number(payload.qtd_base_planejada ?? capLegal));
    if (
      !Number.isInteger(qtdMinima) || qtdMinima < 1 || qtdMinima > capLegal ||
      !Number.isInteger(qtdBase) || qtdBase < 1 || qtdBase > capLegal
    ) {
      throw new OdysseyServiceError(
        'VALIDACAO_META',
        'A meta mínima e a quantidade base planejada devem ficar entre 1 e a capacidade legal.'
      );
    }
    if (4 + qtdFisicos + quantidadeAuxiliar > 500) {
      throw new OdysseyServiceError(
        'LIMITE_DOCUMENTOS',
        'A quantidade de assentos e itens auxiliares excede o limite de gravação do Firestore.'
      );
    }
    const { dias, noites } = calcularDiasNoites(dataSaida, dataRetorno);

    const codigo =
      cleanText(payload.codigo_excursao, 40) ||
      (await nextSequentialCode(store, tx, 'excursoes', 'EXC'));

    const ts = store.serverTimestampValue();
    // Escrita no documento do veículo funciona como mutex transacional:
    // outra criação concorrente para este veículo terá de repetir a leitura da agenda.
    await tx.updateDoc('veiculos', veiculo.id, {
      agenda_revision: Number(veiculo.agenda_revision ?? 0) + 1,
      updatedAt: ts,
    });
    const excDoc: ExcursaoDoc = {
      id: excId,
      codigo_excursao: codigo,
      titulo,
      destino,
      uf_destino: cleanText(payload.uf_destino, 10).toUpperCase(),
      categoria: cleanText(payload.modalidade || 'BATE_VOLTA', 60),
      tipo_excursao:
        payload.inclui_hospedagem_passageiros || (noites > 0 && payload.modalidade !== 'BATE_VOLTA')
          ? 'HOSPEDAGEM'
          : 'BATE_VOLTA',
      modalidade: cleanText(payload.modalidade || 'BATE_VOLTA', 40),
      data_saida: dataSaida,
      hora_saida: cleanText(payload.hora_saida, 16),
      data_retorno: dataRetorno,
      hora_retorno: cleanText(payload.hora_retorno, 16),
      qtd_dias: dias,
      qtd_noites: noites,
      inclui_hospedagem_passageiros: Boolean(payload.inclui_hospedagem_passageiros),
      regime_hospedagem_padrao: cleanText(payload.regime_hospedagem_padrao || 'NAO_APLICA', 40),
      id_veiculo: payload.id_veiculo,
      tipo_transporte: cleanText(veiculo.tipo_transporte, 60),
      equipe_motorista_responsavel: cleanText(payload.equipe_motorista_responsavel, 200),
      equipe_demais_integrantes: cleanText(payload.equipe_demais_integrantes, 400),
      observacoes_regras_especificas: cleanText(payload.observacoes_regras_especificas, 2000),
      capacidade_legal_passageiros: capLegal,
      qtd_assentos_fisicos_passageiros: qtdFisicos,
      qtd_assentos_bloqueados: 0,
      assentos_reservados_count: 0,
      qtd_minima_viabilidade: qtdMinima,
      qtd_base_planejada: qtdBase,
      cidades_roteiro: sanitizeCidadesRoteiro(payload.cidades_roteiro),
      preco_venda_padrao_centavos: precoCentavos,
      sinal_minimo_percentual: sinalMinimoPercentual,
      data_limite_quitacao: cleanText(payload.data_limite_quitacao, 24),
      chave_idempotencia: chaveIdempotencia,
      status: payload.status || 'ABERTA',
    };

    await tx.setDoc('excursoes', excId, {
      ...excDoc,
      createdAt: ts,
      updatedAt: ts,
    });

    // Gera mapa de assentos inicial baseado na capacidade física do veículo
    let layoutArray: Array<Record<string, unknown>> = [];
    if (veiculo.layout_mapa_json) {
      try {
        const parsed = JSON.parse(veiculo.layout_mapa_json);
        if (Array.isArray(parsed)) layoutArray = parsed;
      } catch {
        layoutArray = [];
      }
    }

    for (let n = 1; n <= qtdFisicos; n++) {
      const cfg = layoutArray.find((item) => Number(item.numero_assento ?? item.numero) === n);
      const seatId = `${excId}_ass_${String(n).padStart(3, '0')}`;
      await tx.setDoc('assentos', seatId, {
        id: seatId,
        id_excursao: excId,
        numero_assento: n,
        andar: Number(cfg?.andar ?? 1),
        fileira: Number(cfg?.fileira ?? Math.ceil(n / 4)),
        posicao_layout: cleanText(cfg?.posicao ?? (n % 2 === 1 ? 'JANELA' : 'CORREDOR'), 40),
        tipo_assento: cleanText(cfg?.tipo_assento ?? 'PADRAO', 40),
        status_assento: 'LIVRE',
        tipo_bloqueio: '',
        id_reserva_atual: '',
        id_passageiro_atual: '',
        motivo_bloqueio: '',
        updatedAt: ts,
      });
    }

    for (const raw of payload.embarques || []) {
      if (raw.excluir || !cleanText(raw.id_ponto_embarque, 128)) continue;
      const itemId = generateId('emb');
      await tx.setDoc('embarques', itemId, {
        id: itemId,
        id_excursao: excId,
        id_ponto_embarque: cleanText(raw.id_ponto_embarque, 128),
        ordem: Math.trunc(Number(raw.ordem_parada ?? 1)),
        horario_previsto: cleanText(raw.horario_embarque, 24),
        tolerancia_minutos: Math.max(0, Math.trunc(Number(raw.tolerancia_minutos ?? 10))),
        observacoes: cleanText(raw.orientacao_local, 500),
        status: cleanText(raw.status || 'ATIVO', 30),
        updatedAt: ts,
      });
    }
    for (const raw of payload.roteiro || []) {
      const itemId = generateId('rot');
      await tx.setDoc('excursao_roteiro', itemId, {
        id: itemId,
        id_excursao: excId,
        dia_numero: Math.trunc(Number(raw.dia_numero ?? 1)),
        titulo_dia: cleanText(raw.titulo_atividade ?? raw.titulo_dia ?? 'Atividade', 180),
        descricao_atividades: cleanText(raw.descricao_detalhada ?? raw.descricao_atividades ?? '', 2000),
        horario_referencia: cleanText(raw.hora_inicio ?? raw.horario_referencia ?? '', 40),
        data_atividade: cleanText(raw.data_atividade, 24),
        hora_inicio: cleanText(raw.hora_inicio, 16),
        hora_fim: cleanText(raw.hora_fim, 16),
        ordem_no_dia: Math.max(1, Math.trunc(Number(raw.ordem_no_dia || 1))),
        tipo_bloco: cleanText(raw.tipo_bloco || 'PASSEIO', 40),
        local_ou_estabelecimento: cleanText(raw.local_ou_estabelecimento, 200),
        orientacoes_passageiros: cleanText(raw.orientacoes_passageiros, 1000),
        status: cleanText(raw.status || 'ATIVO', 30),
        updatedAt: ts,
      });
    }
    for (const raw of payload.servicos || []) {
      const itemId = generateId('srv');
      const idCatalogo = cleanText(raw.id_servico_catalogo, 128);
      await tx.setDoc('excursao_servicos', itemId, {
        id: itemId,
        id_excursao: excId,
        ...(idCatalogo ? { id_servico_catalogo: idCatalogo } : {}),
        categoria_servico: cleanText(raw.categoria_servico || 'GERAL', 60),
        nome_servico: cleanText(raw.nome_item ?? raw.nome_servico ?? 'Serviço', 180),
        incluso: Boolean(raw.esta_incluido ?? raw.incluso ?? true),
        valor_adicional_centavos: toCentavos(raw.valor_opcional_referencia ?? raw.valor_adicional ?? 0),
        ordem_exibicao: Math.max(1, Math.trunc(Number(raw.ordem_exibicao || 1))),
        observacoes: cleanText(raw.observacoes, 500),
        status: cleanText(raw.status || 'ATIVO', 30),
        updatedAt: ts,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'CRIAR_EXCURSAO',
      aba_entidade: 'EXCURSOES',
      id_entidade: excId,
      motivo: `${codigo} - ${titulo}`,
      dados_depois: excDoc,
    });
      }).catch((error: unknown) => {
        if (error instanceof OdysseyServiceError) throw error;
    const firebaseCode = String(
      (error as { code?: unknown } | null)?.code || 'unknown'
    );
    if (firebaseCode.includes('permission-denied')) {
      throw new OdysseyServiceError(
        'FIRESTORE_PERMISSION_DENIED',
        'O Firestore recusou a gravação da excursão. Nenhum registro desta transação foi confirmado; verifique a autorização e os dados enviados.',
        { firebaseCode, operation: 'CRIAR_EXCURSAO' }
      );
    }
    if (
      firebaseCode.includes('unavailable') ||
      firebaseCode.includes('deadline-exceeded') ||
      firebaseCode.includes('network')
    ) {
      throw new OdysseyServiceError(
        'FIRESTORE_CONNECTION_FAILED',
        'A conexão com o Firestore falhou durante o cadastro. A operação não foi confirmada; tente novamente com a mesma sessão.',
        { firebaseCode, operation: 'CRIAR_EXCURSAO' }
      );
    }
        throw new OdysseyServiceError(
          'FIRESTORE_TRANSACTION_FAILED',
          'Não foi possível concluir a gravação da excursão. Nenhum registro desta transação foi confirmado.',
          { firebaseCode, operation: 'CRIAR_EXCURSAO' }
        );
      });
      transacaoConcluida = true;
    } catch (error) {
      if (
        error instanceof OdysseyServiceError &&
        error.code === 'AGENDA_VEICULO_ALTERADA' &&
        tentativaAgenda < 3
      ) {
        continue;
      }
      throw error;
    }
  }

  if (!transacaoConcluida) {
    throw new OdysseyServiceError(
      'CONFLITO_CONCORRENCIA',
      'Não foi possível confirmar a agenda do veículo após várias tentativas. Atualize a tela e tente novamente.'
    );
  }

  if (idempotente) {
    const det = await detalharExcursao(store, excId);
    return { ...det, idempotente: true };
  }

  return detalharExcursao(store, excId);
}

export async function atualizarExcursao(
  store: OdysseyStore,
  payload: AtualizarExcursaoPayload
): Promise<ExcursaoDetalheResponse> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');
  const existing = await store.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
  if (!existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }
  if (existing.status === 'CANCELADA') {
    throw new OdysseyServiceError(
      'ESTADO_TERMINAL',
      'Excursão cancelada não pode ser editada.'
    );
  }

  const nextSaida = cleanText(payload.data_saida || existing.data_saida, 24);
  const nextRetorno = cleanText(
    payload.data_retorno || existing.data_retorno || nextSaida,
    24
  );
  if (nextRetorno < nextSaida) {
    throw new OdysseyServiceError(
      'VALIDACAO_DATA',
      'A data de retorno não pode ser anterior à data de saída.'
    );
  }

  const targetVeiculoId = cleanText(
    payload.id_veiculo || existing.id_veiculo,
    128
  );
  if (targetVeiculoId) {
    const conflicts = await store.listDocs<ExcursaoDoc>('excursoes', {
      filters: [{ field: 'id_veiculo', op: '==', value: targetVeiculoId }],
      limitCount: 200,
    });
    for (const other of conflicts) {
      if (other.id === existing.id) continue;
      if (['CANCELADA', 'CONCLUIDA'].includes(other.status)) continue;
      if (
        datasSeSobrepoem(
          nextSaida,
          nextRetorno,
          other.data_saida,
          other.data_retorno || other.data_saida
        )
      ) {
        throw new OdysseyServiceError(
          'CONFLITO_VEICULO',
          `Veículo já alocado em ${other.codigo_excursao} no período selecionado.`
        );
      }
    }
  }

  const { dias, noites } = calcularDiasNoites(nextSaida, nextRetorno);
  const patch: Record<string, unknown> = {
    titulo: cleanText(payload.titulo ?? existing.titulo, 200),
    destino: cleanText(payload.destino ?? existing.destino, 160),
    uf_destino: cleanText(payload.uf_destino ?? existing.uf_destino, 10).toUpperCase(),
    modalidade: cleanText(payload.modalidade ?? existing.modalidade, 40),
    data_saida: nextSaida,
    hora_saida: cleanText(payload.hora_saida ?? existing.hora_saida, 16),
    data_retorno: nextRetorno,
    hora_retorno: cleanText(payload.hora_retorno ?? existing.hora_retorno, 16),
    qtd_dias: dias,
    qtd_noites: noites,
    inclui_hospedagem_passageiros:
      payload.inclui_hospedagem_passageiros ??
      existing.inclui_hospedagem_passageiros ??
      false,
    regime_hospedagem_padrao: cleanText(
      payload.regime_hospedagem_padrao ?? existing.regime_hospedagem_padrao,
      40
    ),
    id_veiculo: targetVeiculoId,
    equipe_motorista_responsavel: cleanText(
      payload.equipe_motorista_responsavel ?? existing.equipe_motorista_responsavel,
      200
    ),
    equipe_demais_integrantes: cleanText(
      payload.equipe_demais_integrantes ?? existing.equipe_demais_integrantes,
      400
    ),
    observacoes_regras_especificas: cleanText(
      payload.observacoes_regras_especificas ?? existing.observacoes_regras_especificas,
      2000
    ),
    capacidade_legal_passageiros: Math.max(
      1,
      Math.trunc(
        Number(payload.capacidade_legal_passageiros ?? existing.capacidade_legal_passageiros)
      )
    ),
    qtd_base_planejada: Math.max(
      1,
      Math.trunc(
        Number(payload.qtd_base_planejada ?? existing.qtd_base_planejada ?? existing.capacidade_legal_passageiros)
      )
    ),
    qtd_minima_viabilidade: Math.max(
      1,
      Math.trunc(
        Number(
          payload.qtd_minima_viabilidade ??
            payload.qtd_base_planejada ??
            existing.qtd_minima_viabilidade ??
            existing.qtd_base_planejada ??
            existing.capacidade_legal_passageiros
        )
      )
    ),
    ...(payload.cidades_roteiro !== undefined
      ? { cidades_roteiro: sanitizeCidadesRoteiro(payload.cidades_roteiro) }
      : {}),
    preco_venda_padrao_centavos:
      payload.preco_venda_padrao !== undefined
        ? toCentavos(payload.preco_venda_padrao)
        : existing.preco_venda_padrao_centavos,
    sinal_minimo_percentual:
      payload.sinal_minimo_percentual ?? existing.sinal_minimo_percentual ?? 30,
    data_limite_quitacao: cleanText(
      payload.data_limite_quitacao ?? existing.data_limite_quitacao,
      24
    ),
    status: payload.status || existing.status,
    updatedAt: store.serverTimestampValue(),
  };

  await store.updateDoc('excursoes', existing.id, patch);

  if (Array.isArray(payload.embarques)) {
    await salvarEmbarquesExcursao(store, {
      id_excursao: existing.id,
      itens: payload.embarques as Array<Record<string, unknown>>,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'ATUALIZAR_EXCURSAO',
    aba_entidade: 'EXCURSOES',
    id_entidade: existing.id,
    motivo: cleanText(payload.motivo || 'Edição de excursão', 300),
    dados_antes: existing,
    dados_depois: patch,
  });

  return detalharExcursao(store, existing.id);
}

export async function atualizarStatusExcursao(
  store: OdysseyStore,
  payload: AtualizarStatusExcursaoPayload
): Promise<ExcursaoRegistro> {
  const perm =
    payload.novo_status === 'CONCLUIDA'
      ? 'excursoes:concluir'
      : 'excursoes:escrever';
  const { actor } = await requireAuthenticatedActor(store, perm);
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }
  await store.updateDoc('excursoes', exc.id, {
    status: payload.novo_status,
    updatedAt: store.serverTimestampValue(),
  });
  await appendAuditRecord(store, null, actor, {
    acao: 'ALTERAR_STATUS_EXCURSAO',
    aba_entidade: 'EXCURSOES',
    id_entidade: exc.id,
    motivo: cleanText(payload.motivo || `Novo status: ${payload.novo_status}`, 300),
    dados_antes: { status: exc.status },
    dados_depois: { status: payload.novo_status },
  });
  const det = await detalharExcursao(store, exc.id);
  return det.excursao;
}

export async function cancelarExcursao(
  store: OdysseyStore,
  payload: CancelarExcursaoPayload
): Promise<ExcursaoCancelamentoResponse> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');
  const motivo = cleanText(payload.motivo, 300);
  if (!motivo) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe o motivo do cancelamento da excursão.'
    );
  }
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }

  const [reservas, despesas] = await Promise.all([
    store.listDocs<ReservaDoc>('reservas', {
      filters: [{ field: 'id_excursao', op: '==', value: exc.id }],
      limitCount: 500,
    }),
    store.listDocs<DespesaDoc>('despesas', {
      filters: [{ field: 'id_excursao', op: '==', value: exc.id }],
      limitCount: 300,
    }),
  ]);

  await store.updateDoc('excursoes', exc.id, {
    status: 'CANCELADA',
    updatedAt: store.serverTimestampValue(),
  });

  await appendAuditRecord(store, null, actor, {
    acao: 'CANCELAR_EXCURSAO',
    aba_entidade: 'EXCURSOES',
    id_entidade: exc.id,
    motivo,
    dados_antes: { status: exc.status },
    dados_depois: { status: 'CANCELADA' },
  });

  const reservasAtivas = reservas.filter(
    (r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva)
  ).length;

  return {
    excursao: mapExcursaoDocToDto({ ...exc, status: 'CANCELADA' }),
    reservas_vinculadas: reservas.length,
    reservas_ativas_vinculadas: reservasAtivas,
    movimentacoes_vinculadas: despesas.length,
    exclusao_fisica: false,
  };
}

export async function salvarRoteiroExcursao(
  store: OdysseyStore,
  payload: SalvarItensExcursaoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');
  const ts = store.serverTimestampValue();
  const saved: Array<Record<string, unknown>> = [];

  for (const raw of payload.itens) {
    if (raw.excluir && raw.id) {
      await store.deleteDoc('excursao_roteiro', String(raw.id));
      continue;
    }
    const id = raw.id ? String(raw.id) : generateId('rot');
    const docData = {
      id,
      id_excursao: payload.id_excursao,
      dia_numero: Math.max(1, Math.trunc(Number(raw.dia_numero || 1))),
      titulo_dia: cleanText(raw.titulo_atividade ?? raw.titulo_dia ?? 'Atividade', 180),
      descricao_atividades: cleanText(
        raw.descricao_detalhada ?? raw.descricao_atividades ?? '',
        2000
      ),
      horario_referencia: cleanText(raw.hora_inicio ?? raw.horario_referencia ?? '', 40),
      data_atividade: cleanText(raw.data_atividade, 24),
      hora_inicio: cleanText(raw.hora_inicio, 16),
      hora_fim: cleanText(raw.hora_fim, 16),
      ordem_no_dia: Math.max(1, Math.trunc(Number(raw.ordem_no_dia || 1))),
      tipo_bloco: cleanText(raw.tipo_bloco || 'PASSEIO', 40),
      local_ou_estabelecimento: cleanText(raw.local_ou_estabelecimento, 200),
      orientacoes_passageiros: cleanText(raw.orientacoes_passageiros, 1000),
      status: cleanText(raw.status || 'ATIVO', 30),
      updatedAt: ts,
    };
    await store.setDoc('excursao_roteiro', id, docData);
    saved.push(docData);
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'SALVAR_ROTEIRO_EXCURSAO',
    aba_entidade: 'EXCURSAO_ROTEIRO',
    id_entidade: payload.id_excursao,
    motivo: `${saved.length} itens salvos`,
  });

  return { ok: true, itens: saved };
}

export async function salvarServicosExcursao(
  store: OdysseyStore,
  payload: SalvarItensExcursaoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');
  const ts = store.serverTimestampValue();
  const saved: Array<Record<string, unknown>> = [];

  for (const raw of payload.itens) {
    if (raw.excluir && raw.id) {
      await store.deleteDoc('excursao_servicos', String(raw.id));
      continue;
    }
    const id = raw.id ? String(raw.id) : generateId('srv');
    const idCatalogo = cleanText(raw.id_servico_catalogo, 128);
    const docData: Record<string, unknown> = {
      id,
      id_excursao: payload.id_excursao,
      ...(idCatalogo ? { id_servico_catalogo: idCatalogo } : {}),
      categoria_servico: cleanText(raw.categoria_servico || 'GERAL', 60),
      nome_servico: cleanText(raw.nome_item ?? raw.nome_servico ?? 'Serviço', 180),
      incluso: Boolean(raw.esta_incluido ?? raw.incluso ?? true),
      valor_adicional_centavos: toCentavos(
        raw.valor_opcional_referencia ?? raw.valor_adicional ?? 0
      ),
      ordem_exibicao: Math.max(1, Math.trunc(Number(raw.ordem_exibicao || 1))),
      observacoes: cleanText(raw.observacoes, 500),
      status: cleanText(raw.status || 'ATIVO', 30),
      updatedAt: ts,
    };
    await store.setDoc('excursao_servicos', id, docData);
    saved.push(docData);
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'SALVAR_SERVICOS_EXCURSAO',
    aba_entidade: 'EXCURSAO_SERVICOS',
    id_entidade: payload.id_excursao,
    motivo: `${saved.length} serviços atualizados`,
  });

  return { ok: true, itens: saved };
}

export async function salvarEmbarquesExcursao(
  store: OdysseyStore,
  payload: SalvarItensExcursaoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');
  const ts = store.serverTimestampValue();
  const saved: Array<Record<string, unknown>> = [];

  for (const raw of payload.itens) {
    if (raw.excluir && raw.id) {
      await store.deleteDoc('embarques', String(raw.id));
      continue;
    }
    const id = raw.id ? String(raw.id) : generateId('emb');
    const docData = {
      id,
      id_excursao: payload.id_excursao,
      id_ponto_embarque: cleanText(raw.id_ponto_embarque, 128),
      ordem: Math.max(1, Math.trunc(Number(raw.ordem_parada ?? raw.ordem ?? 1))),
      horario_previsto: cleanText(raw.horario_embarque ?? raw.horario_previsto ?? '', 24),
      tolerancia_minutos: Math.max(0, Math.trunc(Number(raw.tolerancia_minutos ?? 10))),
      observacoes: cleanText(raw.orientacao_local ?? raw.observacoes ?? '', 500),
      status: cleanText(raw.status || 'ATIVO', 30),
      updatedAt: ts,
    };
    if (!docData.id_ponto_embarque) continue;
    await store.setDoc('embarques', id, docData);
    saved.push(docData);
  }

  await appendAuditRecord(store, null, actor, {
    acao: 'SALVAR_EMBARQUES_EXCURSAO',
    aba_entidade: 'EMBARQUES',
    id_entidade: payload.id_excursao,
    motivo: `${saved.length} embarques salvos`,
  });

  return { ok: true, itens: saved };
}

export async function bloquearAssento(
  store: OdysseyStore,
  payload: BloquearAssentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'excursoes:escrever');

  const updated = await store.runTransaction(async (tx) => {
    const assento = await tx.getDoc<AssentoDoc>('assentos', payload.id_assento);
    if (!assento) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Assento não encontrado.');
    }
    if (
      assento.status_assento === 'PRE_RESERVADO' ||
      assento.status_assento === 'CONFIRMADO'
    ) {
      throw new OdysseyServiceError(
        'ASSENTO_OCUPADO',
        `O assento ${assento.numero_assento} está vinculado à reserva ${assento.id_reserva_atual || ''} e não pode ser bloqueado/liberado diretamente.`
      );
    }

    const nextStatus =
      payload.status_configuracao === 'BLOQUEADO' ? 'BLOQUEADO' : 'LIVRE';
    const patch = {
      status_assento: nextStatus,
      tipo_bloqueio:
        nextStatus === 'BLOQUEADO'
          ? cleanText(payload.tipo_bloqueio || 'OPERACIONAL', 60)
          : '',
      motivo_bloqueio:
        nextStatus === 'BLOQUEADO'
          ? cleanText(payload.motivo_bloqueio || 'Bloqueio operacional', 300)
          : '',
      updatedAt: store.serverTimestampValue(),
    };

    await tx.updateDoc('assentos', assento.id, patch);

    await appendAuditRecord(store, tx, actor, {
      acao:
        nextStatus === 'BLOQUEADO' ? 'BLOQUEAR_ASSENTO' : 'LIBERAR_ASSENTO',
      aba_entidade: 'ASSENTOS',
      id_entidade: assento.id,
      motivo: patch.motivo_bloqueio || 'Liberação de assento',
      dados_antes: { status_assento: assento.status_assento },
      dados_depois: { status_assento: nextStatus, tipo_bloqueio: patch.tipo_bloqueio },
    });

    return {
      ...assento,
      ...patch,
    } as AssentoDoc;
  });

  return { assento: mapAssentoDocToDto(updated) };
}

export async function salvarCustoExcursao(
  store: OdysseyStore,
  payload: SalvarCustoExcursaoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:despesas');
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }

  const unitCent = toCentavos(payload.valor_unitario_previsto);
  if (unitCent < 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_CUSTO',
      'O valor previsto do custo não pode ser negativo.'
    );
  }
  const grupo = cleanText(payload.grupo_categoria || 'OUTROS', 40).toUpperCase();
  const qtdPessoas =
    payload.qtd_pessoas !== undefined && payload.qtd_pessoas !== null
      ? Math.max(1, Math.trunc(Number(payload.qtd_pessoas)))
      : undefined;
  const qtdNoites =
    payload.qtd_noites !== undefined && payload.qtd_noites !== null
      ? Math.max(1, Math.trunc(Number(payload.qtd_noites)))
      : undefined;
  const fator =
    grupo === 'PERNOITE_ALIMENTACAO_EQUIPE' &&
    qtdPessoas !== undefined &&
    qtdNoites !== undefined
      ? qtdPessoas * qtdNoites
      : Math.max(0.01, Number(payload.fator_quantidade ?? 1));
  const totalCent = Math.round(unitCent * fator);
  const realizadoCent =
    payload.valor_realizado !== undefined && payload.valor_realizado !== null
      ? Math.max(0, toCentavos(payload.valor_realizado))
      : 0;

  const id = payload.id ? cleanText(payload.id, 128) : generateId('cst');
  const docData: CustoDoc = {
    id,
    id_excursao: exc.id,
    id_fornecedor: cleanText(payload.id_fornecedor, 128),
    grupo_categoria: grupo,
    ...(payload.combustivel_incluso !== undefined
      ? { combustivel_incluso: Boolean(payload.combustivel_incluso) }
      : {}),
    ...(qtdPessoas !== undefined ? { qtd_pessoas: qtdPessoas } : {}),
    ...(qtdNoites !== undefined ? { qtd_noites: qtdNoites } : {}),
    categoria: cleanText(payload.categoria, 80),
    subtipo_aplicacao: cleanText(payload.subtipo_aplicacao, 60),
    tipo_custo: payload.tipo_custo,
    unidade_medida: cleanText(payload.unidade_medida || 'UNIDADE', 40),
    descricao: cleanText(payload.descricao, 300),
    valor_centavos: totalCent,
    valor_unitario_previsto_centavos: unitCent,
    fator_quantidade: fator,
    valor_realizado_centavos: realizadoCent,
    data_contratacao_prevista: cleanText(payload.data_contratacao_prevista, 24),
    data_vencimento_prevista: cleanText(payload.data_vencimento_prevista, 24),
    observacoes: cleanText(payload.observacoes, 1000),
    status: cleanText(payload.status || 'ATIVO', 30),
    updatedAt: store.serverTimestampValue() as string,
  };

  await store.setDoc('custos', id, docData as unknown as Record<string, unknown>);

  await appendAuditRecord(store, null, actor, {
    acao: payload.id ? 'EDITAR_CUSTO_EXCURSAO' : 'CRIAR_CUSTO_EXCURSAO',
    aba_entidade: 'CUSTOS',
    id_entidade: id,
    motivo: cleanText(payload.motivo || payload.descricao, 300),
    dados_depois: docData,
  });

  return {
    custo: {
      ...docData,
      valor_unitario_previsto: fromCentavos(unitCent),
      valor_total_previsto: fromCentavos(totalCent),
      valor_realizado: fromCentavos(realizadoCent),
    },
  };
}

export async function criarSimulacaoOcupacao(
  store: OdysseyStore,
  payload: CriarSimulacaoOcupacaoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'simulacoes:escrever');
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }

  const pax = Math.max(0, Math.trunc(Number(payload.ocupacao_simulada_qtd)));
  const precoCent = toCentavos(payload.preco_simulado_passageiro);
  let fixoCent =
    payload.custo_fixo_referencia !== undefined
      ? toCentavos(payload.custo_fixo_referencia)
      : 0;
  let varUnitCent =
    payload.custo_variavel_unitario_referencia !== undefined
      ? toCentavos(payload.custo_variavel_unitario_referencia)
      : 0;

  if (
    payload.custo_fixo_referencia === undefined ||
    payload.custo_variavel_unitario_referencia === undefined
  ) {
    const custos = await store.listDocs<CustoDoc>('custos', {
      filters: [{ field: 'id_excursao', op: '==', value: exc.id }],
      limitCount: 200,
    });
    const active = custos.filter((c) => c.status !== 'CANCELADO' && c.status !== 'INATIVO');
    if (payload.custo_fixo_referencia === undefined) {
      fixoCent = active
        .filter((c) => c.tipo_custo === 'FIXO')
        .reduce((s, c) => s + Number(c.valor_centavos || 0), 0);
    }
    if (payload.custo_variavel_unitario_referencia === undefined) {
      varUnitCent = active
        .filter((c) => c.tipo_custo !== 'FIXO')
        .reduce(
          (s, c) =>
            s + Number(c.valor_unitario_previsto_centavos ?? c.valor_centavos ?? 0),
          0
        );
    }
  }

  const receitaEstCent = pax * precoCent;
  const custoEstCent = fixoCent + pax * varUnitCent;
  const lucroEstCent = receitaEstCent - custoEstCent;
  const margemUnitCent = precoCent - varUnitCent;
  const pontoEquilibrio =
    margemUnitCent > 0 ? Math.ceil(fixoCent / margemUnitCent) : 0;
  const cap = Math.max(1, exc.capacidade_legal_passageiros);
  const taxaOcup = roundPercent((pax / cap) * 100, 1);

  const id = generateId('sim');
  const simDoc = {
    id,
    id_excursao: exc.id,
    nome_simulacao: cleanText(payload.nome_cenario, 160),
    taxa_ocupacao_pct: taxaOcup,
    passageiros_pagantes: pax,
    preco_medio_centavos: precoCent,
    custo_fixo_referencia_centavos: fixoCent,
    custo_variavel_unitario_centavos: varUnitCent,
    cenario_selecionado: Boolean(payload.cenario_selecionado),
    receita_estimada_centavos: receitaEstCent,
    custo_estimado_centavos: custoEstCent,
    lucro_estimado_centavos: lucroEstCent,
    ponto_equilibrio_pax: pontoEquilibrio,
    createdAt: store.serverTimestampValue(),
  };

  await store.setDoc('simulacoes_ocupacao', id, simDoc);

  await appendAuditRecord(store, null, actor, {
    acao: 'CRIAR_SIMULACAO_OCUPACAO',
    aba_entidade: 'SIMULACOES_OCUPACAO',
    id_entidade: id,
    motivo: `${exc.codigo_excursao} - ${simDoc.nome_simulacao}`,
    dados_depois: simDoc,
  });

  // Referencia utilitário para evitar lint unused se não usado acima
  void calcPercentCentavos;

  return {
    simulacao: {
      ...simDoc,
      nome_cenario: simDoc.nome_simulacao,
      ocupacao_simulada_qtd: pax,
      preco_simulado_passageiro: fromCentavos(precoCent),
      receita_estimada: fromCentavos(receitaEstCent),
      custo_estimado: fromCentavos(custoEstCent),
      lucro_estimado: fromCentavos(lucroEstCent),
    },
  };
}
