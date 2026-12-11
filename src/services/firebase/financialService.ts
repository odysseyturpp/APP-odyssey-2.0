import {
  fromCentavos,
  roundPercent,
  toCentavos,
} from '../../lib/odyssey/money';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  buildPainelFinanceiroExcursaoData,
  computeOcupacaoLive,
  type AssentoDoc,
  type ExcursaoDoc,
} from './excursionsService';
import { cleanText, generateId } from './helpers';
import { OdysseyServiceError, type OdysseyStore } from './storeAdapter';
import type {
  AlocarPagamentoPayload,
  CancelarPagamentoPayload,
  ConfirmarPagamentoPayload,
  EstornarPagamentoPayload,
  FinanceiroVisaoGeralResponse,
  GerarParcelasPayload,
  LancamentoFinanceiroRegistro,
  LiquidarLancamentoFinanceiroPayload,
  LiquidarOperadoraPayload,
  PagarDespesaPayload,
  PainelFinanceiroExcursaoResponse,
  RegistrarPagamentoPayload,
  SalvarDespesaPayload,
  SalvarLancamentoFinanceiroPayload,
} from '../../types/odyssey';

interface ReservaDoc {
  id: string;
  codigo_reserva: string;
  id_excursao: string;
  id_cliente_titular: string;
  valor_liquido_centavos: number;
  valor_pago_centavos: number;
  saldo_pendente_centavos: number;
  valor_multa_retida_centavos?: number;
  valor_devolucao_pendente_centavos?: number;
  status_reserva: string;
  status_financeiro: string;
}

interface ParcelaDoc {
  id: string;
  id_origem: string;
  tipo_origem: 'RESERVA' | 'VENDA_INTERMEDIADA';
  id_cliente?: string;
  numero_parcela: number;
  tipo_parcela?: string;
  valor_parcela_centavos: number;
  valor_pago_centavos: number;
  data_vencimento: string;
  status_parcela: string;
  observacoes?: string;
  updatedAt?: string;
}

interface PagamentoDoc {
  id: string;
  id_origem: string;
  tipo_origem: 'RESERVA' | 'VENDA_INTERMEDIADA';
  id_cliente?: string;
  id_excursao?: string;
  valor_centavos: number;
  taxa_operadora_centavos?: number;
  valor_liquido_centavos?: number;
  valor_estornado_centavos?: number;
  qtd_parcelas_maquininha?: number;
  situacao_liquidacao?: string;
  data_prevista_liquidacao?: string;
  data_liquidacao_efetiva?: string;
  forma_pagamento?: string;
  status_pagamento: string;
  data_pagamento?: string;
  referencia_externa?: string;
  observacoes?: string;
  chave_idempotencia?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface AlocacaoDoc {
  id: string;
  id_pagamento: string;
  id_parcela: string;
  valor_alocado_centavos: number;
  valor_estornado_centavos?: number;
  observacoes?: string;
  updatedAt?: string;
}

interface EstornoDoc {
  id: string;
  id_pagamento: string;
  valor_estornado_centavos: number;
  motivo: string;
  forma_devolucao?: string;
  chave_idempotencia?: string;
  data_estorno?: string;
  createdAt?: string;
}

interface DespesaDoc {
  id: string;
  id_excursao?: string;
  id_fornecedor?: string;
  id_custo_planejado?: string;
  id_categoria?: string;
  tipo_custo?: string;
  categoria: string;
  descricao: string;
  fornecedor_avulso_nome?: string;
  numero_documento_fiscal?: string;
  data_contratacao?: string;
  data_competencia?: string;
  valor_previsto_centavos?: number;
  valor_real_centavos: number;
  valor_pago_centavos: number;
  status_pagamento: string;
  data_vencimento?: string;
  observacoes?: string;
  createdAt?: string;
  updatedAt?: string;
}

interface LancamentoDoc {
  id: string;
  tipo: 'RECEBER' | 'PAGAR';
  origem: string;
  id_origem?: string;
  id_excursao?: string;
  id_cliente?: string;
  id_fornecedor?: string;
  categoria?: string;
  descricao: string;
  valor_centavos: number;
  valor_liquidado_centavos: number;
  data_competencia?: string;
  data_vencimento?: string;
  data_liquidacao?: string;
  forma_pagamento?: string;
  comprovante_referencia?: string;
  observacoes?: string;
  status: string;
  createdAt?: string;
  updatedAt?: string;
}

function deterministicOperationId(prefix: string, key: string): string {
  let hash = 14695981039346656037n;
  for (const byte of new TextEncoder().encode(key)) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 1099511628211n);
  }
  return `${prefix}_${hash.toString(16)}`;
}

function deriveParcelaStatus(
  valorParcelaCent: number,
  valorPagoCent: number,
  vencimento?: string
): 'PENDENTE' | 'PARCIAL' | 'PAGA' | 'ATRASADA' {
  if (valorPagoCent >= valorParcelaCent && valorParcelaCent >= 0) {
    return 'PAGA';
  }
  if (valorPagoCent > 0) {
    return 'PARCIAL';
  }
  const today = new Date().toISOString().slice(0, 10);
  if (vencimento && vencimento < today) {
    return 'ATRASADA';
  }
  return 'PENDENTE';
}

export async function painelFinanceiroExcursao(
  store: OdysseyStore,
  id_excursao: string
): Promise<PainelFinanceiroExcursaoResponse> {
  await requireAuthenticatedActor(store, 'financeiro:ler');
  const exc = await store.getDoc<ExcursaoDoc>('excursoes', id_excursao);
  if (!exc) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Excursão não encontrada.');
  }
  const [assentos, reservas, resPax, custos, despesas] = await Promise.all([
    store.listDocs<AssentoDoc>('assentos', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 300,
    }),
    store.listDocs<ReservaDoc>('reservas', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 500,
    }),
    store.listDocs<Record<string, unknown>>('reserva_passageiros', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 1000,
    }),
    store.listDocs<Record<string, unknown>>('custos', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 200,
    }),
    store.listDocs<DespesaDoc>('despesas', {
      filters: [{ field: 'id_excursao', op: '==', value: id_excursao }],
      limitCount: 300,
    }),
  ]);
  const ocupacao = computeOcupacaoLive(
    exc,
    assentos,
    reservas as never,
    resPax as never
  );
  return buildPainelFinanceiroExcursaoData(
    store,
    exc,
    ocupacao,
    custos as never,
    despesas as never,
    reservas as never
  );
}

export async function gerarParcelas(
  store: OdysseyStore,
  payload: GerarParcelasPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  if (!payload.id_reserva || !Array.isArray(payload.parcelas) || payload.parcelas.length === 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe a reserva e ao menos uma parcela.'
    );
  }

  const existingParcelas = await store.listDocs<ParcelaDoc>('parcelas', {
    filters: [{ field: 'id_origem', op: '==', value: payload.id_reserva }],
    limitCount: 120,
  });

  const novas = await store.runTransaction(async (tx) => {
    const res = await tx.getDoc<ReservaDoc>('reservas', payload.id_reserva);
    if (!res) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Reserva não encontrada.');
    }

    let somaNovasCent = 0;
    const prepared = payload.parcelas.map((p, idx) => {
      const cent = toCentavos(p.valor_previsto);
      if (cent <= 0) {
        throw new OdysseyServiceError(
          'VALIDACAO_VALOR',
          'Cada parcela deve ter valor maior que zero.'
        );
      }
      somaNovasCent += cent;
      return {
        id: generateId('prc'),
        numero_parcela: idx + 1,
        tipo_parcela: cleanText(p.tipo_parcela || 'PARCELA', 40),
        valor_parcela_centavos: cent,
        data_vencimento: cleanText(p.data_vencimento, 24),
        observacoes: cleanText(p.observacoes, 500),
      };
    });

    const freshExisting: ParcelaDoc[] = [];
    for (const p of existingParcelas) {
      const f = await tx.getDoc<ParcelaDoc>('parcelas', p.id);
      if (f) freshExisting.push(f);
    }

    const totalJaPago = freshExisting.reduce(
      (s, p) => s + Number(p.valor_pago_centavos || 0),
      0
    );
    const saldoRestante = Math.max(0, res.valor_liquido_centavos - totalJaPago);
    if (Math.abs(somaNovasCent - saldoRestante) > 1) {
      throw new OdysseyServiceError(
        'SOMA_PARCELAS_DIVERGENTE',
        `A soma das novas parcelas (${fromCentavos(somaNovasCent).toFixed(2)}) deve corresponder ao saldo aberto da reserva (${fromCentavos(saldoRestante).toFixed(2)}).`
      );
    }

    const ts = store.serverTimestampValue();
    if (payload.renegociar_abertas) {
      for (const old of freshExisting) {
        if (old.status_parcela === 'PENDENTE' || old.status_parcela === 'ATRASADA') {
          await tx.updateDoc('parcelas', old.id, {
            status_parcela: 'CANCELADA',
            updatedAt: ts,
          });
        }
      }
    }

    const maxNum = freshExisting.reduce(
      (m, p) => Math.max(m, Number(p.numero_parcela || 0)),
      0
    );

    const created: ParcelaDoc[] = [];
    for (let i = 0; i < prepared.length; i++) {
      const item = prepared[i];
      const docData: ParcelaDoc = {
        id: item.id,
        id_origem: res.id,
        tipo_origem: 'RESERVA',
        id_cliente: res.id_cliente_titular,
        numero_parcela: (payload.renegociar_abertas ? maxNum : 0) + i + 1,
        tipo_parcela: item.tipo_parcela,
        valor_parcela_centavos: item.valor_parcela_centavos,
        valor_pago_centavos: 0,
        data_vencimento: item.data_vencimento,
        status_parcela: 'PENDENTE',
        observacoes: item.observacoes,
      };
      await tx.setDoc('parcelas', item.id, { ...docData, updatedAt: ts });
      created.push(docData);
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'GERAR_PARCELAS',
      aba_entidade: 'PARCELAS',
      id_entidade: res.id,
      motivo: `${created.length} parcelas geradas`,
    });

    return created;
  });

  return { ok: true, parcelas: novas };
}

