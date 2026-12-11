/**
 * 09_FinanceiroService.gs
 * Motor financeiro da Odyssey Tur:
 * - Aritmética exata em centavos inteiros (rejeição estrita de sub-centavos)
 * - Idempotência vinculada ao hash/conteúdo do payload
 * - Máquina de estados de pagamento e liquidação controlada no servidor
 * - Alocações em lote com acumulação por parcela e compensação de falhas
 * - Estorno recuperável em dois passos (PENDENTE -> CONFIRMADO) respeitando FKs e saldo acumulado por alocação
 * - Leituras em lote O(N) para painéis e reservas
 */

function calcularValorLiquidoReservaLive_(ss, reserva, resPaxListaOpcional) {
  const ehHistorica = reserva.status === 'CANCELADA' || reserva.status === 'EXPIRADA' || reserva.status === 'NO_SHOW';
  const rps = resPaxListaOpcional || lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
  let somaPaxCents = 0;
  for (var i = 0; i < rps.length; i++) {
    const rp = rps[i];
    if (rp.id_reserva !== reserva.id) continue;
    if (!ehHistorica && rp.status === 'CANCELADO') continue;
    somaPaxCents += Math.round(Number(rp.valor_individual || 0) * 100);
  }
  const descCents = Math.round(Number(reserva.desconto_valor || 0) * 100);
  return deCentavos_(Math.max(0, somaPaxCents - descCents));
}

function construirResumoPagamentoDesdeDados_(pg, estornosPg, movsPg) {
  let totalEstCents = 0;
  for (var i = 0; i < estornosPg.length; i++) {
    if (estornosPg[i].status === 'CONFIRMADO') {
      totalEstCents += Math.round(Number(estornosPg[i].valor_estorno || 0) * 100);
    }
  }

  const brutoCents = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
  const taxaCents = Math.round(Number(pg.taxa_operadora_valor || 0) * 100);
  const ativo = pg.status !== 'PENDENTE_CONFERENCIA' && pg.status !== 'CANCELADO';
  const liquidoClienteCents = ativo ? Math.max(0, brutoCents - totalEstCents) : 0;

  let totalAlocCents = 0;
  for (var j = 0; j < movsPg.length; j++) {
    if (movsPg[j].status === 'CONFIRMADA') {
      totalAlocCents += Math.round(Number(movsPg[j].valor_efeito_liquido || 0) * 100);
    }
  }

  const creditoNaoAlocadoCents = Math.max(0, liquidoClienteCents - totalAlocCents);
  const liquidoOperadoraCents = ativo ? Math.max(0, brutoCents - taxaCents - totalEstCents) : 0;

  return {
    pagamento: pg,
    bruto: deCentavos_(brutoCents),
    brutoCents: brutoCents,
    taxa: deCentavos_(taxaCents),
    taxaCents: taxaCents,
    totalEstornado: deCentavos_(totalEstCents),
    totalEstornadoCents: totalEstCents,
    liquidoCliente: deCentavos_(liquidoClienteCents),
    liquidoClienteCents: liquidoClienteCents,
    totalAlocado: deCentavos_(totalAlocCents),
    totalAlocadoCents: totalAlocCents,
    creditoNaoAlocado: deCentavos_(creditoNaoAlocadoCents),
    creditoNaoAlocadoCents: creditoNaoAlocadoCents,
    liquidadoCaixa: pg.situacao_liquidacao === 'LIQUIDADO' ? deCentavos_(liquidoOperadoraCents) : 0,
    aLiquidarOperadora: pg.situacao_liquidacao === 'A_LIQUIDAR' ? deCentavos_(liquidoOperadoraCents) : 0
  };
}

function obterResumoPagamentoLive_(ss, idPagamento) {
  const pg = buscarPorIdAba_(ss, 'PAGAMENTOS', idPagamento);
  if (!pg || ehExcluidoLogico_(pg.excluido_logico)) throw new Error('NAO_ENCONTRADO: Pagamento inexistente.');

  const estornos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false).filter(function (e) {
    return e.id_pagamento === idPagamento;
  });
  const movs = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false).filter(function (a) {
    return a.id_pagamento === idPagamento;
  });
  return construirResumoPagamentoDesdeDados_(pg, estornos, movs);
}

function obterResumosPagamentosBatch_(ss, pagamentosLista) {
  const estornosTodos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
  const movsTodos = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);

  const estPorPg = {};
  estornosTodos.forEach(function (e) {
    if (!estPorPg[e.id_pagamento]) estPorPg[e.id_pagamento] = [];
    estPorPg[e.id_pagamento].push(e);
  });

  const movPorPg = {};
  movsTodos.forEach(function (m) {
    if (!movPorPg[m.id_pagamento]) movPorPg[m.id_pagamento] = [];
    movPorPg[m.id_pagamento].push(m);
  });

  const mapa = {};
  pagamentosLista.forEach(function (pg) {
    mapa[pg.id] = construirResumoPagamentoDesdeDados_(pg, estPorPg[pg.id] || [], movPorPg[pg.id] || []);
  });
  return mapa;
}

