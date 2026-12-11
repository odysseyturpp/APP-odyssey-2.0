import {
  fromCentavos,
  toCentavos,
} from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import { getSystemConfigNumber } from './authAndUsersService';
import type { AssentoDoc, ExcursaoDoc } from './excursionsService';
import {
  cleanText,
  generateId,
  maskDocument,
  nextSequentialCode,
} from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';
import type {
  AdicionarListaEsperaPayload,
  AtualizarListaEsperaPayload,
  CancelarReservaPayload,
  CheckinPassageiroPayload,
  CriarPreReservaPayload,
  ManifestoAnttResponse,
  MarcarNoShowPayload,
  TrocarAssentoPayload,
} from '../../types/odyssey';

interface ReservaDoc {
  id: string;
  codigo_reserva: string;
  id_excursao: string;
  id_cliente_titular: string;
  quantidade_assentos: number;
  valor_total_centavos: number;
  desconto_centavos: number;
  motivo_desconto?: string;
  valor_liquido_centavos: number;
  valor_sinal_previsto_centavos?: number;
  valor_pago_centavos: number;
  saldo_pendente_centavos: number;
  canal_venda?: string;
  forma_pagamento_prevista?: string;
  condicao_comercial?: string;
  regra_cancelamento_aplicada?: string;
  valor_multa_retida_centavos?: number;
  valor_devolucao_pendente_centavos?: number;
  status_reserva: string;
  status_financeiro: string;
  expira_em?: string;
  data_reserva?: string;
  motivo_cancelamento?: string;
  observacoes?: string;
  chave_idempotencia?: string;
  createdAt?: string;
  updatedAt?: string;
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
  conta_capacidade_legal?: boolean;
  gera_custo_variavel?: boolean;
  crianca_colo?: boolean;
  valor_individual_centavos?: number;
  embarcou_ida?: boolean;
  horario_embarque_ida?: string;
  retorno_ok?: boolean;
  horario_retorno?: string;
  status_checkin?: string;
  observacao_embarque?: string;
  status: 'ATIVO' | 'CANCELADO' | 'NO_SHOW';
  updatedAt?: string;
}

interface ListaEsperaDoc {
  id: string;
  id_excursao: string;
  id_cliente: string;
  qtd_vagas_desejadas: number;
  prioridade?: number;
  data_notificacao_vaga?: string;
  expira_oferta_em?: string;
  id_reserva_convertida?: string;
  observacoes?: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

export async function listarReservas(
  store: OdysseyStore,
  payload?: { id_excursao?: string; id_cliente?: string; status?: string }
): Promise<Array<Record<string, unknown>>> {
  const { user } = await requireAuthenticatedActor(store, 'reservas:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const filters: Array<{ field: string; op: '=='; value: unknown }> = [];
  if (payload?.id_excursao) {
    filters.push({ field: 'id_excursao', op: '==', value: payload.id_excursao });
  }
  if (payload?.id_cliente) {
    filters.push({
      field: 'id_cliente_titular',
      op: '==',
      value: payload.id_cliente,
    });
  }

  const [reservas, excursoes, clientes] = await Promise.all([
    store.listDocs<ReservaDoc>('reservas', { filters, limitCount: 1000 }),
    store.listDocs<ExcursaoDoc>('excursoes', { limitCount: 400 }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 500 }),
  ]);

  const excMap = new Map(excursoes.map((e) => [e.id, e]));
  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));

  return reservas
    .filter((r) => !payload?.status || r.status_reserva === payload.status)
    .map((r) => {
      const exc = excMap.get(r.id_excursao);
      const cli = cliMap.get(r.id_cliente_titular);
      return {
        id: r.id,
        codigo_reserva: r.codigo_reserva,
        id_excursao: r.id_excursao,
        excursao_titulo: exc?.titulo || '',
        excursao_codigo: exc?.codigo_excursao || '',
        excursao_data_saida: exc?.data_saida || '',
        id_cliente: r.id_cliente_titular,
        cliente_nome: String(cli?.nome_completo || 'Cliente'),
        cliente_whatsapp: String(cli?.telefone_whatsapp || ''),
        qtd_passageiros: r.quantidade_assentos,
        status: r.status_reserva,
        status_reserva: r.status_reserva,
        status_financeiro: r.status_financeiro,
        canal_venda: r.canal_venda || '',
        expira_em: r.expira_em || '',
        data_reserva: r.data_reserva || r.createdAt || '',
        valor_total_bruto: canFinance ? fromCentavos(r.valor_total_centavos) : 0,
        desconto_valor: canFinance ? fromCentavos(r.desconto_centavos) : 0,
        valor_total_liquido: canFinance ? fromCentavos(r.valor_liquido_centavos) : 0,
        valor_sinal_previsto: canFinance
          ? fromCentavos(r.valor_sinal_previsto_centavos ?? 0)
          : 0,
        valor_liquido_recebido: canFinance ? fromCentavos(r.valor_pago_centavos) : 0,
        saldo_devedor: canFinance ? fromCentavos(r.saldo_pendente_centavos) : 0,
        valor_multa_retida: canFinance
          ? fromCentavos(r.valor_multa_retida_centavos ?? 0)
          : 0,
      };
    })
    .sort((a, b) => String(b.data_reserva).localeCompare(String(a.data_reserva)));
}