export async function registrarPagamento(
  store: OdysseyStore,
  payload: RegistrarPagamentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');

  if (!payload.id_reserva) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe a reserva para registrar o pagamento.'
    );
  }
  const valorBrutoCent = toCentavos(payload.valor_recebido_bruto);
  if (valorBrutoCent <= 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_VALOR',
      'O valor do pagamento deve ser maior que zero.'
    );
  }
  const taxaCent = Math.max(0, toCentavos(payload.taxa_operadora_valor ?? 0));
  if (taxaCent > valorBrutoCent) {
    throw new OdysseyServiceError(
      'VALIDACAO_TAXA',
      'A taxa da operadora não pode superar o valor bruto recebido.'
    );
  }
  const valorLiquidoCent = valorBrutoCent - taxaCent;

  // Idempotência pela chave_idempotencia
  if (payload.chave_idempotencia) {
    const dup = await store.listDocs<PagamentoDoc>('pagamentos', {
      filters: [
        { field: 'chave_idempotencia', op: '==', value: payload.chave_idempotencia },
      ],
      limitCount: 2,
    });
    if (dup[0]) {
      if (
        dup[0].id_origem !== payload.id_reserva ||
        dup[0].valor_centavos !== valorBrutoCent ||
        dup[0].taxa_operadora_centavos !== taxaCent
      ) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      return { idempotente: true, pagamento: dup[0] };
    }
  }

  const [parcelasExistentes, assentosReserva, receitasReserva] = await Promise.all([
    store.listDocs<ParcelaDoc>('parcelas', {
      filters: [{ field: 'id_origem', op: '==', value: payload.id_reserva }],
      limitCount: 120,
    }),
    store.listDocs<AssentoDoc>('assentos', {
      filters: [{ field: 'id_reserva_atual', op: '==', value: payload.id_reserva }],
      limitCount: 100,
    }),
    store.listDocs<Record<string, unknown>>('receitas', {
      filters: [{ field: 'id_origem', op: '==', value: payload.id_reserva }],
      limitCount: 10,
    }),
  ]);

  const pagId = payload.chave_idempotencia
    ? deterministicOperationId('pag', payload.chave_idempotencia)
    : generateId('pag');
  const statusPg = payload.status || 'CONFIRMADO';
  let duplicatePayment: PagamentoDoc | null = null;

  await store.runTransaction(async (tx) => {
    // O ID determinístico é lido dentro da transação: duas requisições
    // concorrentes com a mesma chave não conseguem aplicar o pagamento duas vezes.
    const previousPayment = await tx.getDoc<PagamentoDoc>('pagamentos', pagId);
    if (previousPayment) {
      if (
        previousPayment.id_origem !== payload.id_reserva ||
        previousPayment.valor_centavos !== valorBrutoCent ||
        previousPayment.taxa_operadora_centavos !== taxaCent
      ) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      duplicatePayment = previousPayment;
      return;
    }
    const res = await tx.getDoc<ReservaDoc>('reservas', payload.id_reserva);
    if (!res) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Reserva não encontrada.');
    }
    const reservaEmEncerramento = ['CANCELADA', 'NO_SHOW'].includes(res.status_reserva);
    if (
      res.status_reserva === 'EXPIRADA' ||
      (reservaEmEncerramento &&
        (Number(res.saldo_pendente_centavos || 0) <= 0 ||
          Number(res.valor_devolucao_pendente_centavos || 0) > 0))
    ) {
      throw new OdysseyServiceError(
        'ESTADO_TERMINAL',
        'A reserva encerrada não possui multa pendente para recebimento.'
      );
    }

    const freshParcelas: ParcelaDoc[] = [];
    for (const p of parcelasExistentes) {
      const f = await tx.getDoc<ParcelaDoc>('parcelas', p.id);
      if (f) freshParcelas.push(f);
    }

    const freshAssentos: AssentoDoc[] = [];
    for (const a of assentosReserva) {
      const f = await tx.getDoc<AssentoDoc>('assentos', a.id);
      if (f) freshAssentos.push(f);
    }

    const freshReceita = receitasReserva[0]
      ? await tx.getDoc<Record<string, unknown>>(
          'receitas',
          String(receitasReserva[0].id)
        )
      : null;

    if (valorBrutoCent > res.saldo_pendente_centavos) {
      throw new OdysseyServiceError(
        'PAGAMENTO_EXCEDE_SALDO',
        `O pagamento (${fromCentavos(valorBrutoCent).toFixed(2)}) excede o saldo pendente da reserva (${fromCentavos(res.saldo_pendente_centavos).toFixed(2)}).`
      );
    }

    const ts = store.serverTimestampValue();
    const nowIso = store.nowIso();
    const dataPag = cleanText(payload.data_pagamento || nowIso.slice(0, 10), 40);
    const sitLiq = payload.situacao_liquidacao || 'LIQUIDADO';

    const pgDoc: PagamentoDoc = {
      id: pagId,
      id_origem: res.id,
      tipo_origem: 'RESERVA',
      id_cliente: res.id_cliente_titular,
      id_excursao: res.id_excursao,
      valor_centavos: valorBrutoCent,
      taxa_operadora_centavos: taxaCent,
      valor_liquido_centavos: valorLiquidoCent,
      qtd_parcelas_maquininha: Math.max(
        1,
        Math.trunc(Number(payload.qtd_parcelas_maquininha ?? 1))
      ),
      situacao_liquidacao: sitLiq,
      data_prevista_liquidacao: cleanText(payload.data_prevista_liquidacao, 40),
      data_liquidacao_efetiva: sitLiq === 'LIQUIDADO' ? dataPag : '',
      forma_pagamento: cleanText(payload.forma_pagamento || 'PIX', 60),
      status_pagamento: statusPg,
      data_pagamento: dataPag,
      referencia_externa: cleanText(payload.referencia_externa_transacao, 120),
      observacoes: cleanText(payload.comprovante_drive_file_id, 500),
      chave_idempotencia: cleanText(payload.chave_idempotencia, 160),
    };

    await tx.setDoc('pagamentos', pagId, {
      ...pgDoc,
      createdAt: ts,
      updatedAt: ts,
    });

    if (statusPg === 'CONFIRMADO') {
      // Alocação automática FIFO ou manual nas parcelas
      const allocTargets: Array<{ parcela: ParcelaDoc; cent: number; obs: string }> =
        [];
      if (Array.isArray(payload.alocacoes) && payload.alocacoes.length > 0) {
        let sumAloc = 0;
        for (const al of payload.alocacoes) {
          const p = freshParcelas.find((item) => item.id === al.id_parcela);
          if (!p) {
            throw new OdysseyServiceError(
              'NAO_ENCONTRADO',
              `Parcela ${al.id_parcela} não pertence a esta reserva.`
            );
          }
          const c = toCentavos(al.valor);
          sumAloc += c;
          allocTargets.push({
            parcela: p,
            cent: c,
            obs: cleanText(al.observacoes, 300),
          });
        }
        if (sumAloc > valorBrutoCent) {
          throw new OdysseyServiceError(
            'ALOCACAO_INVALIDA',
            'A soma das alocações excede o valor do pagamento.'
          );
        }
      } else if (payload.alocar_automaticamente !== false) {
        let remaining = valorBrutoCent;
        const ordered = freshParcelas
          .filter(
            (p) =>
              p.status_parcela !== 'CANCELADA' &&
              p.status_parcela !== 'PAGA' &&
              p.valor_parcela_centavos > p.valor_pago_centavos
          )
          .sort((a, b) => a.numero_parcela - b.numero_parcela);

        for (const p of ordered) {
          if (remaining <= 0) break;
          const open = Math.max(
            0,
            p.valor_parcela_centavos - (p.valor_pago_centavos || 0)
          );
          const apply = Math.min(remaining, open);
          if (apply > 0) {
            allocTargets.push({
              parcela: p,
              cent: apply,
              obs: 'Alocação automática FIFO',
            });
            remaining -= apply;
          }
        }
      }

      for (const target of allocTargets) {
        const alocId = generateId('alc');
        const nextPagoParcela =
          (target.parcela.valor_pago_centavos || 0) + target.cent;
        const nextStatusParcela = deriveParcelaStatus(
          target.parcela.valor_parcela_centavos,
          nextPagoParcela,
          target.parcela.data_vencimento
        );

        await tx.setDoc('alocacoes_pagamento', alocId, {
          id: alocId,
          id_pagamento: pagId,
          id_parcela: target.parcela.id,
          valor_alocado_centavos: target.cent,
          valor_estornado_centavos: 0,
          observacoes: target.obs,
          updatedAt: ts,
        });

        await tx.updateDoc('parcelas', target.parcela.id, {
          valor_pago_centavos: nextPagoParcela,
          status_parcela: nextStatusParcela,
          updatedAt: ts,
        });
      }

      const nextPagoReserva = (res.valor_pago_centavos || 0) + valorBrutoCent;
      const baseObrigacaoReserva = reservaEmEncerramento
        ? Number(res.valor_multa_retida_centavos || 0)
        : res.valor_liquido_centavos;
      const nextSaldoReserva = Math.max(
        0,
        baseObrigacaoReserva - nextPagoReserva
      );
      const nextStatusFin =
        nextSaldoReserva === 0
          ? 'QUITADA'
          : nextPagoReserva > 0
            ? 'PARCIAL'
            : 'PENDENTE';
      const nextStatusRes = ['PRE_RESERVADA', 'PRE_RESERVA', 'AGUARDANDO_SINAL'].includes(
        res.status_reserva
      )
        ? 'CONFIRMADA'
        : res.status_reserva;

      await tx.updateDoc('reservas', res.id, {
        valor_pago_centavos: nextPagoReserva,
        saldo_pendente_centavos: nextSaldoReserva,
        status_financeiro: nextStatusFin,
        status_reserva: nextStatusRes,
        updatedAt: ts,
      });

      if (nextStatusRes === 'CONFIRMADA') {
        for (const s of freshAssentos) {
          if (s.status_assento === 'PRE_RESERVADO') {
            await tx.updateDoc('assentos', s.id, {
              status_assento: 'CONFIRMADO',
              updatedAt: ts,
            });
          }
        }
      }

      if (freshReceita) {
        const nextRecRecebido =
          Number(freshReceita.valor_recebido_centavos || 0) + valorBrutoCent;
        await tx.updateDoc('receitas', String(freshReceita.id), {
          valor_recebido_centavos: nextRecRecebido,
          status:
            nextRecRecebido >= Number(freshReceita.valor_centavos || 0)
              ? 'RECEBIDA'
              : 'PARCIAL',
          updatedAt: ts,
        });
      }

      const fcId = generateId('fcx');
      await tx.setDoc('fluxo_caixa', fcId, {
        id: fcId,
        tipo: 'ENTRADA',
        origem: 'PAGAMENTO_RESERVA',
        id_origem: pagId,
        id_excursao: res.id_excursao,
        id_categoria: 'cat_rec_excursoes',
        descricao: `Recebimento reserva ${res.codigo_reserva} (${pgDoc.forma_pagamento})`,
        valor_centavos: sitLiq === 'LIQUIDADO' ? valorLiquidoCent : valorBrutoCent,
        forma_pagamento: pgDoc.forma_pagamento,
        data_movimento: dataPag,
        status: sitLiq,
        createdAt: ts,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'REGISTRAR_PAGAMENTO',
      aba_entidade: 'PAGAMENTOS',
      id_entidade: pagId,
      motivo: `Reserva ${res.codigo_reserva} - ${fromCentavos(valorBrutoCent).toFixed(2)}`,
      dados_depois: pgDoc,
    });
  });

  if (duplicatePayment) {
    return { idempotente: true, pagamento: duplicatePayment };
  }
  const saved = await store.getDoc<PagamentoDoc>('pagamentos', pagId);
  return { idempotente: false, pagamento: saved };
}