function obterSaldoParcelaLive_(ss, idParcela, alocsListaOpcional) {
  const pc = buscarPorIdAba_(ss, 'PARCELAS', idParcela);
  if (!pc || ehExcluidoLogico_(pc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Parcela inexistente.');

  const alocs = alocsListaOpcional || lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
  let alocadoCents = 0;
  for (var i = 0; i < alocs.length; i++) {
    const a = alocs[i];
    if (a.id_parcela === idParcela && a.status === 'CONFIRMADA') {
      alocadoCents += Math.round(Number(a.valor_efeito_liquido || 0) * 100);
    }
  }
  const previstoCents = Math.round(Number(pc.valor_previsto || 0) * 100);
  const saldoCents = (pc.status === 'CANCELADA' || pc.status === 'RENEGOCIADA')
    ? 0
    : Math.max(0, previstoCents - alocadoCents);

  return {
    parcela: pc,
    previsto: deCentavos_(previstoCents),
    previstoCents: previstoCents,
    alocado: deCentavos_(alocadoCents),
    alocadoCents: alocadoCents,
    saldo: deCentavos_(saldoCents),
    saldoCents: saldoCents
  };
}

function gerarParcelasReserva_(ss, ctx, idReserva, parcelasInput, renegociarAbertas) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(idReserva, 'id_reserva');
  if (!Array.isArray(parcelasInput) || parcelasInput.length === 0) {
    throw new Error('VALIDACAO: Informe ao menos uma parcela.');
  }

  return executarComLock_(function () {
    const res = buscarPorIdAba_(ss, 'RESERVAS', idReserva);
    if (!res || ehExcluidoLogico_(res.excluido_logico)) throw new Error('NAO_ENCONTRADO: Reserva inexistente.');
    if (res.status === 'CANCELADA' || res.status === 'EXPIRADA') {
      throw new Error('REGRA_NEGOCIO: Não é possível gerar parcelas para reserva ' + res.status + '.');
    }
    const valorLiquido = calcularValorLiquidoReservaLive_(ss, res);
    const criadas = gerarParcelasReservaInterno_(ss, ctx, res, valorLiquido, parcelasInput, Boolean(renegociarAbertas), agoraIso_());
    SpreadsheetApp.flush();
    return criadas;
  });
}

function gerarParcelasReservaInterno_(ss, ctx, reserva, valorLiquidoReserva, parcelasInput, renegociarAbertas, agora) {
  const existentes = lerRegistrosAba_(ss, 'PARCELAS', false).filter(function (p) { return p.id_reserva === reserva.id; });
  const valorLiqCents = Math.round(Number(valorLiquidoReserva || 0) * 100);

  let somaNovasCents = 0;
  const valoresCents = parcelasInput.map(function (it) {
    validarObrigatorio_(it.data_vencimento, 'parcelas[].data_vencimento');
    if (!parseDataSeguro_(it.data_vencimento)) {
      throw new Error('VALIDACAO: Data de vencimento inválida na parcela.');
    }
    const c = paraCentavos_(it.valor_previsto, 'parcelas[].valor_previsto', false);
    somaNovasCents += c;
    return c;
  });

  let somaExistentesCents = 0;
  existentes.forEach(function (p) {
    if (p.status === 'CANCELADA' || p.status === 'RENEGOCIADA') return;
    if (renegociarAbertas && p.status === 'ABERTA') return;
    somaExistentesCents += Math.round(Number(p.valor_previsto || 0) * 100);
  });

  if (somaExistentesCents + somaNovasCents > valorLiqCents) {
    throw new Error(
      'VALIDACAO: Soma das parcelas (' + deCentavos_(somaExistentesCents + somaNovasCents) +
      ') excede valor líquido da reserva (' + deCentavos_(valorLiqCents) + ').'
    );
  }

  if (renegociarAbertas) {
    existentes.forEach(function (p) {
      if (p.status === 'ABERTA') {
        atualizarCamposLinhaAba_(ss, 'PARCELAS', p._linha, {
          status: 'RENEGOCIADA', atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      }
    });
  }

  const maiorNum = existentes.reduce(function (m, p) { return Math.max(m, Number(p.numero_parcela || 0)); }, 0);
  const criadas = [];

  parcelasInput.forEach(function (it, idx) {
    const novo = {
      id: novoUuid_(),
      id_reserva: reserva.id,
      numero_parcela: maiorNum + idx + 1,
      tipo_parcela: it.tipo_parcela || (maiorNum === 0 && idx === 0 ? 'SINAL' : 'PARCELA'),
      data_vencimento: it.data_vencimento,
      valor_previsto: deCentavos_(valoresCents[idx]),
      observacoes: it.observacoes || '',
      status: 'ABERTA',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'PARCELAS', novo);
    criadas.push(novo);
  });

  registrarAuditoria_(ss, {
    id_usuario: ctx.usuario.id,
    perfil_usuario: ctx.usuario.perfil,
    aba_entidade: 'PARCELAS',
    id_registro: reserva.id,
    acao: 'CREATE',
    campos_alterados: ['parcelas'],
    valor_anterior: {},
    valor_novo: { qtd_parcelas: criadas.length, valor_total_gerado: deCentavos_(somaNovasCents) },
    motivo_ou_contexto: 'Geração de parcelas da reserva.',
    origem_sessao_id: ctx.sessao.id
  });

  return criadas;
}

function resolverEstadoLiquidacaoInicial_(forma, statusPg, situacaoSolicitada, hoje) {
  const isCartaoOuBoleto = forma === 'CARTAO_CREDITO' || forma === 'BOLETO';
  if (statusPg === 'PENDENTE_CONFERENCIA') {
    if (situacaoSolicitada === 'LIQUIDADO') {
      throw new Error('REGRA_NEGOCIO: Pagamento PENDENTE_CONFERENCIA não pode iniciar como LIQUIDADO.');
    }
    return { situacao_liquidacao: 'A_LIQUIDAR', data_liquidacao_efetiva: '' };
  }
  if (isCartaoOuBoleto) {
    if (situacaoSolicitada === 'LIQUIDADO') {
      throw new Error('REGRA_NEGOCIO: Pagamento em ' + forma + ' deve iniciar como A_LIQUIDAR e ser liquidado via operadora.');
    }
    return { situacao_liquidacao: 'A_LIQUIDAR', data_liquidacao_efetiva: '' };
  }
  const sit = situacaoSolicitada === 'A_LIQUIDAR' ? 'A_LIQUIDAR' : 'LIQUIDADO';
  return {
    situacao_liquidacao: sit,
    data_liquidacao_efetiva: sit === 'LIQUIDADO' ? hoje : ''
  };
}

function registrarPagamento_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(payload.id_reserva, 'id_reserva');
  validarObrigatorio_(payload.chave_idempotencia, 'chave_idempotencia');
  validarObrigatorio_(payload.forma_pagamento, 'forma_pagamento');

  const valorBrutoCents = paraCentavos_(payload.valor_recebido_bruto, 'valor_recebido_bruto', false);
  const taxaOpCents = paraCentavos_(payload.taxa_operadora_valor !== undefined ? payload.taxa_operadora_valor : 0, 'taxa_operadora_valor', true);
  if (taxaOpCents > valorBrutoCents) {
    throw new Error('VALIDACAO: Taxa da operadora não pode superar valor recebido bruto.');
  }

  const statusPg = payload.status || 'CONFIRMADO';
  if (statusPg !== 'CONFIRMADO' && statusPg !== 'PENDENTE_CONFERENCIA') {
    throw new Error('VALIDACAO: Status inicial inválido para pagamento (' + statusPg + ').');
  }

  const forma = String(payload.forma_pagamento).trim();
  const chaveIdemp = String(payload.chave_idempotencia).trim();
  const refExt = String(payload.referencia_externa_transacao || '').trim();
  const hoje = agoraIso_().slice(0, 10);
  const liqInfo = resolverEstadoLiquidacaoInicial_(forma, statusPg, payload.situacao_liquidacao, hoje);

  return executarComLock_(function () {
    const existentes = lerRegistrosAba_(ss, 'PAGAMENTOS', false);
    const jaExiste = existentes.find(function (p) { return p.chave_idempotencia === chaveIdemp; });
    if (jaExiste) {
      const pendExist = lerPendenciasReconciliacao_(ss).find(function (p) {
        return p.id_pagamento === jaExiste.id;
      });
      if (pendExist) {
        throw new Error('OPERACAO_INTERROMPIDA: Pagamento anterior com esta chave possui compensação/reconciliação pendente (' + pendExist.etapas_pendentes.join(', ') + '). Execute recuperação antes de prosseguir.');
      }
      const mesmoBruto = Math.round(Number(jaExiste.valor_recebido_bruto || 0) * 100) === valorBrutoCents;
      const mesmaTaxa = payload.taxa_operadora_valor === undefined ||
        Math.round(Number(jaExiste.taxa_operadora_valor || 0) * 100) === taxaOpCents;
      const mesmaRefExt = !refExt || String(jaExiste.referencia_externa_transacao || '').trim() === refExt;
      if (jaExiste.id_reserva !== payload.id_reserva || !mesmoBruto || jaExiste.forma_pagamento !== forma || !mesmaTaxa || !mesmaRefExt) {
        throw new Error('DUPLICIDADE: chave_idempotencia já utilizada para outro pagamento/valor.');
      }
      if (statusPg === 'CONFIRMADO' && jaExiste.status === 'PENDENTE_CONFERENCIA') {
        throw new Error('OPERACAO_INTERROMPIDA: Pagamento anterior com esta chave encontra-se PENDENTE_CONFERENCIA. Confirme ou recupere operações pendentes antes de prosseguir.');
      }
      const copy = Object.assign({}, jaExiste);
      delete copy._linha;
      return { idempotente: true, pagamento: copy, resumo: obterResumoPagamentoLive_(ss, jaExiste.id) };
    }

    if (refExt) {
      const dupRef = existentes.find(function (p) {
        return p.status !== 'CANCELADO' && String(p.referencia_externa_transacao || '').trim() === refExt;
      });
      if (dupRef) {
        throw new Error('DUPLICIDADE: referencia_externa_transacao já registrada em outro pagamento ativo.');
      }
    }

    const res = buscarPorIdAba_(ss, 'RESERVAS', payload.id_reserva);
    if (!res || ehExcluidoLogico_(res.excluido_logico)) throw new Error('NAO_ENCONTRADO: Reserva inexistente.');
    if (res.status === 'CANCELADA' || res.status === 'EXPIRADA') {
      throw new Error('REGRA_NEGOCIO: Reserva ' + res.status + ' não pode receber pagamento.');
    }

    // Batch read de resumos dos pagamentos ativos da reserva para evitar leituras O(N^2)
    const pgsReserva = existentes.filter(function (p) {
      return p.id_reserva === res.id && p.status !== 'PENDENTE_CONFERENCIA' && p.status !== 'CANCELADO';
    });
    const resumosReserva = obterResumosPagamentosBatch_(ss, pgsReserva);
    const valorLiquidoReservaCents = Math.round(calcularValorLiquidoReservaLive_(ss, res) * 100);

    let jaPagoCents = 0;
    pgsReserva.forEach(function (p) {
      jaPagoCents += resumosReserva[p.id].liquidoClienteCents;
    });
    const saldoContratualCents = Math.max(0, valorLiquidoReservaCents - jaPagoCents);
    if (valorBrutoCents > saldoContratualCents) {
      throw new Error(
        'OVERPAYMENT: Valor pago (' + deCentavos_(valorBrutoCents) +
        ') excede saldo contratual restante (' + deCentavos_(saldoContratualCents) + ') da reserva.'
      );
    }

    // Pré-validação em centavos das alocações acumulando por parcela
    if (Array.isArray(payload.alocacoes) && payload.alocacoes.length > 0) {
      if (statusPg === 'PENDENTE_CONFERENCIA') {
        throw new Error('REGRA_NEGOCIO: Pagamento PENDENTE_CONFERENCIA não pode receber alocações imediatas.');
      }
      validarAlocacoesPrePagamento_(ss, res.id, valorBrutoCents, payload.alocacoes);
    }

    const agora = agoraIso_();
    const idPagamento = novoUuid_();

    const novo = {
      id: idPagamento,
      id_reserva: res.id,
      id_cliente: res.id_cliente,
      chave_idempotencia: chaveIdemp,
      referencia_externa_transacao: refExt,
      data_pagamento: payload.data_pagamento || agora,
      valor_recebido_bruto: deCentavos_(valorBrutoCents),
      forma_pagamento: forma,
      qtd_parcelas_maquininha: Number(payload.qtd_parcelas_maquininha || 1),
      taxa_operadora_valor: deCentavos_(taxaOpCents),
      situacao_liquidacao: liqInfo.situacao_liquidacao,
      data_prevista_liquidacao: payload.data_prevista_liquidacao || hoje,
      data_liquidacao_efetiva: liqInfo.data_liquidacao_efetiva,
      comprovante_drive_file_id: payload.comprovante_drive_file_id || '',
      status: statusPg,
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    const linhaPg = inserirRegistroAba_(ss, 'PAGAMENTOS', novo);

    let alocacoesCriadas = [];
    if (statusPg === 'CONFIRMADO') {
      try {
        if (Array.isArray(payload.alocacoes) && payload.alocacoes.length > 0) {
          alocacoesCriadas = alocarPagamentoEmParcelasInterno_(ss, ctx, idPagamento, payload.alocacoes, agora);
        } else if (payload.alocar_automaticamente) {
          alocacoesCriadas = alocarPagamentoFifoInterno_(ss, ctx, idPagamento, res.id, agora);
        }
        atualizarStatusFinanceiroReserva_(ss, res.id, ctx.usuario.id, agora);
        registrarAuditoria_(ss, {
          id_usuario: ctx.usuario.id,
          perfil_usuario: ctx.usuario.perfil,
          aba_entidade: 'PAGAMENTOS',
          id_registro: idPagamento,
          acao: 'CREATE',
          campos_alterados: ['valor_recebido_bruto', 'taxa_operadora_valor', 'situacao_liquidacao', 'status'],
          valor_anterior: {},
          valor_novo: novo,
          motivo_ou_contexto: 'Registro de pagamento de cliente.',
          origem_sessao_id: ctx.sessao.id
        });
      } catch (errPos) {
        compensarFalhaPosPagamento_(ss, ctx, idPagamento, linhaPg, res.id, statusPg, agora, errPos, 'Pagamento marcado como PENDENTE_CONFERENCIA por falha pós-inserção.');
        throw errPos;
      }
    } else {
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'PAGAMENTOS',
        id_registro: idPagamento,
        acao: 'CREATE',
        campos_alterados: ['valor_recebido_bruto', 'taxa_operadora_valor', 'situacao_liquidacao', 'status'],
        valor_anterior: {},
        valor_novo: novo,
        motivo_ou_contexto: 'Registro de pagamento pendente de conferência.',
        origem_sessao_id: ctx.sessao.id
      });
    }

    SpreadsheetApp.flush();
    return {
      idempotente: false,
      pagamento: novo,
      alocacoes: alocacoesCriadas,
      resumo: obterResumoPagamentoLive_(ss, idPagamento)
    };
  });
}

function confirmarPagamentoPendente_(ss, ctx, idPagamento, payload) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(idPagamento, 'id_pagamento');
  const opts = payload || {};

  return executarComLock_(function () {
    const pg = buscarPorIdAba_(ss, 'PAGAMENTOS', idPagamento);
    if (!pg || ehExcluidoLogico_(pg.excluido_logico)) throw new Error('NAO_ENCONTRADO: Pagamento inexistente.');

    const pendPg = lerPendenciasReconciliacao_(ss).find(function (p) {
      return p.id_pagamento === pg.id;
    });
    if (pendPg) {
      throw new Error('OPERACAO_INTERROMPIDA: Pagamento possui compensação/reconciliação pendente (' + pendPg.etapas_pendentes.join(', ') + '). Execute recuperação antes de confirmar.');
    }

    if (pg.status === 'CONFIRMADO') {
      return { idempotente: true, resumo: obterResumoPagamentoLive_(ss, pg.id) };
    }
    if (pg.status !== 'PENDENTE_CONFERENCIA') {
      throw new Error('TRANSICAO_INVALIDA: Pagamento no status ' + pg.status + ' não pode ser confirmado.');
    }

    const res = buscarPorIdAba_(ss, 'RESERVAS', pg.id_reserva);
    if (!res || ehExcluidoLogico_(res.excluido_logico) || res.status === 'CANCELADA' || res.status === 'EXPIRADA') {
      throw new Error('REGRA_NEGOCIO: Reserva inativa não permite confirmação de pagamento.');
    }

    const existentes = lerRegistrosAba_(ss, 'PAGAMENTOS', false).filter(function (p) {
      return p.id_reserva === res.id && p.status !== 'PENDENTE_CONFERENCIA' && p.status !== 'CANCELADO';
    });
    const resumosReserva = obterResumosPagamentosBatch_(ss, existentes);
    let jaPagoCents = 0;
    existentes.forEach(function (p) { jaPagoCents += resumosReserva[p.id].liquidoClienteCents; });
    const valorLiqReservaCents = Math.round(calcularValorLiquidoReservaLive_(ss, res) * 100);
    const brutoCents = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
    const saldoCents = Math.max(0, valorLiqReservaCents - jaPagoCents);

    if (brutoCents > saldoCents) {
      throw new Error('OVERPAYMENT: Confirmação excede saldo contratual restante (' + deCentavos_(saldoCents) + ').');
    }

    if (Array.isArray(opts.alocacoes) && opts.alocacoes.length > 0) {
      validarAlocacoesPrePagamento_(ss, res.id, brutoCents, opts.alocacoes);
    }

    const agora = agoraIso_();
    const hoje = agora.slice(0, 10);
    const liqInfo = resolverEstadoLiquidacaoInicial_(pg.forma_pagamento, 'CONFIRMADO', opts.situacao_liquidacao, hoje);

    atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pg._linha, {
      status: 'CONFIRMADO',
      situacao_liquidacao: liqInfo.situacao_liquidacao,
      data_liquidacao_efetiva: liqInfo.data_liquidacao_efetiva,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });

    let alocacoesCriadas = [];
    try {
      if (Array.isArray(opts.alocacoes) && opts.alocacoes.length > 0) {
        alocacoesCriadas = alocarPagamentoEmParcelasInterno_(ss, ctx, pg.id, opts.alocacoes, agora);
      } else if (opts.alocar_automaticamente) {
        alocacoesCriadas = alocarPagamentoFifoInterno_(ss, ctx, pg.id, res.id, agora);
      }
      atualizarStatusFinanceiroReserva_(ss, res.id, ctx.usuario.id, agora);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'PAGAMENTOS',
        id_registro: pg.id,
        acao: 'UPDATE',
        campos_alterados: ['status', 'situacao_liquidacao'],
        valor_anterior: { status: pg.status, situacao_liquidacao: pg.situacao_liquidacao },
        valor_novo: { status: 'CONFIRMADO', situacao_liquidacao: liqInfo.situacao_liquidacao },
        motivo_ou_contexto: opts.motivo || 'Confirmação de pagamento pendente.',
        origem_sessao_id: ctx.sessao.id
      });
    } catch (errConf) {
      compensarFalhaPosPagamento_(ss, ctx, pg.id, pg._linha, res.id, pg.status, agora, errConf, 'Confirmação revertida para PENDENTE_CONFERENCIA por falha pós-atualização.');
      throw errConf;
    }

    SpreadsheetApp.flush();
    return { idempotente: false, alocacoes: alocacoesCriadas, resumo: obterResumoPagamentoLive_(ss, pg.id) };
  });
}