export async function detalharReserva(
  store: OdysseyStore,
  id_reserva: string
): Promise<Record<string, unknown>> {
  const { user } = await requireAuthenticatedActor(store, 'reservas:ler');
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const res = await store.getDoc<ReservaDoc>('reservas', id_reserva);
  if (!res) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Reserva não encontrada.');
  }

  const [
    exc,
    cliente,
    resPax,
    passageiros,
    embarques,
    pontos,
    parcelas,
    pagamentos,
  ] = await Promise.all([
    store.getDoc<ExcursaoDoc>('excursoes', res.id_excursao),
    store.getDoc<Record<string, unknown>>('clientes', res.id_cliente_titular),
    store.listDocs<ReservaPassageiroDoc>('reserva_passageiros', {
      filters: [{ field: 'id_reserva', op: '==', value: res.id }],
      limitCount: 100,
    }),
    store.listDocs<Record<string, unknown>>('passageiros', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('embarques', {
      filters: [{ field: 'id_excursao', op: '==', value: res.id_excursao }],
      limitCount: 100,
    }),
    store.listDocs<Record<string, unknown>>('pontos_embarque', { limitCount: 300 }),
    canFinance
      ? store.listDocs<Record<string, unknown>>('parcelas', {
          filters: [{ field: 'id_origem', op: '==', value: res.id }],
          limitCount: 100,
        })
      : Promise.resolve([]),
    canFinance
      ? store.listDocs<Record<string, unknown>>('pagamentos', {
          filters: [{ field: 'id_origem', op: '==', value: res.id }],
          limitCount: 100,
        })
      : Promise.resolve([]),
  ]);

  const paxMap = new Map(passageiros.map((p) => [String(p.id), p]));
  const pontoMap = new Map(pontos.map((p) => [String(p.id), p]));
  const embMap = new Map(embarques.map((e) => [String(e.id), e]));

  const passageirosDetalhados = resPax.map((rp) => {
    const p = paxMap.get(rp.id_passageiro);
    const emb = rp.id_ponto_embarque ? embMap.get(rp.id_ponto_embarque) : undefined;
    const pt = emb
      ? pontoMap.get(String(emb.id_ponto_embarque || ''))
      : rp.id_ponto_embarque
        ? pontoMap.get(rp.id_ponto_embarque)
        : undefined;
    return {
      ...rp,
      nome_completo: String(p?.nome_completo || 'Passageiro'),
      documento_tipo: String(p?.documento_tipo || ''),
      documento_mascarado: String(p?.documento_mascarado || ''),
      numero_assento_display: rp.numero_assento
        ? String(rp.numero_assento)
        : 'SEM_ASSENTO',
      ponto_embarque_nome: String(pt?.nome_ponto || ''),
      valor_individual: canFinance
        ? fromCentavos(rp.valor_individual_centavos ?? 0)
        : 0,
      checkin_realizado: Boolean(rp.embarcou_ida),
    };
  });

  const parcelasDto = canFinance
    ? parcelas
        .map((p) => ({
          ...p,
          valor_previsto: fromCentavos(p.valor_parcela_centavos),
          valor_pago: fromCentavos(p.valor_pago_centavos ?? 0),
          saldo_parcela: fromCentavos(
            Math.max(
              0,
              Number(p.valor_parcela_centavos || 0) -
                Number(p.valor_pago_centavos || 0)
            )
          ),
          status: p.status_parcela,
        }))
        .sort((a, b) => Number((a as Record<string, unknown>).numero_parcela || 0) - Number((b as Record<string, unknown>).numero_parcela || 0))
    : [];

  const pagamentosDto = canFinance
    ? pagamentos.map((pg) => ({
        ...pg,
        valor_recebido_bruto: fromCentavos(pg.valor_centavos),
        taxa_operadora_valor: fromCentavos(pg.taxa_operadora_centavos ?? 0),
        valor_liquido: fromCentavos(
          pg.valor_liquido_centavos ?? pg.valor_centavos
        ),
        status: pg.status_pagamento,
      }))
    : [];

  return {
    reserva: {
      ...res,
      id_cliente: res.id_cliente_titular,
      status: res.status_reserva,
      qtd_passageiros: res.quantidade_assentos,
      valor_total_bruto: canFinance ? fromCentavos(res.valor_total_centavos) : 0,
      desconto_valor: canFinance ? fromCentavos(res.desconto_centavos) : 0,
      valor_total_liquido: canFinance ? fromCentavos(res.valor_liquido_centavos) : 0,
      valor_sinal_previsto: canFinance
        ? fromCentavos(res.valor_sinal_previsto_centavos ?? 0)
        : 0,
      valor_liquido_recebido: canFinance ? fromCentavos(res.valor_pago_centavos) : 0,
      saldo_devedor: canFinance ? fromCentavos(res.saldo_pendente_centavos) : 0,
    },
    excursao: exc ?? null,
    cliente: cliente ?? null,
    passageiros: passageirosDetalhados,
    parcelas: parcelasDto,
    pagamentos: pagamentosDto,
  };
}