export async function confirmarPagamentoPendente(
  store: OdysseyStore,
  payload: ConfirmarPagamentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  const pg = await store.getDoc<PagamentoDoc>('pagamentos', payload.id_pagamento);
  if (!pg) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pagamento não encontrado.');
  }
  if (pg.status_pagamento === 'CONFIRMADO') {
    return { pagamento: pg };
  }
  if (pg.status_pagamento === 'CANCELADO' || pg.status_pagamento === 'ESTORNADO') {
    throw new OdysseyServiceError(
      'ESTADO_TERMINAL',
      'Pagamento cancelado ou estornado não pode ser confirmado.'
    );
  }

  const [parcelas, assentos] = await Promise.all([
    store.listDocs<ParcelaDoc>('parcelas', {
      filters: [{ field: 'id_origem', op: '==', value: pg.id_origem }],
      limitCount: 120,
    }),
    store.listDocs<AssentoDoc>('assentos', {
      filters: [{ field: 'id_reserva_atual', op: '==', value: pg.id_origem }],
      limitCount: 100,
    }),
  ]);

  await store.runTransaction(async (tx) => {
    const freshPg = await tx.getDoc<PagamentoDoc>('pagamentos', pg.id);
    const res = await tx.getDoc<ReservaDoc>('reservas', pg.id_origem);
    if (!freshPg || !res) {
      throw new OdysseyServiceError(
        'NAO_ENCONTRADO',
        'Pagamento ou reserva não encontrada.'
      );
    }

    const freshParcelas: ParcelaDoc[] = [];
    for (const p of parcelas) {
      const f = await tx.getDoc<ParcelaDoc>('parcelas', p.id);
      if (f) freshParcelas.push(f);
    }
    const freshAssentos: AssentoDoc[] = [];
    for (const a of assentos) {
      const f = await tx.getDoc<AssentoDoc>('assentos', a.id);
      if (f) freshAssentos.push(f);
    }

    const ts = store.serverTimestampValue();
    const sitLiq =
      payload.situacao_liquidacao || freshPg.situacao_liquidacao || 'LIQUIDADO';

    await tx.updateDoc('pagamentos', freshPg.id, {
      status_pagamento: 'CONFIRMADO',
      situacao_liquidacao: sitLiq,
      data_liquidacao_efetiva:
        sitLiq === 'LIQUIDADO' ? store.nowIso().slice(0, 10) : '',
      updatedAt: ts,
    });

    if (payload.alocar_automaticamente !== false) {
      let remaining = freshPg.valor_centavos;
      const ordered = freshParcelas
        .filter((p) => p.status_parcela !== 'CANCELADA' && p.status_parcela !== 'PAGA')
        .sort((a, b) => a.numero_parcela - b.numero_parcela);
      for (const p of ordered) {
        if (remaining <= 0) break;
        const open = Math.max(0, p.valor_parcela_centavos - (p.valor_pago_centavos || 0));
        const apply = Math.min(remaining, open);
        if (apply > 0) {
          const alocId = generateId('alc');
          const nextPago = (p.valor_pago_centavos || 0) + apply;
          await tx.setDoc('alocacoes_pagamento', alocId, {
            id: alocId,
            id_pagamento: freshPg.id,
            id_parcela: p.id,
            valor_alocado_centavos: apply,
            valor_estornado_centavos: 0,
            observacoes: 'Confirmação de pagamento pendente',
            updatedAt: ts,
          });
          await tx.updateDoc('parcelas', p.id, {
            valor_pago_centavos: nextPago,
            status_parcela: deriveParcelaStatus(
              p.valor_parcela_centavos,
              nextPago,
              p.data_vencimento
            ),
            updatedAt: ts,
          });
          remaining -= apply;
        }
      }
    }

    const nextPagoRes = (res.valor_pago_centavos || 0) + freshPg.valor_centavos;
    const nextSaldoRes = Math.max(0, res.valor_liquido_centavos - nextPagoRes);
    const nextStatusRes = ['PRE_RESERVADA', 'PRE_RESERVA', 'AGUARDANDO_SINAL'].includes(
      res.status_reserva
    )
      ? 'CONFIRMADA'
      : res.status_reserva;

    await tx.updateDoc('reservas', res.id, {
      valor_pago_centavos: nextPagoRes,
      saldo_pendente_centavos: nextSaldoRes,
      status_financeiro: nextSaldoRes === 0 ? 'QUITADA' : 'PARCIAL',
      status_reserva: nextStatusRes,
      updatedAt: ts,
    });

    if (nextStatusRes === 'CONFIRMADA') {
      for (const s of freshAssentos) {
        if (s.status_assento === 'PRE_RESERVADO') {
          await tx.updateDoc('assentos', s.id, {
            status_assento: 'CONFIRMADO',
            updatedAt: ts,
          });
        }
      }
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'CONFIRMAR_PAGAMENTO',
      aba_entidade: 'PAGAMENTOS',
      id_entidade: freshPg.id,
      motivo: cleanText(payload.motivo || 'Conferência confirmada', 300),
    });
  });

  return { pagamento: await store.getDoc('pagamentos', pg.id) };
}