function cancelarPagamento_(ss, ctx, idPagamento, motivo) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(idPagamento, 'id_pagamento');

  return executarComLock_(function () {
    const pendPg = lerPendenciasReconciliacao_(ss).find(function (p) {
      return p.id_pagamento === idPagamento;
    });
    if (pendPg) {
      throw new Error('OPERACAO_INTERROMPIDA: Pagamento possui compensação/reconciliação pendente (' + pendPg.etapas_pendentes.join(', ') + '). Execute recuperação antes de cancelar.');
    }
    const resumo = obterResumoPagamentoLive_(ss, idPagamento);
    const pg = resumo.pagamento;
    if (pg.status === 'CANCELADO') {
      return { idempotente: true, resumo: resumo };
    }
    if (pg.status !== 'PENDENTE_CONFERENCIA' && pg.status !== 'CONFIRMADO') {
      throw new Error('TRANSICAO_INVALIDA: Pagamento no status ' + pg.status + ' não pode ser cancelado.');
    }
    if (resumo.totalEstornadoCents > 0 || resumo.totalAlocadoCents > 0) {
      throw new Error('REGRA_NEGOCIO: Pagamento com alocações ou estornos deve ser tratado por estorno.');
    }

    const agora = agoraIso_();
    atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pg._linha, {
      status: 'CANCELADO',
      situacao_liquidacao: 'CANCELADO',
      data_liquidacao_efetiva: '',
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });
    atualizarStatusFinanceiroReserva_(ss, pg.id_reserva, ctx.usuario.id, agora);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PAGAMENTOS',
      id_registro: pg.id,
      acao: 'CANCEL',
      campos_alterados: ['status', 'situacao_liquidacao'],
      valor_anterior: { status: pg.status, situacao_liquidacao: pg.situacao_liquidacao },
      valor_novo: { status: 'CANCELADO', situacao_liquidacao: 'CANCELADO' },
      motivo_ou_contexto: motivo || 'Cancelamento de pagamento não alocado.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return { idempotente: false, resumo: obterResumoPagamentoLive_(ss, pg.id) };
  });
}

function liquidarPagamentoOperadora_(ss, ctx, idPagamento, dataLiquidacaoEfetiva) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(idPagamento, 'id_pagamento');

  return executarComLock_(function () {
    const pg = buscarPorIdAba_(ss, 'PAGAMENTOS', idPagamento);
    if (!pg || ehExcluidoLogico_(pg.excluido_logico)) throw new Error('NAO_ENCONTRADO: Pagamento inexistente.');
    if (pg.status === 'CANCELADO' || pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'ESTORNADO_INTEGRAL') {
      throw new Error('REGRA_NEGOCIO: Pagamento no status ' + pg.status + ' não pode ser liquidado.');
    }
    if (pg.situacao_liquidacao === 'LIQUIDADO') {
      return Object.assign({ idempotente: true }, obterResumoPagamentoLive_(ss, idPagamento));
    }

    const agora = agoraIso_();
    const dataLiq = dataLiquidacaoEfetiva || agora.slice(0, 10);
    atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pg._linha, {
      situacao_liquidacao: 'LIQUIDADO',
      data_liquidacao_efetiva: dataLiq,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PAGAMENTOS',
      id_registro: idPagamento,
      acao: 'UPDATE',
      campos_alterados: ['situacao_liquidacao', 'data_liquidacao_efetiva'],
      valor_anterior: { situacao_liquidacao: pg.situacao_liquidacao },
      valor_novo: { situacao_liquidacao: 'LIQUIDADO', data_liquidacao_efetiva: dataLiq },
      motivo_ou_contexto: 'Liquidação financeira pela operadora de cartão/boleto.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return Object.assign({ idempotente: false }, obterResumoPagamentoLive_(ss, idPagamento));
  });
}

function alocarPagamentoEmParcelas_(ss, ctx, idPagamento, itensAlocacao) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(idPagamento, 'id_pagamento');
  if (!Array.isArray(itensAlocacao) || itensAlocacao.length === 0) {
    throw new Error('VALIDACAO: Informe ao menos uma parcela para alocação.');
  }

  return executarComLock_(function () {
    const agora = agoraIso_();
    const criadas = alocarPagamentoEmParcelasInterno_(ss, ctx, idPagamento, itensAlocacao, agora);
    const pg = buscarPorIdAba_(ss, 'PAGAMENTOS', idPagamento);
    atualizarStatusFinanceiroReserva_(ss, pg.id_reserva, ctx.usuario.id, agora);
    SpreadsheetApp.flush();
    return { alocacoes: criadas, resumo_pagamento: obterResumoPagamentoLive_(ss, idPagamento) };
  });
}

function alocarPagamentoFifoInterno_(ss, ctx, idPagamento, idReserva, agora) {
  const resumo = obterResumoPagamentoLive_(ss, idPagamento);
  let disponivelCents = resumo.creditoNaoAlocadoCents;
  if (disponivelCents <= 0) return [];

  const alocsTodas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
  const parcelasAbertas = lerRegistrosAba_(ss, 'PARCELAS', false)
    .filter(function (p) { return p.id_reserva === idReserva && (p.status === 'ABERTA' || p.status === 'PARCIAL'); })
    .sort(function (a, b) { return Number(a.numero_parcela) - Number(b.numero_parcela); });

  const itens = [];
  parcelasAbertas.forEach(function (p) {
    if (disponivelCents <= 0) return;
    const saldoPcCents = obterSaldoParcelaLive_(ss, p.id, alocsTodas).saldoCents;
    if (saldoPcCents <= 0) return;
    const alocarCents = Math.min(disponivelCents, saldoPcCents);
    itens.push({ id_parcela: p.id, valor: deCentavos_(alocarCents), observacoes: 'Alocação automática FIFO' });
    disponivelCents -= alocarCents;
  });

  if (itens.length === 0) return [];
  return alocarPagamentoEmParcelasInterno_(ss, ctx, idPagamento, itens, agora);
}

function alocarPagamentoEmParcelasInterno_(ss, ctx, idPagamento, itensAlocacao, agora) {
  const resumoPg = obterResumoPagamentoLive_(ss, idPagamento);
  const pg = resumoPg.pagamento;
  if (pg.status !== 'CONFIRMADO' && pg.status !== 'PARCIALMENTE_ESTORNADO') {
    throw new Error('REGRA_NEGOCIO: Somente pagamentos confirmados podem ser alocados em parcelas.');
  }

  // 1. Pré-validação completa acumulando por parcela ANTES de escrever qualquer linha
  const alocsExistentes = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
  const infoParcelasMap = {};
  const acumuladoSolicitadoCents = {};
  let somaTotalCents = 0;

  const itensNorm = itensAlocacao.map(function (item) {
    validarObrigatorio_(item.id_parcela, 'alocacoes[].id_parcela');
    const valorCents = paraCentavos_(item.valor, 'alocacoes[].valor', false);

    if (!infoParcelasMap[item.id_parcela]) {
      const pcInfo = obterSaldoParcelaLive_(ss, item.id_parcela, alocsExistentes);
      const pc = pcInfo.parcela;
      if (pc.id_reserva !== pg.id_reserva) {
        throw new Error('REGRA_NEGOCIO: Parcela pertence a outra reserva.');
      }
      if (pc.status === 'CANCELADA' || pc.status === 'RENEGOCIADA' || pc.status === 'QUITADA') {
        throw new Error('REGRA_NEGOCIO: Parcela com status ' + pc.status + ' não aceita alocação.');
      }
      infoParcelasMap[item.id_parcela] = pcInfo;
      acumuladoSolicitadoCents[item.id_parcela] = 0;
    }

    const pcInfoRef = infoParcelasMap[item.id_parcela];
    const novoAcum = acumuladoSolicitadoCents[item.id_parcela] + valorCents;
    if (novoAcum > pcInfoRef.saldoCents) {
      throw new Error(
        'EXCESSO_PARCELA: Soma das alocações (' + deCentavos_(novoAcum) +
        ') excede saldo da parcela (' + pcInfoRef.saldo + ').'
      );
    }
    acumuladoSolicitadoCents[item.id_parcela] = novoAcum;
    somaTotalCents += valorCents;

    return {
      id_parcela: item.id_parcela,
      valorCents: valorCents,
      observacoes: item.observacoes || ''
    };
  });

  if (somaTotalCents > resumoPg.creditoNaoAlocadoCents) {
    throw new Error(
      'SALDO_PAGAMENTO_INSUFICIENTE: Tentativa de alocar ' + deCentavos_(somaTotalCents) +
      ' com apenas ' + resumoPg.creditoNaoAlocado + ' disponível.'
    );
  }

  // 2. Execução com trilha para rollback/compensação caso haja falha no meio do lote
  const criadas = [];
  const linhasCriadas = [];
  const snapshotsParcelas = {};
  const alocadoAtualParcelaCents = {};

  Object.keys(infoParcelasMap).forEach(function (idPc) {
    const info = infoParcelasMap[idPc];
    snapshotsParcelas[idPc] = { linha: info.parcela._linha, statusOriginal: info.parcela.status };
    alocadoAtualParcelaCents[idPc] = info.alocadoCents;
  });

  try {
    itensNorm.forEach(function (it) {
      const pcInfo = infoParcelasMap[it.id_parcela];
      const mov = {
        id: novoUuid_(),
        id_pagamento: idPagamento,
        id_parcela: pcInfo.parcela.id,
        id_reserva: pg.id_reserva,
        tipo_movimento: 'ALOCACAO',
        id_alocacao_origem: '',
        id_estorno_pagamento: '',
        valor_efeito_liquido: deCentavos_(it.valorCents),
        data_movimento: agora,
        observacoes: it.observacoes,
        motivo_reversao: '',
        status: 'CONFIRMADA',
        criado_em: agora,
        atualizado_em: agora,
        criado_por: ctx.usuario.id,
        atualizado_por: ctx.usuario.id,
        excluido_logico: false,
        excluido_em: '',
        excluido_por: ''
      };
      const linhaMov = inserirRegistroAba_(ss, 'ALOCACOES_PAGAMENTO', mov);
      linhasCriadas.push(linhaMov);
      criadas.push(mov);

      alocadoAtualParcelaCents[it.id_parcela] += it.valorCents;
      const saldoRestanteCents = Math.max(0, pcInfo.previstoCents - alocadoAtualParcelaCents[it.id_parcela]);
      const novoStatusPc = saldoRestanteCents === 0 ? 'QUITADA' : 'PARCIAL';
      atualizarCamposLinhaAba_(ss, 'PARCELAS', pcInfo.parcela._linha, {
        status: novoStatusPc, atualizado_em: agora, atualizado_por: ctx.usuario.id
      });
    });
  } catch (errBatch) {
    // Compensação rastreável preservando histórico (status CANCELADA, excluido_logico=false) sem mascarar falhas de rollback
    const falhasRb = [];
    const etapasRb = [];
    linhasCriadas.forEach(function (lMov) {
      try {
        atualizarCamposLinhaAba_(ss, 'ALOCACOES_PAGAMENTO', lMov, {
          status: 'CANCELADA',
          motivo_reversao: 'Rollback por falha parcial no lote de alocação.',
          atualizado_em: agora,
          atualizado_por: ctx.usuario.id
        });
      } catch (eRev) {
        falhasRb.push('REVERTER_ALOCACAO(' + lMov + '): ' + (eRev && eRev.message ? eRev.message : eRev));
        if (etapasRb.indexOf('REVERTER_ALOCACOES') === -1) etapasRb.push('REVERTER_ALOCACOES');
      }
    });
    Object.keys(snapshotsParcelas).forEach(function (idPc) {
      try {
        const snap = snapshotsParcelas[idPc];
        atualizarCamposLinhaAba_(ss, 'PARCELAS', snap.linha, {
          status: snap.statusOriginal,
          atualizado_em: agora,
          atualizado_por: ctx.usuario.id
        });
      } catch (ePc) {
        falhasRb.push('RESTAURAR_PARCELA(' + idPc + '): ' + (ePc && ePc.message ? ePc.message : ePc));
        if (etapasRb.indexOf('RESTAURAR_PARCELAS') === -1) etapasRb.push('RESTAURAR_PARCELAS');
      }
    });
    if (falhasRb.length > 0) {
      salvarPendenciaReconciliacao_(ss, {
        tipo: 'ROLLBACK_ALOCACAO_INCOMPLETO',
        id_registro: idPagamento,
        id_pagamento: idPagamento,
        id_reserva: pg.id_reserva,
        parcelas_afetadas: Object.keys(snapshotsParcelas),
        etapas_pendentes: etapasRb,
        requer_reconciliacao: 'AUTOMATICA_OU_MANUAL',
        erro_origem: errBatch && errBatch.message ? errBatch.message : String(errBatch),
        ultimo_erro: falhasRb.join(' | ')
      });
      throw new Error(
        'ERRO_INTEGRIDADE: Rollback parcial no lote de alocação (' + idPagamento + ') — etapas pendentes [' +
        etapasRb.join(', ') + ']. Erro original: ' + (errBatch && errBatch.message ? errBatch.message : errBatch) +
        ' | Falhas rollback: ' + falhasRb.join(' | ')
      );
    }
    throw errBatch;
  }

  registrarAuditoria_(ss, {
    id_usuario: ctx.usuario.id,
    perfil_usuario: ctx.usuario.perfil,
    aba_entidade: 'ALOCACOES_PAGAMENTO',
    id_registro: idPagamento,
    acao: 'ALOCACAO',
    campos_alterados: ['valor_efeito_liquido'],
    valor_anterior: {},
    valor_novo: { qtd_alocacoes: criadas.length, valor_total_alocado: deCentavos_(somaTotalCents) },
    motivo_ou_contexto: 'Alocação de pagamento em parcelas.',
    origem_sessao_id: ctx.sessao.id
  });

  return criadas;
}