export async function criarPreReserva(
  store: OdysseyStore,
  payload: CriarPreReservaPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'reservas:escrever');

  if (!payload.id_excursao || !payload.id_cliente) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe a excursão e o cliente titular da reserva.'
    );
  }
  if (!Array.isArray(payload.passageiros) || payload.passageiros.length === 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_PASSAGEIROS',
      'Selecione pelo menos um passageiro para criar a reserva.'
    );
  }

  const prazoDefaultHoras = await getSystemConfigNumber(
    store,
    'PRAZO_PRERESERVA_HORAS',
    24
  );
  const prazoHoras = Math.max(
    1,
    Number(payload.prazo_validade_horas ?? prazoDefaultHoras)
  );

  // Pré-consulta IDs existentes na excursão para revalidar atômica e estritamente dentro da transação
  const [existingResPaxForExc, existingAssentosExc, existingReservasExc] =
    await Promise.all([
      store.listDocs<ReservaPassageiroDoc>('reserva_passageiros', {
        filters: [{ field: 'id_excursao', op: '==', value: payload.id_excursao }],
        limitCount: 500,
      }),
      store.listDocs<AssentoDoc>('assentos', {
        filters: [{ field: 'id_excursao', op: '==', value: payload.id_excursao }],
        limitCount: 300,
      }),
      store.listDocs<ReservaDoc>('reservas', {
        filters: [{ field: 'id_excursao', op: '==', value: payload.id_excursao }],
        limitCount: 500,
      }),
    ]);

  const paxIdsUnicos = new Set(payload.passageiros.map((p) => p.id_passageiro));
  if (paxIdsUnicos.size !== payload.passageiros.length) {
    throw new OdysseyServiceError(
      'PASSAGEIRO_DUPLICADO',
      'O mesmo passageiro foi informado mais de uma vez na mesma reserva.'
    );
  }

  const assentoIdsSolicitados = payload.passageiros
    .map((p) => p.id_assento)
    .filter((id): id is string => Boolean(id && id.trim()));
  if (new Set(assentoIdsSolicitados).size !== assentoIdsSolicitados.length) {
    throw new OdysseyServiceError(
      'ASSENTO_DUPLICADO',
      'O mesmo assento foi selecionado para mais de um passageiro na reserva.'
    );
  }

  const reservaId = generateId('res');
  const receitaId = generateId('rec');

  await store.runTransaction(async (tx) => {
    // FASE 1: Todas as leituras dentro da transação
    const exc = await tx.getDoc<ExcursaoDoc>('excursoes', payload.id_excursao);
    if (!exc) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
    }
    const cliente = await tx.getDoc<Record<string, unknown>>(
      'clientes',
      payload.id_cliente
    );
    if (!cliente) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        'Cliente titular não encontrado.'
      );
    }

    const seatDocsMap = new Map<string, AssentoDoc>();
    for (const seatId of assentoIdsSolicitados) {
      const seat = await tx.getDoc<AssentoDoc>('assentos', seatId);
      if (!seat || seat.id_excursao !== exc.id) {
        throw new OdysseyServiceError(
          'NAO_ENCONTRADO',
          `Assento ${seatId} não encontrado para esta excursão.`
        );
      }
      seatDocsMap.set(seatId, seat);
    }

    const paxDocsMap = new Map<string, Record<string, unknown>>();
    for (const paxInput of payload.passageiros) {
      const pax = await tx.getDoc<Record<string, unknown>>(
        'passageiros',
        paxInput.id_passageiro
      );
      if (!pax) {
        throw new OdysseyServiceError(
          'NAO_ENCONTRADO',
          `Passageiro ${paxInput.id_passageiro} não encontrado.`
        );
      }
      paxDocsMap.set(paxInput.id_passageiro, pax);
    }

    // Re-lê reserva_passageiros potencialmente conflitantes e reservas ativas dentro da transação
    const activeConflictIds = existingResPaxForExc
      .filter((rp) => rp.status === 'ATIVO')
      .map((rp) => rp.id);
    const activeReservaIds = new Set(
      existingReservasExc
        .filter((r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva))
        .map((r) => r.id)
    );
    let currentActivePaxCount = 0;
    const activePassengerSet = new Set<string>();
    for (const rpId of activeConflictIds) {
      const freshRp = await tx.getDoc<ReservaPassageiroDoc>(
        'reserva_passageiros',
        rpId
      );
      if (freshRp && freshRp.status === 'ATIVO' && activeReservaIds.has(freshRp.id_reserva)) {
        if (freshRp.conta_capacidade_legal !== false) currentActivePaxCount += 1;
        activePassengerSet.add(freshRp.id_passageiro);
      }
    }

    const reservedPassengerIds = new Set<string>(
      Array.isArray(exc.passageiros_reservados_ids)
        ? exc.passageiros_reservados_ids
        : Array.from(activePassengerSet)
    );
    const currentLegalReservedCount = Number.isSafeInteger(Number(exc.passageiros_capacidade_legal_reservados))
      ? Number(exc.passageiros_capacidade_legal_reservados)
      : currentActivePaxCount;

    // Lê status atualizado dos assentos da excursão para verificar disponibilidade real
    let occupiedSeatCount = 0;
    let blockedSeatCount = 0;
    for (const sMeta of existingAssentosExc) {
      const freshSeat =
        seatDocsMap.get(sMeta.id) ??
        (await tx.getDoc<AssentoDoc>('assentos', sMeta.id));
      if (!freshSeat) continue;
      if (freshSeat.status_assento === 'BLOQUEADO') blockedSeatCount++;
      if (
        freshSeat.status_assento === 'PRE_RESERVADO' ||
        freshSeat.status_assento === 'CONFIRMADO'
      ) {
        occupiedSeatCount++;
      }
    }

    // FASE 2: Validações estritas de capacidade, duplicidade e assento livre
    if (['CANCELADA', 'CONCLUIDA'].includes(exc.status)) {
      throw new OdysseyServiceError(
        'EXCURSAO_ENCERRADA',
        `Não é possível reservar na excursão ${exc.codigo_excursao} (status ${exc.status}).`
      );
    }

    for (const paxInput of payload.passageiros) {
      if (reservedPassengerIds.has(paxInput.id_passageiro)) {
        const paxNome = String(
          paxDocsMap.get(paxInput.id_passageiro)?.nome_completo ||
            paxInput.id_passageiro
        );
        throw new OdysseyServiceError(
          'PASSAGEIRO_DUPLICADO',
          `O passageiro ${paxNome} já possui reserva ativa nesta excursão.`
        );
      }
    }

    const legalCapacityDemand = payload.passageiros.filter((p) => p.conta_capacidade_legal !== false).length;
    if (
      currentLegalReservedCount + legalCapacityDemand >
      exc.capacidade_legal_passageiros
    ) {
      throw new OdysseyServiceError(
        'CAPACIDADE_ESGOTADA',
        `Capacidade legal da excursão (${exc.capacidade_legal_passageiros} vagas) seria excedida.`
      );
    }

    const freeSeatsCount =
      existingAssentosExc.length - occupiedSeatCount - blockedSeatCount;
    if (assentoIdsSolicitados.length > freeSeatsCount) {
      throw new OdysseyServiceError(
        'ASSENTOS_INSUFICIENTES',
        'Não há assentos físicos livres suficientes para a reserva.'
      );
    }

    for (const paxInput of payload.passageiros) {
      const ocupaAssento =
        paxInput.ocupa_assento !== false &&
        paxInput.categoria_tarifa !== 'CRIANCA_COLO';
      if (ocupaAssento && !paxInput.id_assento) {
        throw new OdysseyServiceError(
          'ASSENTO_OBRIGATORIO',
          'Selecione um assento para cada passageiro ocupante de poltrona.'
        );
      }
      if (paxInput.id_assento) {
        const seat = seatDocsMap.get(paxInput.id_assento)!;
        if (seat.status_assento !== 'LIVRE') {
          throw new OdysseyServiceError(
            'ASSENTO_INDISPONIVEL',
            `Assento ${seat.numero_assento} não está mais disponível (${seat.status_assento}).`
          );
        }
      }
    }

    // Cálculo monetário integral em centavos
    let valorTotalCent = 0;
    const itemValores = payload.passageiros.map((paxInput) => {
      const ocupa =
        paxInput.ocupa_assento !== false &&
        paxInput.categoria_tarifa !== 'CRIANCA_COLO';
      const valCent =
        paxInput.valor_individual !== undefined
          ? toCentavos(paxInput.valor_individual)
          : ocupa
            ? exc.preco_venda_padrao_centavos
            : 0;
      valorTotalCent += valCent;
      return valCent;
    });

    const descontoCent = Math.min(
      valorTotalCent,
      Math.max(0, toCentavos(payload.desconto_valor ?? 0))
    );
    const valorLiquidoCent = Math.max(0, valorTotalCent - descontoCent);
    const sinalPrevistoCent =
      payload.valor_sinal_previsto !== undefined
        ? Math.min(valorLiquidoCent, toCentavos(payload.valor_sinal_previsto))
        : Math.round((valorLiquidoCent * (exc.sinal_minimo_percentual ?? 30)) / 100);

    const codigoReserva =
      cleanText(payload.codigo_reserva, 40) ||
      (await nextSequentialCode(store, tx, 'reservas', 'RES'));

    const ts = store.serverTimestampValue();
    const nowIso = store.nowIso();
    const expiraEm = new Date(Date.now() + prazoHoras * 3600_000).toISOString();

    const statusInicial =
      payload.status_inicial === 'AGUARDANDO_SINAL'
        ? 'AGUARDANDO_SINAL'
        : 'PRE_RESERVADA';

    const passeiosResumo =
      Array.isArray(payload.passeios_adicionais) &&
      payload.passeios_adicionais.length > 0
        ? `Passeios adicionais: ${payload.passeios_adicionais
            .map((p) => {
              const titulo = cleanText(p.titulo, 80);
              const val = Number(p.valor_referencia ?? 0);
              return val > 0
                ? `${titulo} (ref. R$ ${val.toFixed(2).replace('.', ',')})`
                : titulo;
            })
            .filter(Boolean)
            .join('; ')}`
        : '';
    const obsBase = cleanText(payload.observacoes_internas, 800);
    const observacoesFinal = cleanText(
      [obsBase, passeiosResumo].filter(Boolean).join(' | '),
      1000
    );

    const reservaDoc: ReservaDoc = {
      id: reservaId,
      codigo_reserva: codigoReserva,
      id_excursao: exc.id,
      id_cliente_titular: payload.id_cliente,
      quantidade_assentos: assentoIdsSolicitados.length || payload.passageiros.length,
      valor_total_centavos: valorTotalCent,
      desconto_centavos: descontoCent,
      motivo_desconto: cleanText(payload.motivo_desconto, 300),
      valor_liquido_centavos: valorLiquidoCent,
      valor_sinal_previsto_centavos: sinalPrevistoCent,
      valor_pago_centavos: 0,
      saldo_pendente_centavos: valorLiquidoCent,
      canal_venda: cleanText(payload.canal_venda || 'WHATSAPP', 60),
      forma_pagamento_prevista: 'A_DEFINIR',
      condicao_comercial: cleanText(payload.observacoes_internas, 300),
      regra_cancelamento_aplicada: '',
      valor_multa_retida_centavos: 0,
      status_reserva: statusInicial,
      status_financeiro: valorLiquidoCent === 0 ? 'QUITADA' : 'PENDENTE',
      expira_em: expiraEm,
      data_reserva: nowIso.slice(0, 10),
      motivo_cancelamento: '',
      observacoes: observacoesFinal,
      chave_idempotencia: cleanText(payload.codigo_reserva || reservaId, 160),
    };

    // FASE 3: Todas as escritas na transação
    await tx.updateDoc('excursoes', exc.id, {
      passageiros_capacidade_legal_reservados: currentLegalReservedCount + legalCapacityDemand,
      passageiros_reservados_ids: [...reservedPassengerIds, ...payload.passageiros.map((p) => p.id_passageiro)],
      revision_reservas: Number(exc.revision_reservas || 0) + 1,
      updatedAt: ts,
    });
    await tx.setDoc('reservas', reservaId, {
      ...reservaDoc,
      createdAt: ts,
      updatedAt: ts,
    });

    for (let i = 0; i < payload.passageiros.length; i++) {
      const paxInput = payload.passageiros[i];
      const valCent = itemValores[i];
      const seat = paxInput.id_assento
        ? seatDocsMap.get(paxInput.id_assento)
        : undefined;
      const occupies = paxInput.ocupa_assento !== false && paxInput.categoria_tarifa !== 'CRIANCA_COLO';
      const countsLegalCapacity = paxInput.conta_capacidade_legal !== false;
      const generatesVariableCost = paxInput.gera_custo_variavel !== false;
      if (paxInput.id_assento && !occupies) {
        throw new OdysseyServiceError('ASSENTO_INCOMPATIVEL', 'Passageiro sem assento não pode receber uma poltrona vinculada.');
      }
      if (occupies && !paxInput.id_assento) {
        throw new OdysseyServiceError('ASSENTO_OBRIGATORIO', 'Passageiro que ocupa assento precisa ter uma poltrona vinculada.');
      }
      const rpId = generateId('rpx');
      const partId = generateId('prt');

      await tx.setDoc('reserva_passageiros', rpId, {
        id: rpId,
        id_reserva: reservaId,
        id_excursao: exc.id,
        id_passageiro: paxInput.id_passageiro,
        id_assento: seat?.id || '',
        numero_assento: seat?.numero_assento ?? 0,
        id_ponto_embarque: cleanText(paxInput.id_embarque, 128),
        categoria_tarifa: cleanText(
          paxInput.categoria_tarifa || (occupies ? 'ADULTO' : 'CRIANCA_COLO'),
          40
        ),
        ocupa_assento: occupies,
        conta_capacidade_legal: countsLegalCapacity,
        gera_custo_variavel: generatesVariableCost,
        crianca_colo: !occupies,
        valor_individual_centavos: valCent,
        embarcou_ida: false,
        horario_embarque_ida: '',
        retorno_ok: false,
        horario_retorno: '',
        status_checkin: 'PENDENTE',
        observacao_embarque: '',
        status: 'ATIVO',
        updatedAt: ts,
      });

      await tx.setDoc('participantes', partId, {
        id: partId,
        id_excursao: exc.id,
        id_reserva: reservaId,
        id_passageiro: paxInput.id_passageiro,
        id_cliente: payload.id_cliente,
        numero_assento: seat?.numero_assento ?? 0,
        ocupa_assento: occupies,
        conta_capacidade_legal: countsLegalCapacity,
        gera_custo_variavel: generatesVariableCost,
        crianca_colo: !occupies,
        status_participacao: 'ATIVO',
        updatedAt: ts,
      });

      if (seat) {
        await tx.updateDoc('assentos', seat.id, {
          status_assento: 'PRE_RESERVADO',
          id_reserva_atual: reservaId,
          id_passageiro_atual: paxInput.id_passageiro,
          updatedAt: ts,
        });
      }
    }

    // Parcelas iniciais (se não informadas e valorLiquido > 0, cria parcela única)
    const parcelasInput =
      Array.isArray(payload.parcelas) && payload.parcelas.length > 0
        ? payload.parcelas
        : valorLiquidoCent > 0
          ? [
              {
                tipo_parcela: 'INTEGRAL',
                data_vencimento:
                  exc.data_limite_quitacao || exc.data_saida || nowIso.slice(0, 10),
                valor_previsto: fromCentavos(valorLiquidoCent),
                observacoes: 'Parcela automática da reserva',
              },
            ]
          : [];

    for (let i = 0; i < parcelasInput.length; i++) {
      const pInput = parcelasInput[i];
      const pId = generateId('prc');
      const valParcelaCent = toCentavos(pInput.valor_previsto);
      await tx.setDoc('parcelas', pId, {
        id: pId,
        id_origem: reservaId,
        tipo_origem: 'RESERVA',
        id_cliente: payload.id_cliente,
        numero_parcela: i + 1,
        tipo_parcela: cleanText(pInput.tipo_parcela || 'PARCELA', 40),
        valor_parcela_centavos: valParcelaCent,
        valor_pago_centavos: 0,
        data_vencimento: cleanText(pInput.data_vencimento, 24),
        status_parcela: 'PENDENTE',
        observacoes: cleanText(pInput.observacoes, 500),
        updatedAt: ts,
      });
    }

    await tx.setDoc('receitas', receitaId, {
      id: receitaId,
      id_origem: reservaId,
      tipo_origem: 'RESERVA',
      id_excursao: exc.id,
      id_cliente: payload.id_cliente,
      id_categoria: 'cat_rec_excursoes',
      descricao: `Reserva ${codigoReserva} - ${exc.titulo}`,
      valor_centavos: valorLiquidoCent,
      valor_recebido_centavos: 0,
      data_competencia: nowIso.slice(0, 10),
      status: valorLiquidoCent === 0 ? 'RECEBIDA' : 'ABERTA',
      createdAt: ts,
      updatedAt: ts,
    });

    await tx.updateDoc('excursoes', exc.id, {
      assentos_reservados_count: occupiedSeatCount + assentoIdsSolicitados.length,
      updatedAt: ts,
    });

    await appendAuditRecord(store, tx, actor, {
      acao: 'CRIAR_PRE_RESERVA',
      aba_entidade: 'RESERVAS',
      id_entidade: reservaId,
      motivo: `${codigoReserva} (${payload.passageiros.length} pax)`,
      dados_depois: reservaDoc,
    });
  });

  return detalharReserva(store, reservaId);
}