export async function cancelarPagamento(
  store: OdysseyStore,
  payload: CancelarPagamentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  const pg = await store.getDoc<PagamentoDoc>('pagamentos', payload.id_pagamento);
  if (!pg) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pagamento não encontrado.');
  }
  if (pg.status_pagamento === 'CONFIRMADO') {
    throw new OdysseyServiceError(
      'OPERACAO_INVALIDA',
      'Pagamentos já confirmados devem ser estornados formalmente via estornarPagamento.'
    );
  }
  await store.updateDoc('pagamentos', pg.id, {
    status_pagamento: 'CANCELADO',
    observacoes: cleanText(payload.motivo || 'Pagamento cancelado', 1000),
    updatedAt: store.serverTimestampValue(),
  });
  await appendAuditRecord(store, null, actor, {
    acao: 'CANCELAR_PAGAMENTO',
    aba_entidade: 'PAGAMENTOS',
    id_entidade: pg.id,
    motivo: cleanText(payload.motivo || 'Cancelamento administrativo', 300),
  });
  return { ok: true, id_pagamento: pg.id };
}

export async function liquidarPagamentoOperadora(
  store: OdysseyStore,
  payload: LiquidarOperadoraPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  const pg = await store.getDoc<PagamentoDoc>('pagamentos', payload.id_pagamento);
  if (!pg) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pagamento não encontrado.');
  }
  const dataLiq = cleanText(
    payload.data_liquidacao_efetiva || store.nowIso().slice(0, 10),
    40
  );
  await store.updateDoc('pagamentos', pg.id, {
    situacao_liquidacao: 'LIQUIDADO',
    data_liquidacao_efetiva: dataLiq,
    updatedAt: store.serverTimestampValue(),
  });
  await appendAuditRecord(store, null, actor, {
    acao: 'LIQUIDAR_OPERADORA',
    aba_entidade: 'PAGAMENTOS',
    id_entidade: pg.id,
    motivo: `Liquidado em ${dataLiq}`,
  });
  return { pagamento: await store.getDoc('pagamentos', pg.id) };
}

export async function alocarPagamento(
  store: OdysseyStore,
  payload: AlocarPagamentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  const pg = await store.getDoc<PagamentoDoc>('pagamentos', payload.id_pagamento);
  if (!pg) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pagamento não encontrado.');
  }
  const existingAlocs = await store.listDocs<AlocacaoDoc>('alocacoes_pagamento', {
    filters: [{ field: 'id_pagamento', op: '==', value: pg.id }],
    limitCount: 100,
  });

  await store.runTransaction(async (tx) => {
    const freshAlocs: AlocacaoDoc[] = [];
    for (const a of existingAlocs) {
      const f = await tx.getDoc<AlocacaoDoc>('alocacoes_pagamento', a.id);
      if (f) freshAlocs.push(f);
    }
    const alreadyAllocated = freshAlocs.reduce(
      (s, a) => s + Number(a.valor_alocado_centavos || 0) - Number(a.valor_estornado_centavos || 0),
      0
    );

    const targets: Array<{ parcela: ParcelaDoc; cent: number; obs: string }> = [];
    let addSum = 0;
    for (const item of payload.alocacoes) {
      const p = await tx.getDoc<ParcelaDoc>('parcelas', item.id_parcela);
      if (!p) {
        throw new OdysseyServiceError(
          'NAO_ENCONTRADO',
          `Parcela ${item.id_parcela} não encontrada.`
        );
      }
      const c = toCentavos(item.valor);
      addSum += c;
      targets.push({ parcela: p, cent: c, obs: cleanText(item.observacoes, 300) });
    }
    if (alreadyAllocated + addSum > pg.valor_centavos) {
      throw new OdysseyServiceError(
        'ALOCACAO_INVALIDA',
        'Total alocado excede o valor do pagamento.'
      );
    }
    const ts = store.serverTimestampValue();
    for (const t of targets) {
      const id = generateId('alc');
      const nextPago = (t.parcela.valor_pago_centavos || 0) + t.cent;
      await tx.setDoc('alocacoes_pagamento', id, {
        id,
        id_pagamento: pg.id,
        id_parcela: t.parcela.id,
        valor_alocado_centavos: t.cent,
        valor_estornado_centavos: 0,
        observacoes: t.obs,
        updatedAt: ts,
      });
      await tx.updateDoc('parcelas', t.parcela.id, {
        valor_pago_centavos: nextPago,
        status_parcela: deriveParcelaStatus(
          t.parcela.valor_parcela_centavos,
          nextPago,
          t.parcela.data_vencimento
        ),
        updatedAt: ts,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'ALOCAR_PAGAMENTO',
      aba_entidade: 'ALOCACOES_PAGAMENTO',
      id_entidade: pg.id,
      motivo: `${targets.length} alocações registradas`,
    });
  });

  return { ok: true };
}