/**
 * Estorno recuperável em duas fases com integridade referencial garantida:
 * 1) Insere ESTORNOS_PAGAMENTOS primeiro em status 'PENDENTE' (garantindo FK válida em ALOCACOES_PAGAMENTO)
 * 2) Gera reversões LIFO ou manuais (acumulando múltiplas linhas sobre mesma alocação em centavos)
 * 3) Atualiza PARCELAS afetadas, promove ESTORNOS_PAGAMENTOS para 'CONFIRMADO' e recalcula PAGAMENTOS + RESERVAS
 * 4) Em caso de erro no meio do processo, executa compensação automática marcando intenção como CANCELADO
 */
function estornarPagamento_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:estornar');
  validarObrigatorio_(payload.id_pagamento, 'id_pagamento');
  validarObrigatorio_(payload.chave_idempotencia, 'chave_idempotencia');
  validarObrigatorio_(payload.motivo_estorno, 'motivo_estorno');
  validarObrigatorio_(payload.forma_devolucao, 'forma_devolucao');

  const valorEstornoCents = paraCentavos_(payload.valor_estorno, 'valor_estorno', false);
  const chaveIdemp = String(payload.chave_idempotencia).trim();
  const formaDev = String(payload.forma_devolucao).trim();

  return executarComLock_(function () {
    const estornosExist = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
    const jaExiste = estornosExist.find(function (e) { return e.chave_idempotencia === chaveIdemp; });
    if (jaExiste) {
      if (jaExiste.status === 'PENDENTE') {
        throw new Error('OPERACAO_INTERROMPIDA: Estorno anterior com esta chave encontra-se PENDENTE. Execute recuperação antes de prosseguir.');
      }
      if (jaExiste.status === 'CANCELADO') {
        throw new Error('OPERACAO_INTERROMPIDA: Estorno anterior com esta chave foi CANCELADO após falha/recuperação. Utilize nova chave_idempotencia.');
      }
      const mesmoVal = Math.round(Number(jaExiste.valor_estorno || 0) * 100) === valorEstornoCents;
      if (jaExiste.id_pagamento !== payload.id_pagamento || !mesmoVal || jaExiste.forma_devolucao !== formaDev) {
        throw new Error('DUPLICIDADE: chave_idempotencia de estorno já utilizada com payload divergente.');
      }
      const c = Object.assign({}, jaExiste);
      delete c._linha;
      return { idempotente: true, estorno: c, resumo_pagamento: obterResumoPagamentoLive_(ss, jaExiste.id_pagamento) };
    }

    const resumo = obterResumoPagamentoLive_(ss, payload.id_pagamento);
    const pg = resumo.pagamento;
    if (pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO' || pg.status === 'ESTORNADO_INTEGRAL') {
      throw new Error('REGRA_NEGOCIO: Pagamento no status ' + pg.status + ' não pode ser estornado.');
    }
    if (valorEstornoCents > resumo.liquidoClienteCents) {
      throw new Error(
        'ESTORNO_EXCEDENTE: Valor de estorno (' + deCentavos_(valorEstornoCents) +
        ') supera saldo líquido disponível (' + resumo.liquidoCliente + ').'
      );
    }

    // Pré-planejamento e validação integral em centavos antes de qualquer escrita
    const necessarioReverterCents = Math.max(0, valorEstornoCents - resumo.creditoNaoAlocadoCents);
    const temReversoesManuais = Array.isArray(payload.reversoes) && payload.reversoes.length > 0;
    let planoReversao = [];

    if (necessarioReverterCents > 0 || temReversoesManuais) {
      const todosMovs = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false).filter(function (a) {
        return a.id_pagamento === pg.id && a.status === 'CONFIRMADA';
      });
      const alocOrigens = todosMovs.filter(function (a) { return a.tipo_movimento === 'ALOCACAO'; });

      const saldoPorOrigemCents = {};
      alocOrigens.forEach(function (orig) {
        let revSumCents = 0;
        todosMovs.forEach(function (m) {
          if (m.id_alocacao_origem === orig.id) {
            revSumCents += Math.round(Number(m.valor_efeito_liquido || 0) * 100);
          }
        });
        const origCents = Math.round(Number(orig.valor_efeito_liquido || 0) * 100);
        saldoPorOrigemCents[orig.id] = Math.max(0, origCents + revSumCents);
      });

      if (Array.isArray(payload.reversoes) && payload.reversoes.length > 0) {
        let somaPlanoCents = 0;
        const usadoOrigemCents = {};
        payload.reversoes.forEach(function (rv) {
          const valRvCents = paraCentavos_(rv.valor, 'reversoes[].valor', false);
          const orig = alocOrigens.find(function (a) { return a.id === rv.id_alocacao_origem; });
          if (!orig) throw new Error('NAO_ENCONTRADO: Alocação origem inválida: ' + rv.id_alocacao_origem);

          const jaUsado = usadoOrigemCents[orig.id] || 0;
          const saldoOrigCents = saldoPorOrigemCents[orig.id] || 0;
          const saldoRestanteOrigCents = Math.max(0, saldoOrigCents - jaUsado);
          if (valRvCents > saldoRestanteOrigCents) {
            throw new Error(
              'REVERSAO_EXCEDENTE: Reversão acumulada (' + deCentavos_(jaUsado + valRvCents) +
              ') excede saldo ativo da alocação (' + deCentavos_(saldoOrigCents) + ').'
            );
          }
          usadoOrigemCents[orig.id] = jaUsado + valRvCents;
          const ehTotal = (jaUsado + valRvCents) === saldoOrigCents;
          planoReversao.push({ orig: orig, valorCents: valRvCents, ehTotal: ehTotal });
          somaPlanoCents += valRvCents;
        });
        if (somaPlanoCents !== necessarioReverterCents) {
          throw new Error(
            'REVERSAO_DIVERGENTE: Soma das reversões (' + deCentavos_(somaPlanoCents) +
            ') deve igualar valor alocado a estornar (' + deCentavos_(necessarioReverterCents) + ').'
          );
        }
      } else {
        // Reversão automática LIFO
        let faltaCents = necessarioReverterCents;
        for (var i = alocOrigens.length - 1; i >= 0 && faltaCents > 0; i--) {
          const orig = alocOrigens[i];
          const saldoOrigCents = saldoPorOrigemCents[orig.id] || 0;
          if (saldoOrigCents <= 0) continue;
          const valRvCents = Math.min(faltaCents, saldoOrigCents);
          planoReversao.push({ orig: orig, valorCents: valRvCents, ehTotal: valRvCents === saldoOrigCents });
          faltaCents -= valRvCents;
        }
        if (faltaCents > 0) {
          throw new Error('ERRO_INTEGRIDADE: Saldo ativo de alocações insuficiente para cobrir estorno.');
        }
      }
    }

    const agora = agoraIso_();
    const idEstorno = novoUuid_();

    // Fase 1: Grava intenção em ESTORNOS_PAGAMENTOS primeiro (FK passa a existir antes de inserir ALOCACOES_PAGAMENTO)
    const novoEstorno = {
      id: idEstorno,
      id_pagamento: pg.id,
      id_reserva: pg.id_reserva,
      chave_idempotencia: chaveIdemp,
      data_estorno: payload.data_estorno || agora,
      valor_estorno: deCentavos_(valorEstornoCents),
      motivo_estorno: String(payload.motivo_estorno).trim(),
      forma_devolucao: formaDev,
      comprovante_drive_file_id: payload.comprovante_drive_file_id || '',
      status: 'PENDENTE',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    const linhaEstorno = inserirRegistroAba_(ss, 'ESTORNOS_PAGAMENTOS', novoEstorno);

    const reversoesCriadas = [];
    const linhasReversoes = [];
    const parcelasSnapshots = {};

    try {
      // Fase 2: Inserir movimentos de reversão vinculados ao estorno
      planoReversao.forEach(function (item) {
        const movRev = {
          id: novoUuid_(),
          id_pagamento: pg.id,
          id_parcela: item.orig.id_parcela,
          id_reserva: pg.id_reserva,
          tipo_movimento: item.ehTotal ? 'REVERSAO_TOTAL' : 'REVERSAO_PARCIAL',
          id_alocacao_origem: item.orig.id,
          id_estorno_pagamento: idEstorno,
          valor_efeito_liquido: -deCentavos_(item.valorCents),
          data_movimento: agora,
          observacoes: 'Reversão vinculada a estorno ' + idEstorno,
          motivo_reversao: novoEstorno.motivo_estorno,
          status: 'CONFIRMADA',
          criado_em: agora,
          atualizado_em: agora,
          criado_por: ctx.usuario.id,
          atualizado_por: ctx.usuario.id,
          excluido_logico: false,
          excluido_em: '',
          excluido_por: ''
        };
        const linhaMov = inserirRegistroAba_(ss, 'ALOCACOES_PAGAMENTO', movRev);
        linhasReversoes.push(linhaMov);
        reversoesCriadas.push(movRev);
        if (!parcelasSnapshots[item.orig.id_parcela]) {
          const pcOrig = buscarPorIdAba_(ss, 'PARCELAS', item.orig.id_parcela);
          if (pcOrig) {
            parcelasSnapshots[pcOrig.id] = { linha: pcOrig._linha, statusOriginal: pcOrig.status };
          }
        }
      });

      // Fase 3: Recalcular parcelas afetadas
      const alocsAtualizadas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
      Object.keys(parcelasSnapshots).forEach(function (idPc) {
        const pcInfo = obterSaldoParcelaLive_(ss, idPc, alocsAtualizadas);
        if (pcInfo.parcela.status === 'CANCELADA' || pcInfo.parcela.status === 'RENEGOCIADA') return;
        const statusPc = pcInfo.saldoCents === 0
          ? 'QUITADA'
          : (pcInfo.alocadoCents > 0 ? 'PARCIAL' : 'ABERTA');
        atualizarCamposLinhaAba_(ss, 'PARCELAS', pcInfo.parcela._linha, {
          status: statusPc, atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      });

      // Fase 4: Promover estorno para CONFIRMADO e atualizar PAGAMENTOS + RESERVAS
      atualizarCamposLinhaAba_(ss, 'ESTORNOS_PAGAMENTOS', linhaEstorno, {
        status: 'CONFIRMADO',
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      });
      novoEstorno.status = 'CONFIRMADO';

      const liquidoAposCents = Math.max(0, resumo.liquidoClienteCents - valorEstornoCents);
      atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pg._linha, {
        status: liquidoAposCents === 0 ? 'ESTORNADO_INTEGRAL' : 'PARCIALMENTE_ESTORNADO',
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      });

      atualizarStatusFinanceiroReserva_(ss, pg.id_reserva, ctx.usuario.id, agora);

      const liquidoApos = deCentavos_(liquidoAposCents);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'ESTORNOS_PAGAMENTOS',
        id_registro: idEstorno,
        acao: 'ESTORNO',
        campos_alterados: ['valor_estorno', 'motivo_estorno', 'reversoes', 'status'],
        valor_anterior: { liquido_anterior: resumo.liquidoCliente },
        valor_novo: { valor_estorno: novoEstorno.valor_estorno, liquido_apos: liquidoApos, qtd_reversoes: reversoesCriadas.length },
        motivo_ou_contexto: novoEstorno.motivo_estorno,
        origem_sessao_id: ctx.sessao.id
      });
    } catch (errEst) {
      // Compensação integral preservando histórico (status CANCELADA/CANCELADO, excluido_logico=false) e rastreando falhas
      const falhasEst = [];
      const etapasEst = [];
      let revEstOk = true;
      let parcEstOk = true;
      let pgEstOk = true;
      let estCancelOk = false;
      let resEstOk = false;

      linhasReversoes.forEach(function (lr) {
        try {
          atualizarCamposLinhaAba_(ss, 'ALOCACOES_PAGAMENTO', lr, {
            status: 'CANCELADA',
            motivo_reversao: 'Rollback por falha na confirmação do estorno.',
            atualizado_em: agora,
            atualizado_por: ctx.usuario.id
          });
        } catch (eRev) {
          revEstOk = false;
          falhasEst.push('REVERTER_MOV_ESTORNO(' + lr + '): ' + (eRev && eRev.message ? eRev.message : eRev));
          if (etapasEst.indexOf('REVERTER_REVERSOES_ESTORNO') === -1) etapasEst.push('REVERTER_REVERSOES_ESTORNO');
        }
      });

      Object.keys(parcelasSnapshots).forEach(function (idPc) {
        try {
          const snap = parcelasSnapshots[idPc];
          atualizarCamposLinhaAba_(ss, 'PARCELAS', snap.linha, {
            status: snap.statusOriginal,
            atualizado_em: agora,
            atualizado_por: ctx.usuario.id
          });
        } catch (ePc) {
          parcEstOk = false;
          falhasEst.push('RESTAURAR_PARCELA(' + idPc + '): ' + (ePc && ePc.message ? ePc.message : ePc));
          if (etapasEst.indexOf('RESTAURAR_PARCELAS') === -1) etapasEst.push('RESTAURAR_PARCELAS');
        }
      });

      try {
        atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pg._linha, {
          status: pg.status,
          atualizado_em: agora,
          atualizado_por: ctx.usuario.id
        });
      } catch (ePg) {
        pgEstOk = false;
        falhasEst.push('RESTAURAR_PAGAMENTO(' + pg.id + '): ' + (ePg && ePg.message ? ePg.message : ePg));
        etapasEst.push('RESTAURAR_PAGAMENTO');
      }

      if (revEstOk && parcEstOk && pgEstOk) {
        try {
          atualizarCamposLinhaAba_(ss, 'ESTORNOS_PAGAMENTOS', linhaEstorno, {
            status: 'CANCELADO',
            atualizado_em: agora,
            atualizado_por: ctx.usuario.id
          });
          novoEstorno.status = 'CANCELADO';
          estCancelOk = true;
        } catch (eEstUp) {
          falhasEst.push('CANCELAR_ESTORNO(' + idEstorno + '): ' + (eEstUp && eEstUp.message ? eEstUp.message : eEstUp));
          etapasEst.push('CANCELAR_ESTORNO');
        }
      } else {
        novoEstorno.status = 'PENDENTE';
        etapasEst.push('CANCELAR_ESTORNO');
      }

      if (estCancelOk) {
        try {
          atualizarStatusFinanceiroReserva_(ss, pg.id_reserva, ctx.usuario.id, agora);
          resEstOk = true;
        } catch (eRes) {
          falhasEst.push('SINCRONIZAR_RESERVA(' + pg.id_reserva + '): ' + (eRes && eRes.message ? eRes.message : eRes));
          etapasEst.push('SINCRONIZAR_RESERVA');
        }
      } else {
        etapasEst.push('SINCRONIZAR_RESERVA');
      }

      if (falhasEst.length > 0) {
        salvarPendenciaReconciliacao_(ss, {
          tipo: 'COMPENSACAO_ESTORNO',
          id_registro: idEstorno,
          id_estorno: idEstorno,
          id_pagamento: pg.id,
          id_reserva: pg.id_reserva,
          parcelas_afetadas: Object.keys(parcelasSnapshots),
          etapas_pendentes: etapasEst,
          status_pagamento_alvo: pg.status,
          requer_reconciliacao: 'AUTOMATICA_OU_MANUAL',
          erro_origem: errEst && errEst.message ? errEst.message : String(errEst),
          ultimo_erro: falhasEst.join(' | ')
        });
        try { SpreadsheetApp.flush(); } catch (eFlush) {}
        throw new Error(
          'ERRO_INTEGRIDADE: Compensação do estorno ' + idEstorno + ' incompleta (etapas pendentes: ' +
          etapasEst.join(', ') + '). Falhas: ' + falhasEst.join(' | ')
        );
      }

      SpreadsheetApp.flush();
      throw errEst;
    }

    SpreadsheetApp.flush();
    return {
      idempotente: false,
      estorno: novoEstorno,
      reversoes: reversoesCriadas,
      resumo_pagamento: obterResumoPagamentoLive_(ss, pg.id)
    };
  });
}