export async function trocarAssento(
  store: OdysseyStore,
  payload: TrocarAssentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'reservas:escrever');

  const partList = await store.listDocs<Record<string, unknown>>('participantes', {
    filters: [{ field: 'id_excursao', op: '==', value: '' }],
    limitCount: 1,
  }).catch(() => []);
  void partList;

  const rpPre = await store.getDoc<ReservaPassageiroDoc>(
    'reserva_passageiros',
    payload.id_reserva_passageiro
  );
  if (!rpPre) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Vínculo passageiro-reserva não encontrado.'
    );
  }
  const partCandidates = await store.listDocs<Record<string, unknown>>(
    'participantes',
    {
      filters: [{ field: 'id_reserva', op: '==', value: rpPre.id_reserva }],
      limitCount: 100,
    }
  );
  const matchingPart = partCandidates.find(
    (p) => p.id_passageiro === rpPre.id_passageiro
  );

  await store.runTransaction(async (tx) => {
    const rp = await tx.getDoc<ReservaPassageiroDoc>(
      'reserva_passageiros',
      payload.id_reserva_passageiro
    );
    if (!rp || rp.status !== 'ATIVO') {
      throw new OdysseyServiceError(
        'RESERVA_INATIVA',
        'Passageiro não está ativo na reserva.'
      );
    }
    const reserva = await tx.getDoc<ReservaDoc>('reservas', rp.id_reserva);
    if (!reserva || ['CANCELADA', 'EXPIRADA'].includes(reserva.status_reserva)) {
      throw new OdysseyServiceError(
        'ESTADO_TERMINAL',
        'Reserva encerrada não permite troca de assento.'
      );
    }
    const novoAssento = await tx.getDoc<AssentoDoc>(
      'assentos',
      payload.id_novo_assento
    );
    if (!novoAssento || novoAssento.id_excursao !== rp.id_excursao) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        'Novo assento não pertence a esta excursão.'
      );
    }
    if (novoAssento.status_assento !== 'LIVRE') {
      throw new OdysseyServiceError(
        'ASSENTO_INDISPONIVEL',
        `O assento ${novoAssento.numero_assento} não está livre (${novoAssento.status_assento}).`
      );
    }
    const antigoAssento = rp.id_assento
      ? await tx.getDoc<AssentoDoc>('assentos', rp.id_assento)
      : null;

    const ts = store.serverTimestampValue();
    const novoStatusOcupacao: AssentoDoc['status_assento'] = ['CONFIRMADA', 'CONCLUIDA'].includes(
      reserva.status_reserva
    )
      ? 'CONFIRMADO'
      : 'PRE_RESERVADO';

    if (antigoAssento && antigoAssento.id !== novoAssento.id) {
      await tx.updateDoc('assentos', antigoAssento.id, {
        status_assento: 'LIVRE',
        id_reserva_atual: '',
        id_passageiro_atual: '',
        updatedAt: ts,
      });
    }

    await tx.updateDoc('assentos', novoAssento.id, {
      status_assento: novoStatusOcupacao,
      id_reserva_atual: reserva.id,
      id_passageiro_atual: rp.id_passageiro,
      updatedAt: ts,
    });

    await tx.updateDoc('reserva_passageiros', rp.id, {
      id_assento: novoAssento.id,
      numero_assento: novoAssento.numero_assento,
      ocupa_assento: true,
      crianca_colo: false,
      updatedAt: ts,
    });

    if (matchingPart) {
      await tx.updateDoc('participantes', String(matchingPart.id), {
        numero_assento: novoAssento.numero_assento,
        crianca_colo: false,
        updatedAt: ts,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'TROCAR_ASSENTO',
      aba_entidade: 'ASSENTOS',
      id_entidade: rp.id,
      motivo: cleanText(
        payload.motivo ||
          `Troca assento ${rp.numero_assento || 'sem'} -> ${novoAssento.numero_assento}`,
        300
      ),
      dados_antes: { id_assento: rp.id_assento, numero_assento: rp.numero_assento },
      dados_depois: {
        id_assento: novoAssento.id,
        numero_assento: novoAssento.numero_assento,
      },
    });
  });

  return detalharReserva(store, rpPre.id_reserva);
}