export async function estornarPagamento(
  store: OdysseyStore,
  payload: EstornarPagamentoPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:estornar');

  const valorEstornoCent = toCentavos(payload.valor_estorno);
  if (valorEstornoCent <= 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_VALOR',
      'O valor do estorno deve ser maior que zero.'
    );
  }
  const motivo = cleanText(payload.motivo_estorno, 500);
  if (!motivo) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe o motivo do estorno.'
    );
  }

  const chaveIdempotencia = cleanText(payload.chave_idempotencia, 160);
  const estornoId = chaveIdempotencia
    ? deterministicOperationId('est', chaveIdempotencia)
    : generateId('est');

  const mesmoEstorno = (existing: EstornoDoc): boolean =>
    existing.id_pagamento === payload.id_pagamento &&
    existing.valor_estornado_centavos === valorEstornoCent &&
    existing.motivo === motivo &&
    (existing.forma_devolucao || 'PIX') === cleanText(payload.forma_devolucao || 'PIX', 60);

  if (chaveIdempotencia) {
    const dup = await store.getDoc<EstornoDoc>('estornos_pagamentos', estornoId);
    if (dup) {
      if (!mesmoEstorno(dup)) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      return { idempotente: true, estorno: dup };
    }
    const legacyDup = await store.listDocs<EstornoDoc>('estornos_pagamentos', {
      filters: [{ field: 'chave_idempotencia', op: '==', value: chaveIdempotencia }],
      limitCount: 2,
    });
    if (legacyDup[0]) {
      if (!mesmoEstorno(legacyDup[0])) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      return { idempotente: true, estorno: legacyDup[0] };
    }
  }

  const [estornosPrevios, alocacoesPg] = await Promise.all([
    store.listDocsAll<EstornoDoc>('estornos_pagamentos', {
      filters: [{ field: 'id_pagamento', op: '==', value: payload.id_pagamento }],
    }),
    store.listDocsAll<AlocacaoDoc>('alocacoes_pagamento', {
      filters: [{ field: 'id_pagamento', op: '==', value: payload.id_pagamento }],
    }),
  ]);

  const transactionResult = await store.runTransaction(async (tx) => {
    const existingEstorno = chaveIdempotencia
      ? await tx.getDoc<EstornoDoc>('estornos_pagamentos', estornoId)
      : null;
    if (existingEstorno) {
      if (!mesmoEstorno(existingEstorno)) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      return { duplicate: existingEstorno as EstornoDoc | null };
    }
    const pg = await tx.getDoc<PagamentoDoc>('pagamentos', payload.id_pagamento);
    if (!pg) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Pagamento não encontrado.');
    }
    const res = await tx.getDoc<ReservaDoc>('reservas', pg.id_origem);
    if (!res) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Reserva vinculada não encontrada.');
    }

    const freshAlocs: AlocacaoDoc[] = [];
    for (const a of alocacoesPg) {
      const f = await tx.getDoc<AlocacaoDoc>('alocacoes_pagamento', a.id);
      if (f) freshAlocs.push(f);
    }

    const parcelaIds = Array.from(new Set(freshAlocs.map((a) => a.id_parcela)));
    const parcelaMap = new Map<string, ParcelaDoc>();
    for (const pid of parcelaIds) {
      const p = await tx.getDoc<ParcelaDoc>('parcelas', pid);
      if (p) parcelaMap.set(pid, p);
    }

    const totalJaEstornado = Math.max(
      Number(pg.valor_estornado_centavos || 0),
      estornosPrevios.reduce(
        (s, e) => s + Number(e.valor_estornado_centavos || 0),
        0
      )
    );
    const disponivelEstorno = Math.max(0, pg.valor_centavos - totalJaEstornado);
    if (valorEstornoCent > disponivelEstorno) {
      throw new OdysseyServiceError(
        'ESTORNO_EXCEDE_PAGAMENTO',
        `O estorno (${fromCentavos(valorEstornoCent).toFixed(2)}) excede o saldo estornável (${fromCentavos(disponivelEstorno).toFixed(2)}).`
      );
    }

    const ts = store.serverTimestampValue();
    const dataEst = cleanText(payload.data_estorno || store.nowIso().slice(0, 10), 40);

    await tx.setDoc('estornos_pagamentos', estornoId, {
      id: estornoId,
      id_pagamento: pg.id,
      valor_estornado_centavos: valorEstornoCent,
      motivo,
      forma_devolucao: cleanText(payload.forma_devolucao || 'PIX', 60),
      chave_idempotencia: cleanText(payload.chave_idempotencia, 160),
      data_estorno: dataEst,
      createdAt: ts,
    });

    // Reverte alocações proporcionalmente/LIFO
    let remainingRev = valorEstornoCent;
    for (let i = freshAlocs.length - 1; i >= 0 && remainingRev > 0; i--) {
      const aloc = freshAlocs[i];
      const dispAloc = Math.max(
        0,
        aloc.valor_alocado_centavos - (aloc.valor_estornado_centavos || 0)
      );
      if (dispAloc <= 0) continue;
      const rev = Math.min(remainingRev, dispAloc);
      const nextEstAloc = (aloc.valor_estornado_centavos || 0) + rev;

      await tx.updateDoc('alocacoes_pagamento', aloc.id, {
        valor_estornado_centavos: nextEstAloc,
        updatedAt: ts,
      });

      const parcela = parcelaMap.get(aloc.id_parcela);
      if (parcela) {
        const nextPagoParcela = Math.max(0, (parcela.valor_pago_centavos || 0) - rev);
        parcela.valor_pago_centavos = nextPagoParcela;
        await tx.updateDoc('parcelas', parcela.id, {
          valor_pago_centavos: nextPagoParcela,
          status_parcela: parcela.status_parcela === 'CANCELADA'
            ? 'CANCELADA'
            : deriveParcelaStatus(
                parcela.valor_parcela_centavos,
                nextPagoParcela,
                parcela.data_vencimento
              ),
          updatedAt: ts,
        });
      }
      remainingRev -= rev;
    }

    const novoTotalEstornado = totalJaEstornado + valorEstornoCent;
    await tx.updateDoc('pagamentos', pg.id, {
      valor_estornado_centavos: novoTotalEstornado,
      status_pagamento:
        novoTotalEstornado >= pg.valor_centavos ? 'ESTORNADO' : pg.status_pagamento,
      observacoes: cleanText(
        `${pg.observacoes ? `${pg.observacoes} | ` : ''}Estorno: ${motivo}`,
        1000
      ),
      updatedAt: ts,
    });

    const reservaEncerrada = ['CANCELADA', 'NO_SHOW', 'EXPIRADA'].includes(res.status_reserva);
    const devolucaoPendenteAtual = Math.max(0, Number(res.valor_devolucao_pendente_centavos || 0));
    if (reservaEncerrada && valorEstornoCent > devolucaoPendenteAtual) {
      throw new OdysseyServiceError(
        'ESTORNO_EXCEDE_DEVOLUCAO_PENDENTE',
        'O estorno excede o valor de devolução pendente após o cancelamento.'
      );
    }
    const nextPagoReserva = Math.max(0, (res.valor_pago_centavos || 0) - valorEstornoCent);
    const obrigacaoReserva = reservaEncerrada
      ? Number(res.valor_multa_retida_centavos || 0)
      : res.valor_liquido_centavos;
    const nextSaldoReserva = Math.max(0, obrigacaoReserva - nextPagoReserva);
    const nextDevolucaoPendente = reservaEncerrada
      ? Math.max(0, devolucaoPendenteAtual - valorEstornoCent)
      : devolucaoPendenteAtual;
    const nextStatusFinanceiro = reservaEncerrada
      ? nextDevolucaoPendente > 0
        ? 'DEVOLUCAO_PENDENTE'
        : nextSaldoReserva > 0
          ? nextPagoReserva > 0 ? 'PARCIAL' : 'PENDENTE'
          : 'QUITADA'
      : nextPagoReserva === 0
        ? 'ESTORNADA'
        : nextSaldoReserva === 0
          ? 'QUITADA'
          : 'PARCIAL';
    await tx.updateDoc('reservas', res.id, {
      valor_pago_centavos: nextPagoReserva,
      saldo_pendente_centavos: nextSaldoReserva,
      valor_devolucao_pendente_centavos: nextDevolucaoPendente,
      status_financeiro: nextStatusFinanceiro,
      updatedAt: ts,
    });

    const fcId = generateId('fcx');
    await tx.setDoc('fluxo_caixa', fcId, {
      id: fcId,
      tipo: 'SAIDA',
      origem: 'ESTORNO_PAGAMENTO',
      id_origem: estornoId,
      id_excursao: pg.id_excursao || res.id_excursao,
      descricao: `Estorno reserva ${res.codigo_reserva}: ${motivo}`,
      valor_centavos: valorEstornoCent,
      forma_pagamento: cleanText(payload.forma_devolucao || 'PIX', 60),
      data_movimento: dataEst,
      status: 'ESTORNADO',
      createdAt: ts,
    });

    await appendAuditRecord(store, tx, actor, {
      acao: 'ESTORNAR_PAGAMENTO',
      aba_entidade: 'ESTORNOS_PAGAMENTOS',
      id_entidade: estornoId,
      motivo,
      dados_depois: { id_pagamento: pg.id, valor_estornado_centavos: valorEstornoCent },
    });
    return { duplicate: null as EstornoDoc | null };
  });

  if (transactionResult.duplicate) {
    return { idempotente: true, estorno: transactionResult.duplicate };
  }
  return { estorno: await store.getDoc('estornos_pagamentos', estornoId) };
}