function validarAlocacoesPrePagamento_(ss, idReserva, valorLimiteCents, alocacoes) {
  const alocsTodas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
  const acumuladoPorParcela = {};
  let somaAlocPreCents = 0;

  alocacoes.forEach(function (al) {
    validarObrigatorio_(al.id_parcela, 'alocacoes[].id_parcela');
    const vAlCents = paraCentavos_(al.valor, 'alocacoes[].valor', false);
    const pcInfoPre = obterSaldoParcelaLive_(ss, al.id_parcela, alocsTodas);
    if (pcInfoPre.parcela.id_reserva !== idReserva) {
      throw new Error('REGRA_NEGOCIO: Parcela pertence a outra reserva.');
    }
    if (pcInfoPre.parcela.status === 'CANCELADA' || pcInfoPre.parcela.status === 'RENEGOCIADA' || pcInfoPre.parcela.status === 'QUITADA') {
      throw new Error('REGRA_NEGOCIO: Parcela com status ' + pcInfoPre.parcela.status + ' não aceita alocação.');
    }
    const novoAcum = (acumuladoPorParcela[al.id_parcela] || 0) + vAlCents;
    if (novoAcum > pcInfoPre.saldoCents) {
      throw new Error('EXCESSO_PARCELA: Alocação acumulada na parcela excede saldo disponível (' + pcInfoPre.saldo + ').');
    }
    acumuladoPorParcela[al.id_parcela] = novoAcum;
    somaAlocPreCents += vAlCents;
  });

  if (somaAlocPreCents > valorLimiteCents) {
    throw new Error('SALDO_PAGAMENTO_INSUFICIENTE: Soma das alocações excede o pagamento.');
  }
}

function recalcularStatusParcelasLista_(ss, idsParcelas, idUsuario, agora) {
  const unicos = {};
  (idsParcelas || []).forEach(function (idPc) {
    if (idPc) unicos[idPc] = true;
  });
  const listaIds = Object.keys(unicos);
  if (listaIds.length === 0) return [];

  const alocsRecalc = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
  const atualizadas = [];
  listaIds.forEach(function (idPc) {
    const pcInfo = obterSaldoParcelaLive_(ss, idPc, alocsRecalc);
    if (pcInfo.parcela.status === 'CANCELADA' || pcInfo.parcela.status === 'RENEGOCIADA') return;
    const statusPc = pcInfo.saldoCents === 0 ? 'QUITADA' : (pcInfo.alocadoCents > 0 ? 'PARCIAL' : 'ABERTA');
    if (pcInfo.parcela.status !== statusPc) {
      atualizarCamposLinhaAba_(ss, 'PARCELAS', pcInfo.parcela._linha, {
        status: statusPc, atualizado_em: agora, atualizado_por: idUsuario
      });
    }
    atualizadas.push(idPc);
  });
  return atualizadas;
}

function reverterAlocacoesOrfasPorPagamento_(ss, idPagamento, idUsuario, agora, motivo, parcelasExtrasIds) {
  const todasAlocsPg = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false).filter(function (a) {
    return a.id_pagamento === idPagamento;
  });
  const alocsAtivas = todasAlocsPg.filter(function (a) {
    return a.status === 'CONFIRMADA';
  });

  const parcelasSet = {};
  todasAlocsPg.forEach(function (a) { if (a.id_parcela) parcelasSet[a.id_parcela] = true; });
  (parcelasExtrasIds || []).forEach(function (idPc) { if (idPc) parcelasSet[idPc] = true; });
  const parcelasAfetadasIds = Object.keys(parcelasSet);

  const revertidasIds = [];
  alocsAtivas.forEach(function (a) {
    try {
      atualizarCamposLinhaAba_(ss, 'ALOCACOES_PAGAMENTO', a._linha, {
        status: 'CANCELADA',
        motivo_reversao: motivo || 'Rollback automático por falha pós-pagamento.',
        atualizado_em: agora,
        atualizado_por: idUsuario
      });
      revertidasIds.push(a.id);
    } catch (errAloc) {
      const e = new Error('Falha ao reverter alocação ' + a.id + ': ' + (errAloc && errAloc.message ? errAloc.message : errAloc));
      e._stage = 'REVERTER_ALOCACOES';
      e._parcelasAfetadas = parcelasAfetadasIds;
      throw e;
    }
  });

  if (parcelasAfetadasIds.length > 0) {
    try {
      recalcularStatusParcelasLista_(ss, parcelasAfetadasIds, idUsuario, agora);
    } catch (errPc) {
      const e = new Error('Falha ao restaurar status das parcelas: ' + (errPc && errPc.message ? errPc.message : errPc));
      e._stage = 'RESTAURAR_PARCELAS';
      e._parcelasAfetadas = parcelasAfetadasIds;
      e._revertidasIds = revertidasIds;
      throw e;
    }
  }

  return {
    revertidasIds: revertidasIds,
    parcelasAfetadasIds: parcelasAfetadasIds
  };
}