export async function realizarCheckin(
  store: OdysseyStore,
  payload: CheckinPassageiroPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'reservas:escrever');
  const rp = await store.getDoc<ReservaPassageiroDoc>(
    'reserva_passageiros',
    payload.id_reserva_passageiro
  );
  if (!rp) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Registro de passageiro na reserva não encontrado.'
    );
  }
  const realizado = payload.realizado !== false;
  const nowIso = store.nowIso();
  await store.updateDoc('reserva_passageiros', rp.id, {
    embarcou_ida: realizado,
    horario_embarque_ida: realizado ? nowIso : '',
    status_checkin: realizado ? 'EMBARCADO' : 'PENDENTE',
    updatedAt: store.serverTimestampValue(),
  });
  await appendAuditRecord(store, null, actor, {
    acao: realizado ? 'CHECKIN_EMBARQUE' : 'ESTORNAR_CHECKIN',
    aba_entidade: 'RESERVA_PASSAGEIROS',
    id_entidade: rp.id,
    motivo: `Passageiro ${rp.id_passageiro}`,
  });
  return { ok: true, id_reserva_passageiro: rp.id, checkin_realizado: realizado };
}

export async function gerarManifestoAnttDetalhado(
  store: OdysseyStore,
  id_excursao: string
): Promise<ManifestoAnttResponse> {
  const { user } = await requireAuthenticatedActor(store, 'reservas:ler');
  const canFullDoc =
    checkPermissionOnUser(user, 'passageiros:documento_completo') ||
    checkPermissionOnUser(user, 'clientes:documento_completo');

  const exc = await store.getDoc<ExcursaoDoc>('excursoes', id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }

  const [resPax, reservas, passageiros, sensiveis, embarques, pontos] =
    await Promise.all([
      store.listDocs<ReservaPassageiroDoc>('reserva_passageiros', {
        filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
        limitCount: 500,
      }),
      store.listDocs<ReservaDoc>('reservas', {
        filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
        limitCount: 500,
      }),
      store.listDocs<Record<string, unknown>>('passageiros', { limitCount: 500 }),
      canFullDoc
        ? store.listDocs<Record<string, unknown>>('passageiros_sensivel', {
            limitCount: 500,
          })
        : Promise.resolve([]),
      store.listDocs<Record<string, unknown>>('embarques', {
        filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
        limitCount: 100,
      }),
      store.listDocs<Record<string, unknown>>('pontos_embarque', { limitCount: 300 }),
    ]);

  const activeResIds = new Set(
    reservas
      .filter((r) => !['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(r.status_reserva))
      .map((r) => r.id)
  );
  const paxMap = new Map(passageiros.map((p) => [String(p.id), p]));
  const sensMap = new Map(sensiveis.map((s) => [String(s.id_passageiro), s]));
  const embMap = new Map(embarques.map((e) => [String(e.id), e]));
  const ptMap = new Map(pontos.map((p) => [String(p.id), p]));

  const lista = resPax
    .filter((rp) => rp.status === 'ATIVO' && activeResIds.has(rp.id_reserva))
    .map((rp) => {
      const p = paxMap.get(rp.id_passageiro) || {};
      const s = sensMap.get(rp.id_passageiro);
      const emb = rp.id_ponto_embarque ? embMap.get(rp.id_ponto_embarque) : undefined;
      const pt = emb ? ptMap.get(String(emb.id_ponto_embarque || '')) : undefined;
      const rawDoc = String(s?.documento_numero || '');
      const docDisplay = canFullDoc && rawDoc
        ? rawDoc
        : String(p.documento_mascarado || maskDocument(rawDoc) || 'NÃO INFORMADO');

      return {
        id_reserva_passageiro: rp.id,
        nome_completo: String(p.nome_completo || 'Passageiro'),
        documento_tipo: String(p.documento_tipo || 'CPF'),
        documento_numero: docDisplay,
        orgao_emissor: String(p.orgao_emissor || ''),
        data_nascimento: String(p.data_nascimento || ''),
        categoria_tarifa: rp.categoria_tarifa || 'ADULTO',
        ocupa_assento: rp.ocupa_assento !== false,
        numero_assento: rp.numero_assento ? String(rp.numero_assento) : 'COLO',
        ponto_embarque: String(pt?.nome_ponto || exc.local_embarque_principal || ''),
        horario_embarque: String(emb?.horario_previsto || exc.hora_saida || ''),
        checkin_realizado: Boolean(rp.embarcou_ida),
      };
    })
    .sort((a, b) => a.nome_completo.localeCompare(b.nome_completo, 'pt-BR'));

  return {
    excursao: {
      id: exc.id,
      codigo_excursao: exc.codigo_excursao,
      titulo: exc.titulo,
      destino: exc.destino,
      data_saida: exc.data_saida,
      data_retorno: exc.data_retorno || exc.data_saida,
      tipo_transporte: exc.tipo_transporte || '',
      capacidade_legal: exc.capacidade_legal_passageiros,
    },
    gerado_em: store.nowIso(),
    total_passageiros: lista.length,
    passageiros: lista,
  };
}

async function encerrarReservaComEstado(
  store: OdysseyStore,
  id_reserva: string,
  targetStatus: 'CANCELADA' | 'NO_SHOW' | 'EXPIRADA',
  options: {
    liberarAssentos: boolean;
    regra?: string;
    valorMultaReais?: number;
    motivo?: string;
  }
): Promise<Record<string, unknown>> {
  const { user, actor } = await requireAuthenticatedActor(store, 'reservas:cancelar');
  const canFinanceParcelas =
    checkPermissionOnUser(user, 'financeiro:ler') &&
    checkPermissionOnUser(user, 'financeiro:escrever');

  const [resPaxList, parcelasList, participantesList] = await Promise.all([
    store.listDocsAll<ReservaPassageiroDoc>('reserva_passageiros', {
      filters: [{ field: 'id_reserva', op: '==', value: id_reserva }],
    }),
    canFinanceParcelas
      ? store.listDocsAll<Record<string, unknown>>('parcelas', {
          filters: [{ field: 'id_origem', op: '==', value: id_reserva }],
        })
      : Promise.resolve([]),
    store.listDocsAll<Record<string, unknown>>('participantes', {
      filters: [{ field: 'id_reserva', op: '==', value: id_reserva }],
    }),
  ]);

  await store.runTransaction(async (tx) => {
    const res = await tx.getDoc<ReservaDoc>('reservas', id_reserva);
    if (!res) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Reserva não encontrada.');
    }
    if (['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(res.status_reserva)) {
      throw new OdysseyServiceError(
        'ESTADO_TERMINAL',
        `A reserva ${res.codigo_reserva} já está encerrada (${res.status_reserva}).`
      );
    }
    const exc = await tx.getDoc<ExcursaoDoc>('excursoes', res.id_excursao);

    const freshRps: ReservaPassageiroDoc[] = [];
    for (const rp of resPaxList) {
      const f = await tx.getDoc<ReservaPassageiroDoc>('reserva_passageiros', rp.id);
      if (f) freshRps.push(f);
    }

    const seatMap = new Map<string, AssentoDoc>();
    if (options.liberarAssentos) {
      for (const rp of freshRps) {
        if (rp.id_assento) {
          const s = await tx.getDoc<AssentoDoc>('assentos', rp.id_assento);
          if (s) seatMap.set(s.id, s);
        }
      }
    }

    const multaCent = Math.min(
      res.valor_liquido_centavos,
      Math.max(0, toCentavos(options.valorMultaReais ?? 0))
    );
    const pagoNaDataDoEncerramento = Math.max(0, Number(res.valor_pago_centavos || 0));
    const devolucaoPendenteCent = Math.max(0, pagoNaDataDoEncerramento - multaCent);
    const multaPendenteCent = Math.max(0, multaCent - pagoNaDataDoEncerramento);
    const statusFinanceiro =
      devolucaoPendenteCent > 0
        ? 'DEVOLUCAO_PENDENTE'
        : multaPendenteCent > 0
          ? pagoNaDataDoEncerramento > 0 ? 'PARCIAL' : 'PENDENTE'
          : 'QUITADA';

    const ts = store.serverTimestampValue();
    await tx.updateDoc('reservas', res.id, {
      status_reserva: targetStatus,
      regra_cancelamento_aplicada: cleanText(options.regra, 80),
      valor_multa_retida_centavos: multaCent,
      valor_devolucao_pendente_centavos: devolucaoPendenteCent,
      motivo_cancelamento: cleanText(options.motivo, 300),
      saldo_pendente_centavos: multaPendenteCent,
      status_financeiro: statusFinanceiro,
      updatedAt: ts,
    });

    let freedSeats = 0;
    for (const rp of freshRps) {
      await tx.updateDoc('reserva_passageiros', rp.id, {
        status: targetStatus === 'NO_SHOW' ? 'NO_SHOW' : 'CANCELADO',
        updatedAt: ts,
      });
      if (options.liberarAssentos && rp.id_assento) {
        const s = seatMap.get(rp.id_assento);
        if (s && s.id_reserva_atual === res.id) {
          await tx.updateDoc('assentos', s.id, {
            status_assento: 'LIVRE',
            id_reserva_atual: '',
            id_passageiro_atual: '',
            updatedAt: ts,
          });
          freedSeats++;
        }
      }
    }

    for (const part of participantesList) {
      await tx.updateDoc('participantes', String(part.id), {
        status_participacao: targetStatus,
        updatedAt: ts,
      });
    }

    if (canFinanceParcelas) {
      for (const prc of parcelasList) {
        if (
          prc.status_parcela === 'PENDENTE' ||
          prc.status_parcela === 'ATRASADA'
        ) {
          await tx.updateDoc('parcelas', String(prc.id), {
            status_parcela: 'CANCELADA',
            updatedAt: ts,
          });
        }
      }
    }

    if (exc) {
      const releasedLegalCount = freshRps.filter((rp) => rp.status === 'ATIVO' && rp.conta_capacidade_legal !== false).length;
      const excursionPatch: Record<string, unknown> = { updatedAt: ts };
      if (freedSeats > 0) excursionPatch.assentos_reservados_count = Math.max(0, Number(exc.assentos_reservados_count || 0) - freedSeats);
      if (Number.isSafeInteger(Number(exc.passageiros_capacidade_legal_reservados))) {
        excursionPatch.passageiros_capacidade_legal_reservados = Math.max(0, Number(exc.passageiros_capacidade_legal_reservados) - releasedLegalCount);
      }
      if (Array.isArray(exc.passageiros_reservados_ids)) {
        const releasedIds = new Set(freshRps.filter((rp) => rp.status === 'ATIVO').map((rp) => rp.id_passageiro));
        excursionPatch.passageiros_reservados_ids = exc.passageiros_reservados_ids.filter((id) => !releasedIds.has(id));
      }
      if (Object.keys(excursionPatch).length > 1) {
        excursionPatch.revision_reservas = Number(exc.revision_reservas || 0) + 1;
        await tx.updateDoc('excursoes', exc.id, excursionPatch);
      }
    }

    await appendAuditRecord(store, tx, actor, {
      acao: `RESERVA_${targetStatus}`,
      aba_entidade: 'RESERVAS',
      id_entidade: res.id,
      motivo: cleanText(options.motivo || targetStatus, 300),
      dados_antes: { status_reserva: res.status_reserva },
      dados_depois: {
        status_reserva: targetStatus,
        valor_multa_retida_centavos: multaCent,
      },
    });
  });

  return detalharReserva(store, id_reserva);
}

export async function cancelarReserva(
  store: OdysseyStore,
  payload: CancelarReservaPayload
): Promise<Record<string, unknown>> {
  return encerrarReservaComEstado(store, payload.id_reserva, 'CANCELADA', {
    liberarAssentos: true,
    regra: payload.regra_cancelamento_aplicada,
    valorMultaReais: payload.valor_multa_retida,
    motivo: payload.motivo_cancelamento || 'Cancelamento de reserva',
  });
}

export async function marcarNoShow(
  store: OdysseyStore,
  payload: MarcarNoShowPayload
): Promise<Record<string, unknown>> {
  return encerrarReservaComEstado(store, payload.id_reserva, 'NO_SHOW', {
    liberarAssentos: payload.liberar_assento !== false,
    regra: payload.regra_cancelamento_aplicada || 'NO_SHOW',
    valorMultaReais: payload.valor_multa_retida,
    motivo: payload.motivo_cancelamento || 'No-show registrado no embarque',
  });
}

export async function expirarPreReservasVencidas(
  store: OdysseyStore
): Promise<Record<string, unknown>> {
  await requireAuthenticatedActor(store, 'reservas:escrever');
  const reservas = await store.listDocsAll<ReservaDoc>('reservas');
  const nowIso = store.nowIso();
  const vencidas = reservas.filter(
    (r) =>
      ['PRE_RESERVADA', 'PRE_RESERVA', 'AGUARDANDO_SINAL'].includes(
        r.status_reserva
      ) &&
      Number(r.valor_pago_centavos || 0) === 0 &&
      Boolean(r.expira_em && r.expira_em < nowIso)
  );

  let expiradas = 0;
  for (const r of vencidas) {
    try {
      await encerrarReservaComEstado(store, r.id, 'EXPIRADA', {
        liberarAssentos: true,
        motivo: 'Pré-reserva expirada automaticamente após o prazo configurado.',
      });
      expiradas++;
    } catch {
      // Ignora caso já encerrada concorrentemente
    }
  }
  return { ok: true, expiradas };
}

export async function listarListaEspera(
  store: OdysseyStore,
  id_excursao?: string
): Promise<Array<Record<string, unknown>>> {
  await requireAuthenticatedActor(store, 'reservas:ler');
  const [itens, clientes] = await Promise.all([
    store.listDocs<ListaEsperaDoc>('lista_espera', {
      ...(id_excursao
        ? { filters: [{ field: 'id_excursao', op: '==', value: id_excursao }] }
        : {}),
      limitCount: 300,
    }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 500 }),
  ]);
  const cliMap = new Map(clientes.map((c) => [String(c.id), c]));
  return itens
    .map((item) => {
      const cli = cliMap.get(item.id_cliente);
      return {
        ...item,
        cliente_nome: String(cli?.nome_completo || 'Cliente'),
        cliente_whatsapp: String(cli?.telefone_whatsapp || ''),
      };
    })
    .sort((a, b) => Number(a.prioridade || 1) - Number(b.prioridade || 1));
}

export async function adicionarListaEspera(
  store: OdysseyStore,
  payload: AdicionarListaEsperaPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'reservas:escrever');
  const existing = await store.listDocs<ListaEsperaDoc>('lista_espera', {
    filters: [{ field: 'id_excursao', op: '==', value: payload.id_excursao }],
    limitCount: 200,
  });
  const id = generateId('esp');
  const ts = store.serverTimestampValue();
  const docData: ListaEsperaDoc = {
    id,
    id_excursao: payload.id_excursao,
    id_cliente: payload.id_cliente,
    qtd_vagas_desejadas: Math.max(
      1,
      Math.trunc(Number(payload.qtd_vagas_desejadas ?? 1))
    ),
    prioridade: existing.length + 1,
    observacoes: cleanText(payload.observacoes, 500),
    status: 'AGUARDANDO',
  };
  await store.setDoc('lista_espera', id, {
    ...docData,
    createdAt: ts,
    updatedAt: ts,
  });
  await appendAuditRecord(store, null, actor, {
    acao: 'ADICIONAR_LISTA_ESPERA',
    aba_entidade: 'LISTA_ESPERA',
    id_entidade: id,
    motivo: `${payload.id_excursao} (${docData.qtd_vagas_desejadas} vagas)`,
  });
  return { item: docData };
}