export async function salvarDespesa(
  store: OdysseyStore,
  payload: SalvarDespesaPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:despesas');
  if (
    typeof payload.valor_obrigacao !== 'number' ||
    !Number.isFinite(payload.valor_obrigacao) ||
    payload.valor_obrigacao < 0
  ) {
    throw new OdysseyServiceError(
      'VALIDACAO_VALOR',
      'O valor da despesa deve ser um número válido maior ou igual a zero.'
    );
  }
  const valorCent = toCentavos(payload.valor_obrigacao);
  const existing = payload.id
    ? await store.getDoc<DespesaDoc>('despesas', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Despesa não encontrada.');
  }
  if (existing && valorCent < Number(existing.valor_pago_centavos || 0)) {
    throw new OdysseyServiceError(
      'VALOR_INFERIOR_AO_PAGO',
      'O valor da obrigação não pode ficar abaixo do total já pago. Registre primeiro o estorno ou ajuste financeiro correspondente.'
    );
  }

  const targetExcursaoId = cleanText(
    payload.id_excursao ?? existing?.id_excursao,
    128
  );
  const targetCustoId = cleanText(
    payload.id_custo_planejado ?? existing?.id_custo_planejado,
    128
  );
  if (targetExcursaoId) {
    const excursao = await store.getDoc('excursoes', targetExcursaoId);
    if (!excursao) {
      throw new OdysseyServiceError('EXCURSAO_NAO_ENCONTRADA', 'A excursão vinculada à despesa não existe.');
    }
  }
  if (targetCustoId) {
    const custo = await store.getDoc<{ id: string; id_excursao: string }>('custos', targetCustoId);
    if (!custo || !targetExcursaoId || custo.id_excursao !== targetExcursaoId) {
      throw new OdysseyServiceError(
        'CUSTO_NAO_PERTENCE_EXCURSAO',
        'O custo planejado deve pertencer à mesma excursão vinculada à despesa.'
      );
    }
  }
  if (
    existing &&
    Number(existing.valor_pago_centavos || 0) > 0 &&
    (targetExcursaoId !== String(existing.id_excursao || '') ||
      targetCustoId !== String(existing.id_custo_planejado || ''))
  ) {
    throw new OdysseyServiceError(
      'VINCULO_DESPESA_COM_PAGAMENTO',
      'Não é permitido alterar a excursão ou o custo vinculado após existir pagamento registrado.'
    );
  }

  const id = existing?.id || generateId('dsp');
  const ts = store.serverTimestampValue();
  const docData: DespesaDoc = {
    id,
    id_excursao: targetExcursaoId,
    id_fornecedor: cleanText(payload.id_fornecedor, 128),
    id_custo_planejado: targetCustoId,
    tipo_custo: 'VARIAVEL',
    categoria: cleanText(payload.categoria, 80),
    descricao: cleanText(payload.descricao, 300),
    fornecedor_avulso_nome: cleanText(payload.fornecedor_avulso_nome, 160),
    numero_documento_fiscal: cleanText(payload.numero_documento_fiscal, 80),
    data_contratacao: cleanText(payload.data_contratacao, 24),
    data_competencia: cleanText(payload.data_competencia, 24),
    valor_previsto_centavos: existing?.valor_previsto_centavos ?? valorCent,
    valor_real_centavos: valorCent,
    valor_pago_centavos: existing?.valor_pago_centavos ?? 0,
    status_pagamento: existing?.status_pagamento || 'PENDENTE',
    data_vencimento: cleanText(payload.data_vencimento, 24),
    observacoes: cleanText(payload.observacoes, 1000),
  };

  await store.runTransaction(async (tx) => {
    const current = await tx.getDoc<DespesaDoc>('despesas', id);
    if (existing && !current) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'A despesa foi removida durante a edição.');
    }
    if (!existing && current) {
      throw new OdysseyServiceError('CONFLITO_CADASTRO', 'A despesa já foi criada por outra operação.');
    }
    const pagoAtual = Number(current?.valor_pago_centavos || 0);
    if (current && valorCent < pagoAtual) {
      throw new OdysseyServiceError(
        'VALOR_INFERIOR_AO_PAGO',
        'O valor da obrigação não pode ficar abaixo do total já pago. Registre primeiro o estorno ou ajuste financeiro correspondente.'
      );
    }
    const nextDoc: DespesaDoc = {
      ...docData,
      valor_pago_centavos: pagoAtual,
      status_pagamento: current?.status_pagamento || 'PENDENTE',
    };
    if (current) {
      await tx.setDoc('despesas', id, { ...nextDoc, createdAt: current.createdAt || ts, updatedAt: ts });
    } else {
      await tx.setDoc('despesas', id, { ...nextDoc, createdAt: ts, updatedAt: ts });
    }
    await appendAuditRecord(store, tx, actor, {
      acao: current ? 'EDITAR_DESPESA' : 'CRIAR_DESPESA',
      aba_entidade: 'DESPESAS',
      id_entidade: id,
      motivo: nextDoc.descricao,
      dados_antes: current,
      dados_depois: nextDoc,
    });
  });

  return {
    despesa: {
      ...docData,
      valor_obrigacao: fromCentavos(docData.valor_real_centavos),
      valor_pago_acumulado: fromCentavos(docData.valor_pago_centavos),
      saldo_a_pagar: fromCentavos(
        Math.max(0, docData.valor_real_centavos - docData.valor_pago_centavos)
      ),
    },
  };
}

export async function pagarDespesa(
  store: OdysseyStore,
  payload: PagarDespesaPayload
): Promise<Record<string, unknown>> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:despesas');
  const valorCent = toCentavos(payload.valor_pago);
  if (valorCent <= 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_VALOR',
      'O valor pago da despesa deve ser maior que zero.'
    );
  }

  if (payload.chave_idempotencia) {
    const dup = await store.listDocs<Record<string, unknown>>('pagamentos_despesas', {
      filters: [
        { field: 'chave_idempotencia', op: '==', value: payload.chave_idempotencia },
      ],
      limitCount: 2,
    });
    if (dup[0]) {
      if (
        dup[0].id_despesa !== payload.id_despesa ||
        Number(dup[0].valor_centavos) !== valorCent
      ) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      return { idempotente: true, pagamento_despesa: dup[0] };
    }
  }

  const pagDespId = payload.chave_idempotencia
    ? deterministicOperationId('pgd', payload.chave_idempotencia)
    : generateId('pgd');
  let duplicateExpensePayment: Record<string, unknown> | null = null;
  await store.runTransaction(async (tx) => {
    const previousPayment = await tx.getDoc<Record<string, unknown>>('pagamentos_despesas', pagDespId);
    if (previousPayment) {
      if (
        previousPayment.id_despesa !== payload.id_despesa ||
        previousPayment.valor_centavos !== valorCent
      ) {
        throw new OdysseyServiceError(
          'CHAVE_IDEMPOTENCIA_REUTILIZADA',
          'A chave de idempotência já foi utilizada com dados diferentes.'
        );
      }
      duplicateExpensePayment = previousPayment;
      return;
    }
    const desp = await tx.getDoc<DespesaDoc>('despesas', payload.id_despesa);
    if (!desp) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Despesa não encontrada.');
    }
    const saldo = Math.max(0, desp.valor_real_centavos - (desp.valor_pago_centavos || 0));
    if (valorCent > saldo) {
      throw new OdysseyServiceError(
        'PAGAMENTO_EXCEDE_SALDO',
        `O pagamento (${fromCentavos(valorCent).toFixed(2)}) excede o saldo a pagar da despesa (${fromCentavos(saldo).toFixed(2)}).`
      );
    }

    const ts = store.serverTimestampValue();
    const dataPg = cleanText(payload.data_pagamento || store.nowIso().slice(0, 10), 40);
    const nextPago = (desp.valor_pago_centavos || 0) + valorCent;
    const nextStatus =
      nextPago >= desp.valor_real_centavos
        ? 'PAGA'
        : nextPago > 0
          ? 'PARCIAL'
          : 'PENDENTE';

    await tx.setDoc('pagamentos_despesas', pagDespId, {
      id: pagDespId,
      id_despesa: desp.id,
      valor_centavos: valorCent,
      data_pagamento: dataPg,
      forma_pagamento: cleanText(payload.forma_pagamento || 'PIX', 60),
      conta_origem: cleanText(payload.conta_origem, 100),
      chave_idempotencia: cleanText(payload.chave_idempotencia, 160),
      observacoes: cleanText(payload.observacoes, 500),
      createdAt: ts,
    });

    await tx.updateDoc('despesas', desp.id, {
      valor_pago_centavos: nextPago,
      status_pagamento: nextStatus,
      updatedAt: ts,
    });

    const fcId = generateId('fcx');
    await tx.setDoc('fluxo_caixa', fcId, {
      id: fcId,
      tipo: 'SAIDA',
      origem: 'PAGAMENTO_DESPESA',
      id_origem: pagDespId,
      id_excursao: desp.id_excursao || '',
      descricao: `Pagamento despesa: ${desp.descricao}`,
      valor_centavos: valorCent,
      forma_pagamento: cleanText(payload.forma_pagamento || 'PIX', 60),
      data_movimento: dataPg,
      status: 'LIQUIDADO',
      createdAt: ts,
    });

    await appendAuditRecord(store, tx, actor, {
      acao: 'PAGAR_DESPESA',
      aba_entidade: 'DESPESAS',
      id_entidade: desp.id,
      motivo: `${desp.descricao} (${fromCentavos(valorCent).toFixed(2)})`,
    });
  });

  if (duplicateExpensePayment) {
    return { idempotente: true, pagamento_despesa: duplicateExpensePayment };
  }
  return { idempotente: false, pagamento_despesa: await store.getDoc('pagamentos_despesas', pagDespId) };
}