function compensarFalhaPosPagamento_(ss, ctx, idPagamento, linhaPg, idReserva, statusAnterior, agora, errPos, motivoCtx) {
  const usuarioId = ctx && ctx.usuario ? ctx.usuario.id : 'SISTEMA';
  const perfilUsuario = ctx && ctx.usuario ? ctx.usuario.perfil : 'SISTEMA';
  const sessaoId = ctx && ctx.sessao ? ctx.sessao.id : '';

  const alocsConhecidas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false).filter(function (a) {
    return a.id_pagamento === idPagamento;
  });
  const parcelasConhecidas = alocsConhecidas
    .map(function (a) { return a.id_parcela; })
    .filter(function (v, idx, arr) { return v && arr.indexOf(v) === idx; });

  const falhas = [];
  const etapasPendentes = [];
  let alocacoesOk = false;
  let parcelasOk = false;
  let pagamentoRestauradoOk = false;
  let reservaSincronizadaOk = false;
  let auditoriaOk = false;

  // Etapa 1: Reverter alocações e restaurar parcelas afetadas
  try {
    const revRes = reverterAlocacoesOrfasPorPagamento_(ss, idPagamento, usuarioId, agora, 'Rollback por falha pós-pagamento.', parcelasConhecidas);
    revRes.parcelasAfetadasIds.forEach(function (idPc) {
      if (parcelasConhecidas.indexOf(idPc) === -1) parcelasConhecidas.push(idPc);
    });
    alocacoesOk = true;
    parcelasOk = true;
  } catch (errRev) {
    const msgRev = errRev && errRev.message ? errRev.message : String(errRev);
    if (errRev && errRev._stage === 'RESTAURAR_PARCELAS') {
      alocacoesOk = true;
      parcelasOk = false;
      etapasPendentes.push('RESTAURAR_PARCELAS');
    } else {
      alocacoesOk = false;
      parcelasOk = false;
      etapasPendentes.push('REVERTER_ALOCACOES', 'RESTAURAR_PARCELAS');
    }
    falhas.push(msgRev);
  }

  // Etapa 2: Somente restaurar PAGAMENTOS para PENDENTE_CONFERENCIA se alocações E parcelas foram integralmente revertidas
  if (alocacoesOk && parcelasOk) {
    try {
      atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', linhaPg, {
        status: 'PENDENTE_CONFERENCIA',
        situacao_liquidacao: 'A_LIQUIDAR',
        data_liquidacao_efetiva: '',
        atualizado_em: agora,
        atualizado_por: usuarioId
      });
      pagamentoRestauradoOk = true;
    } catch (errPg) {
      pagamentoRestauradoOk = false;
      etapasPendentes.push('RESTAURAR_PAGAMENTO', 'SINCRONIZAR_RESERVA');
      falhas.push('Falha ao restaurar pagamento ' + idPagamento + ': ' + (errPg && errPg.message ? errPg.message : errPg));
    }
  } else {
    etapasPendentes.push('RESTAURAR_PAGAMENTO', 'SINCRONIZAR_RESERVA');
  }

  // Etapa 3: Ressincronizar status financeiro da reserva somente após pagamento restaurado
  if (pagamentoRestauradoOk) {
    try {
      atualizarStatusFinanceiroReserva_(ss, idReserva, usuarioId, agora);
      reservaSincronizadaOk = true;
    } catch (errRes) {
      reservaSincronizadaOk = false;
      etapasPendentes.push('SINCRONIZAR_RESERVA');
      falhas.push('Falha ao sincronizar reserva ' + idReserva + ': ' + (errRes && errRes.message ? errRes.message : errRes));
    }
  }

  // Etapa 4: Registrar auditoria sem silenciar eventuais falhas
  const compensacaoCompletaOperacional = alocacoesOk && parcelasOk && pagamentoRestauradoOk && reservaSincronizadaOk;
  try {
    registrarAuditoria_(ss, {
      id_usuario: usuarioId,
      perfil_usuario: perfilUsuario,
      aba_entidade: 'PAGAMENTOS',
      id_registro: idPagamento,
      acao: 'RECONCILIACAO',
      campos_alterados: ['status', 'situacao_liquidacao'],
      valor_anterior: { status: statusAnterior },
      valor_novo: {
        status: pagamentoRestauradoOk ? 'PENDENTE_CONFERENCIA' : statusAnterior,
        situacao_liquidacao: pagamentoRestauradoOk ? 'A_LIQUIDAR' : 'INCONSISTENTE',
        compensacao_completa: compensacaoCompletaOperacional,
        requer_reconciliacao: !compensacaoCompletaOperacional,
        etapas_pendentes: etapasPendentes,
        falhas: falhas,
        erro: String(errPos && errPos.message ? errPos.message : errPos)
      },
      motivo_ou_contexto: compensacaoCompletaOperacional
        ? (motivoCtx || 'Pagamento revertido para PENDENTE_CONFERENCIA por falha pós-inserção.')
        : 'Compensação incompleta pós-falha: operação pendente de reconciliação.',
      origem_sessao_id: sessaoId
    });
    auditoriaOk = true;
  } catch (errAud) {
    auditoriaOk = false;
    etapasPendentes.push('AUDITORIA');
    falhas.push('Falha no registro da auditoria da compensação: ' + (errAud && errAud.message ? errAud.message : errAud));
  }

  const tudoOk = compensacaoCompletaOperacional && auditoriaOk;
  if (!tudoOk) {
    salvarPendenciaReconciliacao_(ss, {
      tipo: 'COMPENSACAO_PAGAMENTO',
      id_registro: idPagamento,
      id_pagamento: idPagamento,
      id_reserva: idReserva,
      parcelas_afetadas: parcelasConhecidas,
      etapas_pendentes: etapasPendentes,
      status_pagamento_alvo: 'PENDENTE_CONFERENCIA',
      requer_reconciliacao: 'AUTOMATICA_OU_MANUAL',
      erro_origem: String(errPos && errPos.message ? errPos.message : errPos),
      ultimo_erro: falhas.join(' | ')
    });
    try { SpreadsheetApp.flush(); } catch (eFlush) {}
    throw new Error(
      'ERRO_INTEGRIDADE: Compensação pós-pagamento incompleta para ' + idPagamento +
      ' (etapas pendentes: ' + etapasPendentes.join(', ') +
      '). Reconciliação obrigatória registrada. Erro original: ' +
      String(errPos && errPos.message ? errPos.message : errPos) +
      ' | Falhas: ' + falhas.join(' | ')
    );
  }

  resolverPendenciaReconciliacao_(ss, 'COMPENSACAO_PAGAMENTO', idPagamento);
  resolverPendenciaReconciliacao_(ss, 'ROLLBACK_ALOCACAO_INCOMPLETO', idPagamento);
  SpreadsheetApp.flush();
}

function recuperarEstornosInterrompidos_(ss, ctxOpcional) {
  return executarComLock_(function () {
    const agora = agoraIso_();
    const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
    const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
    const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

    const estornosTodos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
    const pendEstornos = lerPendenciasReconciliacao_(ss).filter(function (p) {
      return p.tipo === 'COMPENSACAO_ESTORNO';
    });
    const pendPorEstId = {};
    pendEstornos.forEach(function (p) { pendPorEstId[p.id_registro] = p; });

    const alvosMap = {};
    estornosTodos.forEach(function (e) {
      if (e.status === 'PENDENTE' || pendPorEstId[e.id]) {
        alvosMap[e.id] = e;
      }
    });
    pendEstornos.forEach(function (p) {
      if (!alvosMap[p.id_registro]) {
        const found = buscarPorIdAba_(ss, 'ESTORNOS_PAGAMENTOS', p.id_registro);
        if (found) alvosMap[p.id_registro] = found;
      }
    });

    const idsAlvos = Object.keys(alvosMap);
    if (idsAlvos.length === 0) {
      return { total_recuperados: 0, ids_recuperados: [] };
    }

    const alocsTodas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false);
    const idsRecuperados = [];

    idsAlvos.forEach(function (idEst) {
      const est = alvosMap[idEst];
      const pend = pendPorEstId[idEst];
      const movsEstornoTodos = alocsTodas.filter(function (a) {
        return a.id_estorno_pagamento === est.id;
      });
      const movsConfirmadas = movsEstornoTodos.filter(function (a) {
        return a.status === 'CONFIRMADA';
      });
      const parcelasSet = {};
      movsEstornoTodos.forEach(function (mv) { if (mv.id_parcela) parcelasSet[mv.id_parcela] = true; });
      if (pend && Array.isArray(pend.parcelas_afetadas)) {
        pend.parcelas_afetadas.forEach(function (idPc) { if (idPc) parcelasSet[idPc] = true; });
      }
      const parcelasAfetadasIds = Object.keys(parcelasSet);

      try {
        movsConfirmadas.forEach(function (mv) {
          atualizarCamposLinhaAba_(ss, 'ALOCACOES_PAGAMENTO', mv._linha, {
            status: 'CANCELADA',
            motivo_reversao: 'Reversão automática na recuperação de estorno PENDENTE.',
            atualizado_em: agora,
            atualizado_por: usuarioId
          });
        });

        if (parcelasAfetadasIds.length > 0) {
          recalcularStatusParcelasLista_(ss, parcelasAfetadasIds, usuarioId, agora);
        }

        if (pend && pend.id_pagamento && pend.status_pagamento_alvo) {
          const pgAlvo = buscarPorIdAba_(ss, 'PAGAMENTOS', pend.id_pagamento);
          if (pgAlvo && !ehExcluidoLogico_(pgAlvo.excluido_logico) && pgAlvo.status !== pend.status_pagamento_alvo) {
            atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pgAlvo._linha, {
              status: pend.status_pagamento_alvo,
              atualizado_em: agora,
              atualizado_por: usuarioId
            });
          }
        }

        if (est.status !== 'CANCELADO') {
          atualizarCamposLinhaAba_(ss, 'ESTORNOS_PAGAMENTOS', est._linha, {
            status: 'CANCELADO',
            atualizado_em: agora,
            atualizado_por: usuarioId
          });
        }

        if (est.id_reserva) {
          atualizarStatusFinanceiroReserva_(ss, est.id_reserva, usuarioId, agora);
        }

        registrarAuditoria_(ss, {
          id_usuario: usuarioId,
          perfil_usuario: perfilUsuario,
          aba_entidade: 'ESTORNOS_PAGAMENTOS',
          id_registro: est.id,
          acao: 'RECONCILIACAO',
          campos_alterados: ['status'],
          valor_anterior: { status: est.status },
          valor_novo: { status: 'CANCELADO', movs_revertidos: movsConfirmadas.length, recuperacao_completa: true },
          motivo_ou_contexto: 'Recuperação automática integral de estorno interrompido.',
          origem_sessao_id: sessaoId
        });

        resolverPendenciaReconciliacao_(ss, 'COMPENSACAO_ESTORNO', est.id);
        idsRecuperados.push(est.id);
      } catch (errRecEst) {
        salvarPendenciaReconciliacao_(ss, {
          tipo: 'COMPENSACAO_ESTORNO',
          id_registro: est.id,
          id_estorno: est.id,
          id_pagamento: est.id_pagamento,
          id_reserva: est.id_reserva,
          parcelas_afetadas: parcelasAfetadasIds,
          status_pagamento_alvo: pend ? pend.status_pagamento_alvo : '',
          etapas_pendentes: ['RECUPERACAO_ESTORNO'],
          requer_reconciliacao: 'AUTOMATICA_OU_MANUAL',
          ultimo_erro: errRecEst && errRecEst.message ? errRecEst.message : String(errRecEst)
        });
        throw new Error('ERRO_INTEGRIDADE: Falha na recuperação do estorno ' + est.id + ': ' + (errRecEst && errRecEst.message ? errRecEst.message : errRecEst));
      }
    });

    SpreadsheetApp.flush();
    return { total_recuperados: idsRecuperados.length, ids_recuperados: idsRecuperados };
  });
}