export async function atualizarListaEspera(
  store: OdysseyStore,
  payload: AtualizarListaEsperaPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'reservas:escrever');
  const existing = await store.getDoc<ListaEsperaDoc>(
    'lista_espera',
    payload.id_lista_espera
  );
  if (!existing) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Registro na lista de espera não encontrado.'
    );
  }
  const nextStatus = payload.notificar
    ? 'NOTIFICADO'
    : payload.status || existing.status;
  const patch = {
    status: nextStatus,
    data_notificacao_vaga:
      payload.notificar
        ? store.nowIso()
        : payload.data_notificacao_vaga ?? existing.data_notificacao_vaga ?? '',
    expira_oferta_em: payload.expira_oferta_em ?? existing.expira_oferta_em ?? '',
    id_reserva_convertida:
      payload.id_reserva_convertida ?? existing.id_reserva_convertida ?? '',
    observacoes:
      payload.observacoes !== undefined
        ? cleanText(payload.observacoes, 500)
        : existing.observacoes || '',
    updatedAt: store.serverTimestampValue(),
  };
  await store.updateDoc('lista_espera', existing.id, patch);
  await appendAuditRecord(store, null, actor, {
    acao: 'ATUALIZAR_LISTA_ESPERA',
    aba_entidade: 'LISTA_ESPERA',
    id_entidade: existing.id,
    motivo: `Status: ${nextStatus}`,
  });
  return { item: { ...existing, ...patch } };
}