export async function listarLancamentosFinanceiros(
  store: OdysseyStore,
  payload?: {
    tipo?: string;
    origem?: string;
    tipo_movimento?: string;
    status?: string;
    id_origem?: string;
  }
): Promise<LancamentoFinanceiroRegistro[]> {
  await requireAuthenticatedActor(store, 'financeiro:ler');
  const [docs, clientes, fornecedores] = await Promise.all([
    store.listDocs<LancamentoDoc>('lancamentos_financeiros', { limitCount: 1000 }),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('fornecedores', { limitCount: 300 }),
  ]);

  const cliMap = new Map(clientes.map((c) => [String(c.id), String(c.nome_completo || '')]));
  const fornMap = new Map(
    fornecedores.map((f) => [
      String(f.id),
      String(f.nome_fantasia || f.razao_social_ou_nome || ''),
    ])
  );

  return docs
    .map((l): LancamentoFinanceiroRegistro => {
      const uiTipo = l.tipo === 'RECEBER' ? 'RECEITA' : 'DESPESA';
      const uiStatus = l.status === 'ABERTO' ? 'PENDENTE' : l.status;
      return {
        id: l.id,
        tipo_movimento: uiTipo,
        origem_tipo: l.origem,
        id_origem: l.id_origem || '',
        id_cliente: l.id_cliente || '',
        cliente_nome: l.id_cliente ? cliMap.get(l.id_cliente) || '' : '',
        id_fornecedor: l.id_fornecedor || '',
        fornecedor_nome: l.id_fornecedor ? fornMap.get(l.id_fornecedor) || '' : '',
        categoria: l.categoria || 'GERAL',
        descricao: l.descricao,
        forma_pagamento: l.forma_pagamento || 'PIX',
        data_vencimento: l.data_vencimento || '',
        data_competencia: l.data_competencia || '',
        data_liquidacao: l.data_liquidacao || '',
        valor_previsto: fromCentavos(l.valor_centavos),
        valor_realizado: fromCentavos(l.valor_liquidado_centavos),
        status: uiStatus,
        comprovante_referencia: l.comprovante_referencia || '',
        observacoes: l.observacoes || '',
      };
    })
    .filter((l) => {
      const tipoFiltro = payload?.tipo_movimento || payload?.tipo;
      if (tipoFiltro && l.tipo_movimento !== tipoFiltro) {
        return false;
      }
      if (payload?.origem && l.origem_tipo !== payload.origem) return false;
      if (payload?.status && l.status !== payload.status) return false;
      if (payload?.id_origem && l.id_origem !== payload.id_origem) return false;
      return true;
    })
    .sort((a, b) =>
      String(b.data_vencimento || b.data_competencia || '').localeCompare(
        String(a.data_vencimento || a.data_competencia || '')
      )
    );
}

export async function salvarLancamentoFinanceiro(
  store: OdysseyStore,
  payload: SalvarLancamentoFinanceiroPayload
): Promise<LancamentoFinanceiroRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  const existing = payload.id
    ? await store.getDoc<LancamentoDoc>('lancamentos_financeiros', payload.id)
    : null;

  const id = existing?.id || generateId('lnc');
  const ts = store.serverTimestampValue();
  const prevCent = toCentavos(payload.valor_previsto);
  const realCent = toCentavos(payload.valor_realizado ?? 0);
  const rawStatus = payload.status || (realCent >= prevCent && prevCent > 0 ? 'LIQUIDADO' : realCent > 0 ? 'PARCIAL' : 'ABERTO');
  const dbStatus = rawStatus === 'PENDENTE' ? 'ABERTO' : rawStatus;

  const docData: LancamentoDoc = {
    id,
    tipo: payload.tipo_movimento === 'RECEITA' ? 'RECEBER' : 'PAGAR',
    origem: cleanText(payload.origem_tipo || 'AVULSO_AGENCIA', 60),
    id_origem: cleanText(payload.id_origem, 128),
    id_cliente: cleanText(payload.id_cliente, 128),
    id_fornecedor: cleanText(payload.id_fornecedor, 128),
    categoria: cleanText(payload.categoria || 'GERAL', 80),
    descricao: cleanText(payload.descricao, 300),
    valor_centavos: prevCent,
    valor_liquidado_centavos: realCent,
    data_competencia: cleanText(payload.data_competencia || store.nowIso().slice(0, 10), 24),
    data_vencimento: cleanText(payload.data_vencimento, 24),
    data_liquidacao: cleanText(payload.data_liquidacao, 24),
    forma_pagamento: cleanText(payload.forma_pagamento || 'PIX', 60),
    comprovante_referencia: cleanText(payload.comprovante_referencia, 200),
    observacoes: cleanText(payload.observacoes, 1000),
    status: dbStatus,
  };

  if (existing) {
    await store.updateDoc('lancamentos_financeiros', id, { ...docData, updatedAt: ts });
  } else {
    await store.setDoc('lancamentos_financeiros', id, {
      ...docData,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'EDITAR_LANCAMENTO' : 'CRIAR_LANCAMENTO',
    aba_entidade: 'LANCAMENTOS_FINANCEIROS',
    id_entidade: id,
    motivo: docData.descricao,
  });

  const list = await listarLancamentosFinanceiros(store);
  return list.find((l) => l.id === id) as LancamentoFinanceiroRegistro;
}

export async function liquidarLancamentoFinanceiro(
  store: OdysseyStore,
  payload: LiquidarLancamentoFinanceiroPayload
): Promise<LancamentoFinanceiroRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'financeiro:escrever');
  await store.runTransaction(async (tx) => {
    const lnc = await tx.getDoc<LancamentoDoc>(
      'lancamentos_financeiros',
      payload.id_lancamento
    );
    if (!lnc) {
      throw new OdysseyServiceError('NAO_ENCONTRADO', 'Lançamento não encontrado.');
    }
    const valorAdd =
      payload.valor_pago !== undefined
        ? toCentavos(payload.valor_pago)
        : Math.max(0, lnc.valor_centavos - lnc.valor_liquidado_centavos);
    const nextLiq = lnc.valor_liquidado_centavos + valorAdd;
    const nextStatus =
      nextLiq >= lnc.valor_centavos ? 'LIQUIDADO' : nextLiq > 0 ? 'PARCIAL' : 'ABERTO';
    const ts = store.serverTimestampValue();
    const dataLiq = cleanText(
      payload.data_liquidacao || store.nowIso().slice(0, 10),
      24
    );

    await tx.updateDoc('lancamentos_financeiros', lnc.id, {
      valor_liquidado_centavos: nextLiq,
      data_liquidacao: dataLiq,
      forma_pagamento: cleanText(payload.forma_pagamento || lnc.forma_pagamento || 'PIX', 60),
      comprovante_referencia: cleanText(
        payload.comprovante_referencia || lnc.comprovante_referencia,
        200
      ),
      status: nextStatus,
      updatedAt: ts,
    });

    if (valorAdd > 0) {
      const fcId = generateId('fcx');
      await tx.setDoc('fluxo_caixa', fcId, {
        id: fcId,
        tipo: lnc.tipo === 'RECEBER' ? 'ENTRADA' : 'SAIDA',
        origem: lnc.origem,
        id_origem: lnc.id,
        descricao: `Liquidação: ${lnc.descricao}`,
        valor_centavos: valorAdd,
        forma_pagamento: cleanText(payload.forma_pagamento || lnc.forma_pagamento || 'PIX', 60),
        data_movimento: dataLiq,
        status: 'LIQUIDADO',
        createdAt: ts,
      });
    }

    await appendAuditRecord(store, tx, actor, {
      acao: 'LIQUIDAR_LANCAMENTO',
      aba_entidade: 'LANCAMENTOS_FINANCEIROS',
      id_entidade: lnc.id,
      motivo: `${lnc.descricao} (${fromCentavos(valorAdd).toFixed(2)})`,
    });
  });

  const list = await listarLancamentosFinanceiros(store);
  return list.find((l) => l.id === payload.id_lancamento) as LancamentoFinanceiroRegistro;
}