function recuperarOperacoesInterrompidas_(ss, ctxOpcional) {
  return executarComLock_(function () {
    const agora = agoraIso_();
    const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
    const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
    const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

    // 1. Recupera estornos interrompidos ou compensações de estorno pendentes
    const recEst = recuperarEstornosInterrompidos_(ss, ctxOpcional);

    // 2. Identifica pendências explícitas de pagamento/alocação e alocações órfãs estruturais
    const pendencias = lerPendenciasReconciliacao_(ss).filter(function (p) {
      return p.tipo === 'COMPENSACAO_PAGAMENTO' || p.tipo === 'ROLLBACK_ALOCACAO_INCOMPLETO';
    });
    const pendPorPg = {};
    pendencias.forEach(function (p) {
      const idPg = p.id_pagamento || p.id_registro;
      if (!pendPorPg[idPg]) pendPorPg[idPg] = [];
      pendPorPg[idPg].push(p);
    });

    const pgsTodos = lerRegistrosAba_(ss, 'PAGAMENTOS', false);
    const pgsMap = {};
    pgsTodos.forEach(function (p) { pgsMap[p.id] = p; });

    const alocsConfirmadas = lerRegistrosAba_(ss, 'ALOCACOES_PAGAMENTO', false).filter(function (a) {
      return a.status === 'CONFIRMADA';
    });

    const alvosPgSet = {};
    Object.keys(pendPorPg).forEach(function (idPg) {
      if (idPg) alvosPgSet[idPg] = true;
    });
    alocsConfirmadas.forEach(function (a) {
      const pg = pgsMap[a.id_pagamento];
      const pgInvalido = !pg || ehExcluidoLogico_(pg.excluido_logico) ||
        pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO';
      if (pgInvalido && a.id_pagamento) {
        alvosPgSet[a.id_pagamento] = true;
      }
    });

    const idsPagamentosAlvo = Object.keys(alvosPgSet);
    const idsAlocsRevertidas = [];
    const idsPagamentosRecuperados = [];
    let totalPendenciasResolvidas = recEst.total_recuperados;

    idsPagamentosAlvo.forEach(function (idPg) {
      const listaPend = pendPorPg[idPg] || [];
      const pendComp = listaPend.find(function (p) { return p.tipo === 'COMPENSACAO_PAGAMENTO'; }) || null;
      const pendRb = listaPend.find(function (p) { return p.tipo === 'ROLLBACK_ALOCACAO_INCOMPLETO'; }) || null;
      const pendPrincipal = pendComp || pendRb;

      const parcelasExtras = [];
      listaPend.forEach(function (p) {
        if (Array.isArray(p.parcelas_afetadas)) {
          p.parcelas_afetadas.forEach(function (idPc) {
            if (idPc && parcelasExtras.indexOf(idPc) === -1) parcelasExtras.push(idPc);
          });
        }
      });

      const pgAtual = buscarPorIdAba_(ss, 'PAGAMENTOS', idPg);
      const idReserva = (pgAtual && pgAtual.id_reserva) || (pendPrincipal && pendPrincipal.id_reserva) || '';

      try {
        const revRes = reverterAlocacoesOrfasPorPagamento_(
          ss,
          idPg,
          usuarioId,
          agora,
          'Reversão automática idempotente durante recuperação de operação interrompida.',
          parcelasExtras
        );
        revRes.revertidasIds.forEach(function (idAl) {
          idsAlocsRevertidas.push(idAl);
        });

        if (pgAtual && !ehExcluidoLogico_(pgAtual.excluido_logico) && pgAtual.status !== 'CANCELADO') {
          if (pendComp) {
            if (pgAtual.status !== 'PENDENTE_CONFERENCIA' || pgAtual.situacao_liquidacao !== 'A_LIQUIDAR' || pgAtual.data_liquidacao_efetiva !== '') {
              atualizarCamposLinhaAba_(ss, 'PAGAMENTOS', pgAtual._linha, {
                status: 'PENDENTE_CONFERENCIA',
                situacao_liquidacao: 'A_LIQUIDAR',
                data_liquidacao_efetiva: '',
                atualizado_em: agora,
                atualizado_por: usuarioId
              });
            }
          }
          atualizarStatusFinanceiroReserva_(ss, pgAtual.id_reserva, usuarioId, agora);
        } else if (idReserva) {
          atualizarStatusFinanceiroReserva_(ss, idReserva, usuarioId, agora);
        }

        registrarAuditoria_(ss, {
          id_usuario: usuarioId,
          perfil_usuario: perfilUsuario,
          aba_entidade: 'PAGAMENTOS',
          id_registro: idPg,
          acao: 'RECONCILIACAO',
          campos_alterados: ['status', 'situacao_liquidacao', 'alocacoes'],
          valor_anterior: {
            status_pagamento: pgAtual ? pgAtual.status : 'INEXISTENTE',
            pendencias_ativas: listaPend.map(function (p) { return p.tipo; })
          },
          valor_novo: {
            status_pagamento: (pgAtual && pendComp) ? 'PENDENTE_CONFERENCIA' : (pgAtual ? pgAtual.status : 'INEXISTENTE'),
            alocacoes_revertidas: revRes.revertidasIds.length,
            parcelas_recalculadas: revRes.parcelasAfetadasIds.length,
            recuperacao_completa: true
          },
          motivo_ou_contexto: 'Recuperação integral e idempotente de operação financeira interrompida.',
          origem_sessao_id: sessaoId
        });

        // Somente resolve as pendências após todas as etapas e a auditoria concluírem sem erro
        if (resolverPendenciaReconciliacao_(ss, 'COMPENSACAO_PAGAMENTO', idPg)) totalPendenciasResolvidas++;
        if (resolverPendenciaReconciliacao_(ss, 'ROLLBACK_ALOCACAO_INCOMPLETO', idPg)) totalPendenciasResolvidas++;
        idsPagamentosRecuperados.push(idPg);
      } catch (errRecPg) {
        const etapaFalha = (errRecPg && errRecPg._stage) ? errRecPg._stage : 'RECUPERACAO_OPERACAO';
        const parcelasSalvar = (errRecPg && Array.isArray(errRecPg._parcelasAfetadas))
          ? errRecPg._parcelasAfetadas
          : parcelasExtras;
        salvarPendenciaReconciliacao_(ss, {
          tipo: pendPrincipal ? pendPrincipal.tipo : 'COMPENSACAO_PAGAMENTO',
          id_registro: idPg,
          id_pagamento: idPg,
          id_reserva: idReserva,
          parcelas_afetadas: parcelasSalvar,
          etapas_pendentes: [etapaFalha, 'AUDITORIA'],
          status_pagamento_alvo: pendComp ? 'PENDENTE_CONFERENCIA' : (pgAtual ? pgAtual.status : ''),
          requer_reconciliacao: 'AUTOMATICA_OU_MANUAL',
          ultimo_erro: errRecPg && errRecPg.message ? errRecPg.message : String(errRecPg)
        });
        try { SpreadsheetApp.flush(); } catch (eFlush) {}
        throw new Error(
          'ERRO_INTEGRIDADE: Falha durante rotina de recuperação do pagamento ' + idPg +
          ' (etapa: ' + etapaFalha + '): ' + (errRecPg && errRecPg.message ? errRecPg.message : errRecPg)
        );
      }
    });

    const recCotacoes = (typeof recuperarConversoesCotacaoInterrompidas_ === 'function')
      ? recuperarConversoesCotacaoInterrompidas_(ss, ctxOpcional)
      : { total_recuperadas: 0, ids_cotacoes_recuperadas: [] };

    if (idsPagamentosRecuperados.length > 0 || recEst.total_recuperados > 0 || recCotacoes.total_recuperadas > 0) {
      SpreadsheetApp.flush();
    }

    const pendenciasRestantes = lerPendenciasReconciliacao_(ss).length;
    return {
      total_recuperados: recEst.total_recuperados + idsAlocsRevertidas.length + recCotacoes.total_recuperadas,
      total_estornos_recuperados: recEst.total_recuperados,
      total_alocacoes_orfas_revertidas: idsAlocsRevertidas.length,
      total_pagamentos_recuperados: idsPagamentosRecuperados.length,
      total_cotacoes_recuperadas: recCotacoes.total_recuperadas,
      total_pendencias_resolvidas: totalPendenciasResolvidas,
      pendencias_remanescentes: pendenciasRestantes,
      ids_recuperados: recEst.ids_recuperados,
      ids_alocacoes_revertidas: idsAlocsRevertidas,
      ids_pagamentos_recuperados: idsPagamentosRecuperados,
      ids_cotacoes_recuperadas: recCotacoes.ids_cotacoes_recuperadas
    };
  });
}

function atualizarStatusFinanceiroReserva_(ss, idReserva, idUsuario, agora) {
  const res = buscarPorIdAba_(ss, 'RESERVAS', idReserva);
  if (!res || ehExcluidoLogico_(res.excluido_logico) || res.status === 'CANCELADA' || res.status === 'EXPIRADA' || res.status === 'NO_SHOW') {
    return;
  }
  const valorTotalLiqCents = Math.round(calcularValorLiquidoReservaLive_(ss, res) * 100);
  const pgs = lerRegistrosAba_(ss, 'PAGAMENTOS', false).filter(function (p) { return p.id_reserva === idReserva; });
  const resumos = obterResumosPagamentosBatch_(ss, pgs);

  let liqRecebidoTotalCents = 0;
  pgs.forEach(function (p) {
    liqRecebidoTotalCents += resumos[p.id].liquidoClienteCents;
  });

  const minimoSinalCents = Math.round(Number(res.valor_sinal_previsto || 0) * 100);
  const sinalAtingido = minimoSinalCents > 0 ? (liqRecebidoTotalCents >= minimoSinalCents) : (liqRecebidoTotalCents > 0);

  let novoStatus = res.status;
  if (liqRecebidoTotalCents >= valorTotalLiqCents && valorTotalLiqCents > 0) {
    novoStatus = 'QUITADA';
  } else if (sinalAtingido) {
    novoStatus = 'CONFIRMADA_PARCIAL';
  } else if (liqRecebidoTotalCents > 0 || res.status === 'CONFIRMADA_PARCIAL' || res.status === 'QUITADA') {
    novoStatus = 'AGUARDANDO_SINAL';
  }

  if (novoStatus !== res.status) {
    atualizarCamposLinhaAba_(ss, 'RESERVAS', res._linha, {
      status: novoStatus, atualizado_em: agora, atualizado_por: idUsuario
    });
  }
}

function salvarDespesa_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:despesas');
  validarObrigatorio_(payload.id_excursao, 'id_excursao');
  validarObrigatorio_(payload.categoria, 'categoria');
  validarObrigatorio_(payload.descricao, 'descricao');
  const valorObrigCents = paraCentavos_(payload.valor_obrigacao, 'valor_obrigacao', false);

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', payload.id_excursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

    if (payload.id_custo_planejado) {
      const custo = buscarPorIdAba_(ss, 'CUSTOS', payload.id_custo_planejado);
      if (!custo || ehExcluidoLogico_(custo.excluido_logico) || custo.id_excursao !== payload.id_excursao) {
        throw new Error('NAO_ENCONTRADO: Item de custo orçado inválido para esta excursão.');
      }
    }

    const agora = agoraIso_();
    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'DESPESAS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico) || atual.id_excursao !== payload.id_excursao) {
        throw new Error('NAO_ENCONTRADO: Despesa inexistente.');
      }
      const campos = {
        id_fornecedor: payload.id_fornecedor !== undefined ? payload.id_fornecedor : atual.id_fornecedor,
        id_custo_planejado: payload.id_custo_planejado !== undefined ? payload.id_custo_planejado : atual.id_custo_planejado,
        categoria: String(payload.categoria).trim(),
        descricao: String(payload.descricao).trim(),
        fornecedor_avulso_nome: payload.fornecedor_avulso_nome !== undefined ? payload.fornecedor_avulso_nome : atual.fornecedor_avulso_nome,
        numero_documento_fiscal: payload.numero_documento_fiscal !== undefined ? payload.numero_documento_fiscal : atual.numero_documento_fiscal,
        data_contratacao: payload.data_contratacao !== undefined ? payload.data_contratacao : atual.data_contratacao,
        data_competencia: payload.data_competencia !== undefined ? payload.data_competencia : atual.data_competencia,
        data_vencimento: payload.data_vencimento !== undefined ? payload.data_vencimento : atual.data_vencimento,
        valor_obrigacao: deCentavos_(valorObrigCents),
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'DESPESAS', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'DESPESAS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização de despesa.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      const out = buscarPorIdAba_(ss, 'DESPESAS', atual.id);
      delete out._linha;
      return out;
    }

    const id = novoUuid_();
    const nova = {
      id: id,
      id_excursao: payload.id_excursao,
      id_fornecedor: payload.id_fornecedor || '',
      id_custo_planejado: payload.id_custo_planejado || '',
      categoria: String(payload.categoria).trim(),
      descricao: String(payload.descricao).trim(),
      fornecedor_avulso_nome: payload.fornecedor_avulso_nome || '',
      numero_documento_fiscal: payload.numero_documento_fiscal || '',
      data_contratacao: payload.data_contratacao || agora.slice(0, 10),
      data_competencia: payload.data_competencia || agora.slice(0, 10),
      data_vencimento: payload.data_vencimento || agora.slice(0, 10),
      valor_obrigacao: deCentavos_(valorObrigCents),
      observacoes: payload.observacoes || '',
      status: payload.status || 'APROVADA',
      arquivado: false,
      arquivado_em: '',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'DESPESAS', nova);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'DESPESAS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['categoria', 'id_custo_planejado', 'valor_obrigacao'],
      valor_anterior: {},
      valor_novo: nova,
      motivo_ou_contexto: 'Lançamento de despesa contratada/incorrida.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return nova;
  });
}

function registrarPagamentoDespesa_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:despesas');
  validarObrigatorio_(payload.id_despesa, 'id_despesa');
  validarObrigatorio_(payload.chave_idempotencia, 'chave_idempotencia');
  validarObrigatorio_(payload.forma_pagamento, 'forma_pagamento');
  const valorPagoCents = paraCentavos_(payload.valor_pago, 'valor_pago', false);
  const chaveIdemp = String(payload.chave_idempotencia).trim();
  const formaPg = String(payload.forma_pagamento).trim();

  return executarComLock_(function () {
    const existentes = lerRegistrosAba_(ss, 'PAGAMENTOS_DESPESAS', false);
    const jaExiste = existentes.find(function (p) { return p.chave_idempotencia === chaveIdemp; });
    if (jaExiste) {
      const mesmoValor = Math.round(Number(jaExiste.valor_pago || 0) * 100) === valorPagoCents;
      if (jaExiste.id_despesa !== payload.id_despesa || !mesmoValor || jaExiste.forma_pagamento !== formaPg) {
        throw new Error('DUPLICIDADE: chave_idempotencia de pagamento de despesa já utilizada com payload divergente.');
      }
      const c = Object.assign({}, jaExiste);
      delete c._linha;
      return { idempotente: true, pagamento_despesa: c };
    }

    const desp = buscarPorIdAba_(ss, 'DESPESAS', payload.id_despesa);
    if (!desp || ehExcluidoLogico_(desp.excluido_logico) || desp.status === 'CANCELADA') {
      throw new Error('NAO_ENCONTRADO: Despesa inexistente ou cancelada.');
    }

    let pagoAcumCents = 0;
    existentes.forEach(function (p) {
      if (p.id_despesa === desp.id && p.status === 'CONFIRMADO') {
        pagoAcumCents += Math.round(Number(p.valor_pago || 0) * 100);
      }
    });
    const obrigCents = Math.round(Number(desp.valor_obrigacao || 0) * 100);
    const saldoAPagarCents = Math.max(0, obrigCents - pagoAcumCents);
    if (valorPagoCents > saldoAPagarCents) {
      throw new Error('PAGAMENTO_EXCEDENTE: Valor (' + deCentavos_(valorPagoCents) + ') supera saldo a pagar da despesa (' + deCentavos_(saldoAPagarCents) + ').');
    }

    const agora = agoraIso_();
    const id = novoUuid_();
    const novo = {
      id: id,
      id_despesa: desp.id,
      chave_idempotencia: chaveIdemp,
      data_pagamento: payload.data_pagamento || agora.slice(0, 10),
      valor_pago: deCentavos_(valorPagoCents),
      forma_pagamento: formaPg,
      conta_origem: payload.conta_origem || '',
      comprovante_drive_file_id: payload.comprovante_drive_file_id || '',
      comprovante_nome_arquivo: payload.comprovante_nome_arquivo || '',
      observacoes: payload.observacoes || '',
      data_estorno: '',
      motivo_estorno: '',
      estornado_por: '',
      status: 'CONFIRMADO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'PAGAMENTOS_DESPESAS', novo);

    const novoSaldoCents = saldoAPagarCents - valorPagoCents;
    if (novoSaldoCents === 0) {
      atualizarCamposLinhaAba_(ss, 'DESPESAS', desp._linha, {
        status: 'QUITADA', atualizado_em: agora, atualizado_por: ctx.usuario.id
      });
    }

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PAGAMENTOS_DESPESAS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['id_despesa', 'valor_pago', 'forma_pagamento'],
      valor_anterior: { saldo_a_pagar_anterior: deCentavos_(saldoAPagarCents) },
      valor_novo: { valor_pago: novo.valor_pago, saldo_restante: deCentavos_(novoSaldoCents) },
      motivo_ou_contexto: 'Pagamento de despesa/fornecedor.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return { idempotente: false, pagamento_despesa: novo, saldo_restante: deCentavos_(novoSaldoCents) };
  });
}

/**
 * Painel financeiro calculado em lote no servidor diretamente a partir das tabelas-base
 * (espelha 100% as fórmulas e evita leituras O(N^2)).
 */
function calcularPainelFinanceiroExcursaoLive_(ss, idExcursao) {
  const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
  if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

  const occ = calcularOcupacaoExcursaoLive_(ss, idExcursao);
  const custos = lerRegistrosAba_(ss, 'CUSTOS', false).filter(function (c) { return c.id_excursao === idExcursao; });
  const despesas = lerRegistrosAba_(ss, 'DESPESAS', false).filter(function (d) { return d.id_excursao === idExcursao && d.status !== 'CANCELADA'; });
  const pgDespesas = lerRegistrosAba_(ss, 'PAGAMENTOS_DESPESAS', false).filter(function (p) { return p.status === 'CONFIRMADO'; });

  const reservas = lerRegistrosAba_(ss, 'RESERVAS', false).filter(function (r) { return r.id_excursao === idExcursao; });
  const resIdsMap = {};
  reservas.forEach(function (r) { resIdsMap[r.id] = r; });

  const rpsExcursao = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false).filter(function (rp) { return rp.id_excursao === idExcursao; });
  const pagamentos = lerRegistrosAba_(ss, 'PAGAMENTOS', false).filter(function (p) { return Boolean(resIdsMap[p.id_reserva]); });
  const resumosPagamentos = obterResumosPagamentosBatch_(ss, pagamentos);

  let custoFixoPrevistoCents = 0;
  let custoVariavelUnitCents = 0;
  let orcamentoNaoIncorridoCents = 0;
  let despesasIncorridasCents = 0;
  let despesasPagasCents = 0;

  const pagoPorDespesaCents = {};
  pgDespesas.forEach(function (pd) {
    pagoPorDespesaCents[pd.id_despesa] = (pagoPorDespesaCents[pd.id_despesa] || 0) + Math.round(Number(pd.valor_pago || 0) * 100);
  });

  const incorridoPorCustoCents = {};
  despesas.forEach(function (d) {
    const valCents = Math.round(Number(d.valor_obrigacao || 0) * 100);
    const pagoCents = Math.min(valCents, pagoPorDespesaCents[d.id] || 0);
    despesasIncorridasCents += valCents;
    despesasPagasCents += pagoCents;
    if (d.id_custo_planejado) {
      incorridoPorCustoCents[d.id_custo_planejado] = (incorridoPorCustoCents[d.id_custo_planejado] || 0) + valCents;
    }
  });

  custos.forEach(function (c) {
    if (c.status !== 'ATIVO' && c.status !== 'ENCERRADO') return;
    const baseCents = Math.round(Number(c.valor_unitario_previsto || 0) * Number(c.fator_quantidade || 0) * 100);
    const fixoItemCents = c.tipo_custo === 'FIXO' ? baseCents : 0;
    const varItemCents = c.tipo_custo === 'VARIAVEL_PASSAGEIRO' ? baseCents : 0;
    custoFixoPrevistoCents += fixoItemCents;
    custoVariavelUnitCents += varItemCents;

    if (c.status === 'ATIVO') {
      const previstoAtualCents = fixoItemCents + varItemCents * occ.totaisAtivos;
      const incorridoItemCents = incorridoPorCustoCents[c.id] || 0;
      orcamentoNaoIncorridoCents += Math.max(0, previstoAtualCents - incorridoItemCents);
    }
  });

  const despesasPendentesCents = Math.max(0, despesasIncorridasCents - despesasPagasCents);
  const custoFinalProjetadoCents = exc.status === 'CONCLUIDA'
    ? despesasIncorridasCents
    : (despesasIncorridasCents + orcamentoNaoIncorridoCents);

  let receitaContratadaCents = 0;
  let receitaMultasCents = 0;
  let receitaPreReservaCents = 0;
  let valorCanceladasBrutoCents = 0;

  reservas.forEach(function (r) {
    const liqResCents = Math.round(calcularValorLiquidoReservaLive_(ss, r, rpsExcursao) * 100);
    const multaCents = Math.min(liqResCents, Math.round(Number(r.valor_multa_retida || 0) * 100));
    if (r.status === 'CONFIRMADA_PARCIAL' || r.status === 'QUITADA') {
      receitaContratadaCents += liqResCents;
    } else if (r.status === 'NO_SHOW') {
      const valNoShowCents = Number(r.valor_multa_retida || 0) > 0 ? multaCents : liqResCents;
      receitaContratadaCents += valNoShowCents;
    } else if (r.status === 'CANCELADA' || r.status === 'EXPIRADA') {
      receitaMultasCents += multaCents;
      valorCanceladasBrutoCents += liqResCents;
    } else if (r.status === 'PRE_RESERVA' || r.status === 'AGUARDANDO_SINAL') {
      receitaPreReservaCents += liqResCents;
    }
  });

  let receitaBrutaPagaCents = 0;
  let totalEstornadoCents = 0;
  let estornosNaoCanceladasCents = 0;
  let receitaLiquidaEstornosCents = 0;
  let totalTaxasOperadoraCents = 0;
  let valorLiquidadoCaixaCents = 0;
  let valorALiquidarOperadoraCents = 0;

  pagamentos.forEach(function (pg) {
    const rp = resumosPagamentos[pg.id];
    const resPg = resIdsMap[pg.id_reserva];
    const ehCancelada = resPg && (resPg.status === 'CANCELADA' || resPg.status === 'EXPIRADA');
    if (pg.status !== 'PENDENTE_CONFERENCIA' && pg.status !== 'CANCELADO') {
      receitaBrutaPagaCents += rp.brutoCents;
      totalTaxasOperadoraCents += rp.taxaCents;
    }
    totalEstornadoCents += rp.totalEstornadoCents;
    if (!ehCancelada) {
      estornosNaoCanceladasCents += rp.totalEstornadoCents;
    }
    receitaLiquidaEstornosCents += rp.liquidoClienteCents;
    valorLiquidadoCaixaCents += Math.round(rp.liquidadoCaixa * 100);
    valorALiquidarOperadoraCents += Math.round(rp.aLiquidarOperadora * 100);
  });

  const receitaEconomicaTotalCents = receitaContratadaCents + receitaMultasCents;
  const totalAReceberClientesCents = Math.max(0, receitaEconomicaTotalCents - receitaLiquidaEstornosCents);
  const custoFixoPrevisto = deCentavos_(custoFixoPrevistoCents);
  const custoVariavelUnit = deCentavos_(custoVariavelUnitCents);
  const margemContribUnit = roundMoeda_(Number(exc.preco_venda_padrao || 0) - custoVariavelUnit);
  const pontoEquilibrio = margemContribUnit > 0 ? Math.ceil(custoFixoPrevisto / margemContribUnit) : 'INVIAVEL';

  const resultadoProjetadoCents = receitaEconomicaTotalCents - custoFinalProjetadoCents - totalTaxasOperadoraCents;
  const resultadoEconomicoContratadoCents = receitaEconomicaTotalCents - despesasIncorridasCents - totalTaxasOperadoraCents;
  const resultadoOperacionalRealizadoCents = exc.status === 'CONCLUIDA'
    ? (receitaEconomicaTotalCents - estornosNaoCanceladasCents - despesasIncorridasCents - totalTaxasOperadoraCents)
    : (exc.status === 'CANCELADA' ? (receitaMultasCents - despesasIncorridasCents - totalTaxasOperadoraCents) : 0);

  return {
    custo_fixo_previsto: custoFixoPrevisto,
    custo_variavel_unitario: custoVariavelUnit,
    orcamento_atualizado_meta: deCentavos_(custoFixoPrevistoCents + custoVariavelUnitCents * Number(exc.qtd_base_planejada || 0)),
    orcamento_atualizado_ocupacao: deCentavos_(custoFixoPrevistoCents + custoVariavelUnitCents * occ.totaisAtivos),
    orcamento_nao_incorrido: deCentavos_(orcamentoNaoIncorridoCents),
    despesas_incorridas: deCentavos_(despesasIncorridasCents),
    despesas_pagas: deCentavos_(despesasPagasCents),
    despesas_pendentes: deCentavos_(despesasPendentesCents),
    custo_final_projetado: deCentavos_(custoFinalProjetadoCents),
    custo_por_passageiro_efetivo: occ.confirmados > 0 ? roundMoeda_(deCentavos_(custoFinalProjetadoCents) / occ.confirmados) : 0,
    margem_contribuicao_unitaria: margemContribUnit,
    ponto_equilibrio_qtd: pontoEquilibrio,
    receita_contratada_confirmada: deCentavos_(receitaContratadaCents),
    receita_multas_cancelamento: deCentavos_(receitaMultasCents),
    receita_em_pre_reserva: deCentavos_(receitaPreReservaCents),
    valor_bruto_reservas_canceladas: deCentavos_(valorCanceladasBrutoCents),
    receita_bruta_paga_clientes: deCentavos_(receitaBrutaPagaCents),
    total_estornado: deCentavos_(totalEstornadoCents),
    receita_liquida_estornos: deCentavos_(receitaLiquidaEstornosCents),
    total_taxas_operadora: deCentavos_(totalTaxasOperadoraCents),
    valor_efetivamente_liquidado_caixa: deCentavos_(valorLiquidadoCaixaCents),
    valor_a_liquidar_operadora: deCentavos_(valorALiquidarOperadoraCents),
    total_a_receber_clientes: deCentavos_(totalAReceberClientesCents),
    resultado_projetado: deCentavos_(resultadoProjetadoCents),
    resultado_economico_contratado: deCentavos_(resultadoEconomicoContratadoCents),
    resultado_operacional_realizado: deCentavos_(resultadoOperacionalRealizadoCents),
    fluxo_caixa_efetivo: deCentavos_(valorLiquidadoCaixaCents - despesasPagasCents),
    fluxo_caixa_projetado_com_aliquidar: deCentavos_(valorLiquidadoCaixaCents + valorALiquidarOperadoraCents - despesasPagasCents)
  };
}