export async function obterVisaoGeralFinanceiro(
  store: OdysseyStore
): Promise<FinanceiroVisaoGeralResponse> {
  await requireAuthenticatedActor(store, 'financeiro:ler');

  const [
    excursoes,
    reservas,
    parcelas,
    despesas,
    vendas,
    lancamentosDto,
    clientes,
    fornecedores,
  ] = await Promise.all([
    store.listDocs<ExcursaoDoc>('excursoes', { limitCount: 400 }),
    store.listDocs<ReservaDoc>('reservas', { limitCount: 1000 }),
    store.listDocs<ParcelaDoc>('parcelas', { limitCount: 1000 }),
    store.listDocs<DespesaDoc>('despesas', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('vendas', { limitCount: 500 }),
    listarLancamentosFinanceiros(store),
    store.listDocs<Record<string, unknown>>('clientes', { limitCount: 500 }),
    store.listDocs<Record<string, unknown>>('fornecedores', { limitCount: 300 }),
  ]);

  const excMap = new Map(excursoes.map((e) => [e.id, e]));
  const resMap = new Map(reservas.map((r) => [r.id, r]));
  const cliMap = new Map(clientes.map((c) => [String(c.id), String(c.nome_completo || '')]));
  const fornMap = new Map(
    fornecedores.map((f) => [
      String(f.id),
      String(f.nome_fantasia || f.razao_social_ou_nome || ''),
    ])
  );

  const excItens = excursoes
    .filter((e) => e.status !== 'CANCELADA')
    .map((e) => {
      const eRes = reservas.filter(
        (r) => r.id_excursao === e.id && !['CANCELADA', 'EXPIRADA'].includes(r.status_reserva)
      );
      const eDesp = despesas.filter(
        (d) => d.id_excursao === e.id && d.status_pagamento !== 'CANCELADA'
      );
      const recCont = eRes.reduce((s, r) => s + Number(r.valor_liquido_centavos || 0), 0);
      const recLiq = eRes.reduce((s, r) => s + Number(r.valor_pago_centavos || 0), 0);
      const aRec = eRes.reduce((s, r) => s + Number(r.saldo_pendente_centavos || 0), 0);
      const despInc = eDesp.reduce((s, d) => s + Number(d.valor_real_centavos || 0), 0);
      const despPag = eDesp.reduce((s, d) => s + Number(d.valor_pago_centavos || 0), 0);
      const despPend = Math.max(0, despInc - despPag);

      return {
        id_excursao: e.id,
        codigo_excursao: e.codigo_excursao,
        titulo: e.titulo,
        data_saida: e.data_saida,
        status: e.status,
        receita_contratada: fromCentavos(recCont),
        recebido_liquido: fromCentavos(recLiq),
        a_receber: fromCentavos(aRec),
        despesas_incorridas: fromCentavos(despInc),
        despesas_pagas: fromCentavos(despPag),
        despesas_pendentes: fromCentavos(despPend),
        resultado_projetado: fromCentavos(recCont - despInc),
      };
    });

  const excRecContCent = reservas
    .filter((r) => !['CANCELADA', 'EXPIRADA'].includes(r.status_reserva))
    .reduce((s, r) => s + Number(r.valor_liquido_centavos || 0), 0);
  const excRecebidoCent = reservas
    .filter((r) => !['CANCELADA', 'EXPIRADA'].includes(r.status_reserva))
    .reduce((s, r) => s + Number(r.valor_pago_centavos || 0), 0);
  const excAReceberCent = reservas
    .filter((r) => !['CANCELADA', 'EXPIRADA'].includes(r.status_reserva))
    .reduce((s, r) => s + Number(r.saldo_pendente_centavos || 0), 0);

  const excDespIncCent = despesas
    .filter((d) => d.status_pagamento !== 'CANCELADA')
    .reduce((s, d) => s + Number(d.valor_real_centavos || 0), 0);
  const excDespPagCent = despesas
    .filter((d) => d.status_pagamento !== 'CANCELADA')
    .reduce((s, d) => s + Number(d.valor_pago_centavos || 0), 0);
  const excDespPendCent = Math.max(0, excDespIncCent - excDespPagCent);

  const vendasAtivas = vendas.filter((v) => v.status !== 'CANCELADA');
  const vBrutoCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.valor_venda_bruto_centavos || 0),
    0
  );
  const vLiqCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.valor_venda_liquido_centavos || 0),
    0
  );
  const vCustoCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.custo_fornecedor_centavos || 0),
    0
  );
  const vComissaoCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.comissao_agencia_centavos || 0),
    0
  );
  const vRecebidoCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.valor_recebido_cliente_centavos || 0),
    0
  );
  const vAReceberCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.saldo_receber_cliente_centavos || 0),
    0
  );
  const vPagoFornCent = vendasAtivas.reduce(
    (s, v) => s + Number(v.valor_repassado_fornecedor_centavos || 0),
    0
  );
  const vAPagarFornCent = Math.max(0, vCustoCent - vPagoFornCent);

  const avulsosRec = lancamentosDto.filter(
    (l) => l.tipo_movimento === 'RECEITA' && l.origem_tipo === 'AVULSO_AGENCIA' && l.status !== 'CANCELADO'
  );
  const avulsosDesp = lancamentosDto.filter(
    (l) => l.tipo_movimento === 'DESPESA' && l.origem_tipo === 'AVULSO_AGENCIA' && l.status !== 'CANCELADO'
  );

  const avRecebidoCent = avulsosRec.reduce((s, l) => s + toCentavos(l.valor_realizado), 0);
  const avAReceberCent = avulsosRec.reduce(
    (s, l) => s + Math.max(0, toCentavos(l.valor_previsto) - toCentavos(l.valor_realizado)),
    0
  );
  const avPagoCent = avulsosDesp.reduce((s, l) => s + toCentavos(l.valor_realizado), 0);
  const avAPagarCent = avulsosDesp.reduce(
    (s, l) => s + Math.max(0, toCentavos(l.valor_previsto) - toCentavos(l.valor_realizado)),
    0
  );

  const recebidoTotalCent = excRecebidoCent + vRecebidoCent + avRecebidoCent;
  const aReceberTotalCent = excAReceberCent + vAReceberCent + avAReceberCent;
  const pagoTotalCent = excDespPagCent + vPagoFornCent + avPagoCent;
  const aPagarTotalCent = excDespPendCent + vAPagarFornCent + avAPagarCent;
  const saldoCaixaCent = recebidoTotalCent - pagoTotalCent;
  const resultadoCombCent =
    excRecContCent -
    excDespIncCent +
    vComissaoCent +
    (avRecebidoCent + avAReceberCent - avPagoCent - avAPagarCent);

  const parcelasAbertas = parcelas
    .filter((p) => {
      if (p.tipo_origem !== 'RESERVA') return false;
      if (['PAGA', 'CANCELADA'].includes(p.status_parcela)) return false;
      const res = resMap.get(p.id_origem);
      if (res && ['CANCELADA', 'EXPIRADA', 'NO_SHOW'].includes(res.status_reserva)) {
        return false;
      }
      return true;
    })
    .map((p) => {
      const res = resMap.get(p.id_origem);
      const exc = res ? excMap.get(res.id_excursao) : undefined;
      return {
        id: p.id,
        origem: 'RESERVA',
        id_reserva: p.id_origem,
        codigo_referencia: res?.codigo_reserva || p.id_origem,
        titulo: exc?.titulo || 'Excursão',
        pessoa_nome: res ? cliMap.get(res.id_cliente_titular) || 'Cliente' : 'Cliente',
        data_vencimento: p.data_vencimento || '',
        valor_previsto: fromCentavos(p.valor_parcela_centavos),
        valor_pago: fromCentavos(p.valor_pago_centavos || 0),
        saldo_parcela: fromCentavos(
          Math.max(0, p.valor_parcela_centavos - (p.valor_pago_centavos || 0))
        ),
        status: p.status_parcela,
      };
    });

  const despesasAbertas = despesas
    .filter((d) => !['PAGA', 'CANCELADA'].includes(d.status_pagamento))
    .map((d) => {
      const exc = d.id_excursao ? excMap.get(d.id_excursao) : undefined;
      return {
        id: d.id,
        origem: 'DESPESA_EXCURSAO',
        id_excursao: d.id_excursao || '',
        titulo: exc?.titulo || d.descricao,
        fornecedor_nome: d.id_fornecedor
          ? fornMap.get(d.id_fornecedor) || d.fornecedor_avulso_nome || ''
          : d.fornecedor_avulso_nome || '',
        categoria: d.categoria,
        data_vencimento: d.data_vencimento || '',
        valor_obrigacao: fromCentavos(d.valor_real_centavos),
        valor_pago_acumulado: fromCentavos(d.valor_pago_centavos || 0),
        saldo_a_pagar: fromCentavos(
          Math.max(0, d.valor_real_centavos - (d.valor_pago_centavos || 0))
        ),
        status: d.status_pagamento,
      };
    });

  return {
    consolidado: {
      recebido_total: fromCentavos(recebidoTotalCent),
      a_receber_total: fromCentavos(aReceberTotalCent),
      pago_total: fromCentavos(pagoTotalCent),
      a_pagar_total: fromCentavos(aPagarTotalCent),
      saldo_caixa_atual: fromCentavos(saldoCaixaCent),
      resultado_combinado_projetado: fromCentavos(resultadoCombCent),
    },
    excursoes_proprias: {
      receita_contratada: fromCentavos(excRecContCent),
      recebido_liquido: fromCentavos(excRecebidoCent),
      a_receber: fromCentavos(excAReceberCent),
      despesas_incorridas: fromCentavos(excDespIncCent),
      despesas_pagas: fromCentavos(excDespPagCent),
      despesas_pendentes: fromCentavos(excDespPendCent),
      resultado_projetado: fromCentavos(excRecContCent - excDespIncCent),
      itens: excItens,
    },
    vendas_intermediadas: {
      valor_bruto: fromCentavos(vBrutoCent),
      valor_liquido: fromCentavos(vLiqCent),
      custo_fornecedores: fromCentavos(vCustoCent),
      comissao_agencia: fromCentavos(vComissaoCent),
      margem_media_percentual:
        vLiqCent > 0 ? roundPercent((vComissaoCent / vLiqCent) * 100, 1) : 0,
      recebido_clientes: fromCentavos(vRecebidoCent),
      a_receber_clientes: fromCentavos(vAReceberCent),
      pago_fornecedores: fromCentavos(vPagoFornCent),
      a_pagar_fornecedores: fromCentavos(vAPagarFornCent),
    },
    lancamentos_gerais: lancamentosDto,
    parcelas_excursoes_abertas: parcelasAbertas,
    despesas_excursoes_abertas: despesasAbertas,
  };
}
