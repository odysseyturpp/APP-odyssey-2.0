/**
 * 10_LgpdAndBackup.gs
 * Rotinas de conformidade LGPD (janela pós-viagem, expurgo de dados sensíveis,
 * bloqueio unificado por viagem ativa/futura e saldo financeiro vivo para CLIENTES e PASSAGEIROS),
 * backup diário privado no Drive com validação pré-rotação, restauração segura (isolada/produção)
 * e instalação idempotente de triggers automáticos.
 */

function calcularMapaSaldoReservasLive_(ss) {
  const reservas = lerRegistrosAba_(ss, 'RESERVAS', false);
  const rps = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
  const parcelas = lerRegistrosAba_(ss, 'PARCELAS', false);
  const pagamentos = lerRegistrosAba_(ss, 'PAGAMENTOS', false);
  const estornos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);

  const estornoPorPgCents = {};
  estornos.forEach(function (e) {
    if (e.status === 'CONFIRMADO') {
      estornoPorPgCents[e.id_pagamento] = (estornoPorPgCents[e.id_pagamento] || 0) + Math.round(Number(e.valor_estorno || 0) * 100);
    }
  });

  const pagoPorReservaCents = {};
  pagamentos.forEach(function (pg) {
    if (pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO') return;
    const brutoCents = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
    const estCents = estornoPorPgCents[pg.id] || 0;
    pagoPorReservaCents[pg.id_reserva] = (pagoPorReservaCents[pg.id_reserva] || 0) + Math.max(0, brutoCents - estCents);
  });

  const parcelaAbertaPorRes = {};
  parcelas.forEach(function (pc) {
    if (pc.status === 'ABERTA' || pc.status === 'PARCIAL') {
      parcelaAbertaPorRes[pc.id_reserva] = true;
    }
  });

  const saldosPorReserva = {};
  reservas.forEach(function (r) {
    const liqCents = Math.round(calcularValorLiquidoReservaLive_(ss, r, rps) * 100);
    const pagoCents = pagoPorReservaCents[r.id] || 0;
    const abertoPorStatus = r.status === 'PRE_RESERVA' || r.status === 'AGUARDANDO_SINAL' || r.status === 'CONFIRMADA_PARCIAL';
    const saldoDevedorCents = (r.status === 'CANCELADA' || r.status === 'EXPIRADA')
      ? Math.max(0, Math.round(Number(r.valor_multa_retida || 0) * 100) - pagoCents)
      : Math.max(0, liqCents - pagoCents);

    saldosPorReserva[r.id] = {
      saldoDevedorCents: saldoDevedorCents,
      temParcelaAberta: Boolean(parcelaAbertaPorRes[r.id]),
      temPendenciaFinanceira: saldoDevedorCents > 1 || Boolean(parcelaAbertaPorRes[r.id]) || abertoPorStatus
    };
  });

  return {
    reservas: reservas,
    rps: rps,
    saldosPorReserva: saldosPorReserva
  };
}

function excursaoEstaAtivaOuFutura_(exc, agoraMs) {
  if (!exc) return false;
  if (exc.status !== 'CONCLUIDA' && exc.status !== 'CANCELADA') return true;
  if (exc.status === 'CONCLUIDA') {
    const dRet = parseDataSeguro_(exc.data_retorno) || parseDataSeguro_(exc.data_saida);
    if (dRet && dRet.getTime() > agoraMs) return true;
  }
  return false;
}

function reservaBloqueiaAnonimizacao_(res, excursoesMap, saldosPorReserva, agoraMs) {
  if (!res || ehExcluidoLogico_(res.excluido_logico)) return false;
  const exc = excursoesMap[res.id_excursao];
  const fin = saldosPorReserva[res.id] || { temPendenciaFinanceira: false };

  if (res.status !== 'CANCELADA' && res.status !== 'EXPIRADA') {
    if (excursaoEstaAtivaOuFutura_(exc, agoraMs)) return true;
  }
  return fin.temPendenciaFinanceira;
}

function expurgarObservacoesSensiveisPosViagem_(ss, ctxOpcional) {
  return executarComLock_(function () {
    const diasPos = obterConfiguracaoNumero_(ss, 'expurgo_observacao_sensivel_apos_dias', 15);
    const agoraMs = Date.now();
    const agoraIso = new Date(agoraMs).toISOString();
    const passageiros = lerRegistrosAba_(ss, 'PASSAGEIROS', false);
    const rps = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
    const reservasMap = mapearPorId_(lerRegistrosAba_(ss, 'RESERVAS', false));
    const excursoesMap = mapearPorId_(lerRegistrosAba_(ss, 'EXCURSOES', false));

    const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
    const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
    const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

    const expurgados = [];

    passageiros.forEach(function (p) {
      if (!p.possui_observacao_embarque && !p.observacao_sensivel_restrita) return;

      const vinculosAtivos = rps.filter(function (rp) {
        if (rp.id_passageiro !== p.id || rp.status === 'CANCELADO') return false;
        const r = reservasMap[rp.id_reserva];
        return r && !ehExcluidoLogico_(r.excluido_logico) && r.status !== 'CANCELADA' && r.status !== 'EXPIRADA';
      });

      if (vinculosAtivos.length === 0) {
        const refData = parseDataSeguro_(p.atualizado_em) || parseDataSeguro_(p.criado_em);
        if (!refData || (refData.getTime() + diasPos * 86400000) > agoraMs) {
          return;
        }
      } else {
        let possuiViagemEmAbertoOuRecente = false;
        vinculosAtivos.forEach(function (rp) {
          const exc = excursoesMap[rp.id_excursao];
          if (!exc) return;
          if (exc.status !== 'CONCLUIDA' && exc.status !== 'CANCELADA') {
            possuiViagemEmAbertoOuRecente = true;
            return;
          }
          const dRet = parseDataSeguro_(exc.data_retorno) || parseDataSeguro_(exc.data_saida);
          if (!dRet || (dRet.getTime() + diasPos * 86400000) > agoraMs) {
            possuiViagemEmAbertoOuRecente = true;
          }
        });

        if (possuiViagemEmAbertoOuRecente) return;
      }

      atualizarCamposLinhaAba_(ss, 'PASSAGEIROS', p._linha, {
        possui_observacao_embarque: false,
        observacao_sensivel_restrita: '',
        atualizado_em: agoraIso,
        atualizado_por: usuarioId
      });

      registrarAuditoria_(ss, {
        id_usuario: usuarioId,
        perfil_usuario: perfilUsuario,
        aba_entidade: 'PASSAGEIROS',
        id_registro: p.id,
        acao: 'ANONIMIZACAO_LGPD',
        campos_alterados: ['possui_observacao_embarque', 'observacao_sensivel_restrita'],
        valor_anterior: { possui_observacao_embarque: true },
        valor_novo: { possui_observacao_embarque: false },
        motivo_ou_contexto: 'Expurgo automático de observação sensível após conclusão da viagem.',
        origem_sessao_id: sessaoId
      });

      expurgados.push(p.id);
    });

    if (expurgados.length > 0) SpreadsheetApp.flush();
    return { total_expurgados: expurgados.length, ids_expurgados: expurgados };
  });
}

function anonimizarTitularManual_(ss, ctx, tipoEntidade, idRegistro, motivo) {
  exigirAdministrador_(ctx);
  validarObrigatorio_(tipoEntidade, 'tipo_entidade');
  validarObrigatorio_(idRegistro, 'id_registro');

  return executarComLock_(function () {
    const agoraMs = Date.now();
    const agoraIso = new Date(agoraMs).toISOString();
    const excursoesMap = mapearPorId_(lerRegistrosAba_(ss, 'EXCURSOES', false));
    const finMapa = calcularMapaSaldoReservasLive_(ss);
    const reservasMap = mapearPorId_(finMapa.reservas);

    if (tipoEntidade === 'CLIENTES') {
      const cli = buscarPorIdAba_(ss, 'CLIENTES', idRegistro);
      if (!cli || ehExcluidoLogico_(cli.excluido_logico)) throw new Error('NAO_ENCONTRADO: Cliente inexistente.');
      if (cli.anonimizado === true) return { ok: true, idempotente: true, tipo: 'CLIENTES', id: idRegistro };

      const temPendencia = finMapa.reservas.some(function (r) {
        return r.id_cliente === idRegistro &&
          reservaBloqueiaAnonimizacao_(r, excursoesMap, finMapa.saldosPorReserva, agoraMs);
      });
      if (temPendencia) {
        throw new Error('REGRA_NEGOCIO: Cliente possui excursão ativa/futura ou saldo financeiro em aberto.');
      }
      anonimizarLinhaCliente_(ss, cli, ctx.usuario.id, ctx.usuario.perfil, ctx.sessao.id, agoraIso, motivo || 'Solicitação do titular (LGPD Art. 18)');
      SpreadsheetApp.flush();
      return { ok: true, idempotente: false, tipo: 'CLIENTES', id: idRegistro };
    }

    if (tipoEntidade === 'PASSAGEIROS') {
      const pax = buscarPorIdAba_(ss, 'PASSAGEIROS', idRegistro);
      if (!pax || ehExcluidoLogico_(pax.excluido_logico)) throw new Error('NAO_ENCONTRADO: Passageiro inexistente.');
      if (pax.anonimizado === true) return { ok: true, idempotente: true, tipo: 'PASSAGEIROS', id: idRegistro };

      const temPendenciaPax = finMapa.rps.some(function (rp) {
        if (rp.id_passageiro !== idRegistro || rp.status === 'CANCELADO') return false;
        const r = reservasMap[rp.id_reserva];
        return reservaBloqueiaAnonimizacao_(r, excursoesMap, finMapa.saldosPorReserva, agoraMs);
      });
      if (temPendenciaPax) {
        throw new Error('REGRA_NEGOCIO: Passageiro vinculado a excursão ativa/futura ou reserva com saldo financeiro em aberto.');
      }

      anonimizarLinhaPassageiro_(ss, pax, ctx.usuario.id, ctx.usuario.perfil, ctx.sessao.id, agoraIso, motivo || 'Solicitação do titular (LGPD Art. 18)');
      SpreadsheetApp.flush();
      return { ok: true, idempotente: false, tipo: 'PASSAGEIROS', id: idRegistro };
    }

    throw new Error('VALIDACAO: tipo_entidade deve ser CLIENTES ou PASSAGEIROS.');
  });
}

function anonimizarRegistrosVencidosLgpd_(ss, ctxOpcional) {
  return executarComLock_(function () {
    const agoraMs = Date.now();
    const agoraIso = new Date(agoraMs).toISOString();
    const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
    const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
    const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

    const clientes = lerRegistrosAba_(ss, 'CLIENTES', false);
    const passageiros = lerRegistrosAba_(ss, 'PASSAGEIROS', false);
    const excursoesMap = mapearPorId_(lerRegistrosAba_(ss, 'EXCURSOES', false));
    const finMapa = calcularMapaSaldoReservasLive_(ss);
    const reservasMap = mapearPorId_(finMapa.reservas);

    let anonClientes = 0;
    let anonPassageiros = 0;

    clientes.forEach(function (c) {
      if (c.anonimizado === true) return;
      const prazo = parseDataSeguro_(c.prazo_retencao_ate);
      if (!prazo || prazo.getTime() > agoraMs) return;

      const bloqueado = finMapa.reservas.some(function (r) {
        return r.id_cliente === c.id &&
          reservaBloqueiaAnonimizacao_(r, excursoesMap, finMapa.saldosPorReserva, agoraMs);
      });
      if (bloqueado) return;

      anonimizarLinhaCliente_(ss, c, usuarioId, perfilUsuario, sessaoId, agoraIso, 'Término do prazo de retenção LGPD');
      anonClientes++;
    });

    passageiros.forEach(function (p) {
      if (p.anonimizado === true) return;
      const prazo = parseDataSeguro_(p.prazo_retencao_ate);
      if (!prazo || prazo.getTime() > agoraMs) return;

      const bloqueado = finMapa.rps.some(function (rp) {
        if (rp.id_passageiro !== p.id || rp.status === 'CANCELADO') return false;
        const r = reservasMap[rp.id_reserva];
        return reservaBloqueiaAnonimizacao_(r, excursoesMap, finMapa.saldosPorReserva, agoraMs);
      });
      if (bloqueado) return;

      anonimizarLinhaPassageiro_(ss, p, usuarioId, perfilUsuario, sessaoId, agoraIso, 'Término do prazo de retenção LGPD');
      anonPassageiros++;
    });

    if (anonClientes > 0 || anonPassageiros > 0) SpreadsheetApp.flush();
    return { clientes_anonimizados: anonClientes, passageiros_anonimizados: anonPassageiros };
  });
}

function anonimizarLinhaCliente_(ss, cli, usuarioId, perfilUsuario, sessaoId, agoraIso, motivo) {
  atualizarCamposLinhaAba_(ss, 'CLIENTES', cli._linha, {
    nome_completo: 'TITULAR ANONIMIZADO #' + String(cli.id).slice(0, 8),
    cpf_hash: '',
    cpf_mascarado: '***.***.***-**',
    cpf_numero: '',
    data_nascimento: '',
    telefone_whatsapp: '',
    email: '',
    cidade_uf: '',
    consentimento_marketing: false,
    anonimizado: true,
    data_anonimizacao: agoraIso,
    observacoes: '[ANONIMIZADO LGPD]',
    status: 'INATIVO',
    atualizado_em: agoraIso,
    atualizado_por: usuarioId
  });
  registrarAuditoria_(ss, {
    id_usuario: usuarioId,
    perfil_usuario: perfilUsuario,
    aba_entidade: 'CLIENTES',
    id_registro: cli.id,
    acao: 'ANONIMIZACAO_LGPD',
    campos_alterados: ['nome_completo', 'cpf_numero', 'telefone_whatsapp', 'email', 'anonimizado'],
    valor_anterior: { anonimizado: false },
    valor_novo: { anonimizado: true },
    motivo_ou_contexto: motivo,
    origem_sessao_id: sessaoId
  });
}

function anonimizarLinhaPassageiro_(ss, pax, usuarioId, perfilUsuario, sessaoId, agoraIso, motivo) {
  atualizarCamposLinhaAba_(ss, 'PASSAGEIROS', pax._linha, {
    nome_completo: 'PASSAGEIRO ANONIMIZADO #' + String(pax.id).slice(0, 8),
    documento_hash: '',
    documento_mascarado: '****',
    documento_numero: '',
    orgao_emissor: '',
    data_nascimento: '',
    telefone_contato: '',
    contato_emergencia_nome: '',
    contato_emergencia_telefone: '',
    possui_observacao_embarque: false,
    observacao_sensivel_restrita: '',
    consentimento_marketing: false,
    anonimizado: true,
    data_anonimizacao: agoraIso,
    status: 'INATIVO',
    atualizado_em: agoraIso,
    atualizado_por: usuarioId
  });
  registrarAuditoria_(ss, {
    id_usuario: usuarioId,
    perfil_usuario: perfilUsuario,
    aba_entidade: 'PASSAGEIROS',
    id_registro: pax.id,
    acao: 'ANONIMIZACAO_LGPD',
    campos_alterados: ['nome_completo', 'documento_numero', 'observacao_sensivel_restrita', 'anonimizado'],
    valor_anterior: { anonimizado: false },
    valor_novo: { anonimizado: true },
    motivo_ou_contexto: motivo,
    origem_sessao_id: sessaoId
  });
}

function validarBackupParaRestauracao_(ssBackup) {
  const estrutura = validarEstruturaPlanilha_(ssBackup);
  const audit = verificarIntegridadeAuditoria_(ssBackup, { ignorarCheckpointExterno: true });
  const recon = executarReconciliacaoIntegridade_(ssBackup, { ignorarCheckpointExterno: true });

  return {
    valido: Boolean(estrutura.ok && audit.integro && recon.ok),
    versao_formato: ODYSSEY_CONFIG.BACKUP_FORMAT_VERSION,
    total_abas: estrutura.totalAbas,
    auditoria: audit,
    reconciliacao: recon
  };
}

function validarBackupDrivePorId_(ssAtual, backupFileId) {
  validarObrigatorio_(backupFileId, 'backup_file_id');
  const ssBackup = SpreadsheetApp.openById(backupFileId);
  return Object.assign({ backup_file_id: backupFileId, nome: ssBackup.getName() }, validarBackupParaRestauracao_(ssBackup));
}

function executarBackupDiarioDrive_(ss, ctxOpcional) {
  const props = PropertiesService.getScriptProperties();
  const subJson = props.getProperty(ODYSSEY_CONFIG.PROP_SUBFOLDERS_JSON);
  let pastaBackups = null;

  if (subJson) {
    try {
      const subs = JSON.parse(subJson);
      if (subs.Backups) pastaBackups = DriveApp.getFolderById(subs.Backups);
    } catch (e) {}
  }
  if (!pastaBackups) {
    const pastaRaiz = obterOuCriarPastaPrivada_(ODYSSEY_CONFIG.NOME_PASTA_RAIZ);
    pastaBackups = obterOuCriarSubpastaPrivada_(pastaRaiz, 'Backups');
  }

  const carimbo = Utilities.formatDate(new Date(), ODYSSEY_CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss');
  const nomeBackup = 'OdysseyTur_Backup_' + carimbo;
  const arqOrigem = DriveApp.getFileById(ss.getId());
  const copia = arqOrigem.makeCopy(nomeBackup, pastaBackups);
  garantirCompartilhamentoPrivadoDrive_(copia);

  // Verificação obrigatória pós-cópia ANTES de rotacionar backups antigos
  let verif;
  try {
    const ssCopia = SpreadsheetApp.openById(copia.getId());
    verif = validarBackupParaRestauracao_(ssCopia);
  } catch (errOpen) {
    try { copia.setTrashed(true); } catch (eIgnore) {}
    throw new Error('ERRO_INTEGRIDADE: Falha ao validar cópia de backup: ' + (errOpen.message || errOpen));
  }

  if (!verif.valido) {
    try { copia.setTrashed(true); } catch (eIgnore) {}
    throw new Error('ERRO_INTEGRIDADE: Backup gerado falhou na validação pós-cópia (' + verif.reconciliacao.divergencias.slice(0, 3).join('; ') + ').');
  }

  // Retenção de backups somente após confirmação de cópia íntegra
  const arquivos = [];
  const it = pastaBackups.getFiles();
  while (it.hasNext()) {
    const f = it.next();
    if (!f.isTrashed() && String(f.getName()).indexOf('OdysseyTur_Backup_') === 0) {
      arquivos.push({ file: f, created: f.getDateCreated().getTime() });
    }
  }
  arquivos.sort(function (a, b) { return b.created - a.created; });
  for (var i = ODYSSEY_CONFIG.BACKUPS_DIARIOS_MANTER; i < arquivos.length; i++) {
    arquivos[i].file.setTrashed(true);
  }

  const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
  const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
  const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

  registrarAuditoria_(ss, {
    id_usuario: usuarioId,
    perfil_usuario: perfilUsuario,
    aba_entidade: 'AUDITORIA',
    id_registro: copia.getId(),
    acao: 'BACKUP',
    campos_alterados: ['backup_id', 'auditoria_ultimo_seq'],
    valor_anterior: {},
    valor_novo: {
      backup_id: copia.getId(),
      nome: nomeBackup,
      ultimo_seq_copiado: verif.auditoria.ultimoSeq,
      validado: true
    },
    motivo_ou_contexto: 'Backup privado no Drive criado e validado pós-cópia.',
    origem_sessao_id: sessaoId
  });

  return {
    backup_id: copia.getId(),
    nome: nomeBackup,
    validado: true,
    versao_formato: ODYSSEY_CONFIG.BACKUP_FORMAT_VERSION,
    ultimo_seq_auditoria: verif.auditoria.ultimoSeq,
    total_mantidos: Math.min(arquivos.length, ODYSSEY_CONFIG.BACKUPS_DIARIOS_MANTER)
  };
}

function prepararSnapshotPlanilha_(ssOrigem) {
  const snapshot = [];
  SCHEMA_ABAS.forEach(function (schema) {
    const shOrig = ssOrigem.getSheetByName(schema.nome);
    if (!shOrig) {
      throw new Error('ERRO_INTEGRIDADE: Aba obrigatória ausente na origem da restauração -> ' + schema.nome);
    }
    const numCols = schema.cabecalhos.length;
    if (shOrig.getMaxColumns() < numCols) {
      throw new Error('ERRO_INTEGRIDADE: Aba "' + schema.nome + '" possui menos colunas que o schema esperado.');
    }
    const cab = shOrig.getRange(1, 1, 1, numCols).getValues()[0];
    for (var c = 0; c < numCols; c++) {
      if (String(cab[c]) !== schema.cabecalhos[c]) {
        throw new Error('ERRO_INTEGRIDADE: Cabeçalho divergente na aba "' + schema.nome + '" coluna ' + (c + 1) + '.');
      }
    }
    const lastOrig = shOrig.getLastRow();
    const valoresOrig = lastOrig >= 2
      ? shOrig.getRange(2, 1, lastOrig - 1, numCols).getValues()
      : [];
    snapshot.push({
      schema: schema,
      valores: valoresOrig
    });
  });
  return snapshot;
}

function aplicarSnapshotPlanilha_(ssDestino, snapshot) {
  snapshot.forEach(function (item) {
    const schema = item.schema;
    let shDest = ssDestino.getSheetByName(schema.nome);
    if (!shDest) {
      shDest = ssDestino.insertSheet(schema.nome);
    }
    const numCols = schema.cabecalhos.length;
    if (shDest.getMaxColumns() < numCols) {
      shDest.insertColumnsAfter(shDest.getMaxColumns(), numCols - shDest.getMaxColumns());
    }
    shDest.clearContents();
    shDest.getRange(1, 1, 1, numCols).setValues([schema.cabecalhos]);

    if (item.valores.length > 0) {
      shDest.getRange(2, 1, item.valores.length, numCols).setValues(item.valores);
      if (schema.formulas) {
        for (var r = 0; r < item.valores.length; r++) {
          aplicarFormulasLinha_(ssDestino, schema.nome, r + 2);
        }
      }
    }
  });
}

function copiarDadosAbasEntrePlanilhas_(ssOrigem, ssDestino) {
  const snapshot = prepararSnapshotPlanilha_(ssOrigem);
  aplicarSnapshotPlanilha_(ssDestino, snapshot);
}

/**
 * Restauração segura de backup:
 * - Modo 'ISOLADO' (padrão): restaura em planilha separada/isolada sem tocar na produção,
 *   bloqueando qualquer tentativa de apontar id_planilha_destino_isolado para a planilha ativa,
 *   executando validação prévia, staging em memória e reconciliação completa pós-restauração.
 * - Modo 'PRODUCAO': exige confirmar_sobrescrita_producao === true + motivo explícito,
 *   valida e prepara todas as 35 abas em memória antes de alterar a planilha ativa,
 *   gera backup pré-restore e reverte atomicamente abas e checkpoints em caso de falha.
 */
function restaurarBackupSeguro_(ssAtual, ctx, payload) {
  exigirAdministrador_(ctx);
  const p = payload || {};
  validarObrigatorio_(p.backup_file_id, 'backup_file_id');
  const modo = p.modo || 'ISOLADO';
  if (modo !== 'ISOLADO' && modo !== 'PRODUCAO') {
    throw new Error('VALIDACAO: modo deve ser ISOLADO ou PRODUCAO.');
  }
  if (String(p.backup_file_id).trim() === ssAtual.getId()) {
    throw new Error('SEGURANCA: Não é permitido restaurar a própria planilha ativa sobre si mesma.');
  }
  if (modo === 'PRODUCAO' && p.confirmar_sobrescrita_producao !== true) {
    throw new Error('SEGURANCA: Restauração em PRODUCAO exige confirmar_sobrescrita_producao=true.');
  }
  if (modo === 'PRODUCAO' && String(p.motivo || '').trim().length < 5) {
    throw new Error('VALIDACAO: Restauração em PRODUCAO exige motivo explícito (mínimo 5 caracteres).');
  }
  if (modo === 'ISOLADO' && p.id_planilha_destino_isolado && String(p.id_planilha_destino_isolado).trim() === ssAtual.getId()) {
    throw new Error('SEGURANCA: Modo ISOLADO não permite restaurar sobre a planilha ativa.');
  }

  return executarComLock_(function () {
    const ssBackup = SpreadsheetApp.openById(p.backup_file_id);
    const verifBackup = validarBackupParaRestauracao_(ssBackup);
    if (!verifBackup.valido) {
      throw new Error(
        'ERRO_INTEGRIDADE: Backup rejeitado para restauração: ' +
        verifBackup.reconciliacao.divergencias.slice(0, 3).join('; ')
      );
    }

    const snapshotBackup = prepararSnapshotPlanilha_(ssBackup);

    if (modo === 'ISOLADO') {
      const ssDestino = p.id_planilha_destino_isolado
        ? SpreadsheetApp.openById(p.id_planilha_destino_isolado)
        : SpreadsheetApp.create('OdysseyTur_Restore_Isolado_' + Utilities.formatDate(new Date(), ODYSSEY_CONFIG.TIMEZONE, 'yyyyMMdd_HHmmss'));

      if (ssDestino.getId() === ssAtual.getId()) {
        throw new Error('SEGURANCA: Planilha de destino isolado não pode coincidir com a planilha ativa.');
      }
      if (ssDestino.getId() === ssBackup.getId()) {
        throw new Error('SEGURANCA: Planilha de destino isolado não pode ser o próprio arquivo de backup.');
      }

      aplicarSnapshotPlanilha_(ssDestino, snapshotBackup);
      SpreadsheetApp.flush();

      const reconPos = executarReconciliacaoIntegridade_(ssDestino, { ignorarCheckpointExterno: true });
      registrarAuditoria_(ssAtual, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'AUDITORIA',
        id_registro: ssDestino.getId(),
        acao: 'RESTORE',
        campos_alterados: ['modo', 'backup_file_id'],
        valor_anterior: {},
        valor_novo: { modo: 'ISOLADO', backup_file_id: p.backup_file_id, destino_id: ssDestino.getId(), ok: reconPos.ok },
        motivo_ou_contexto: p.motivo || 'Teste/restauração de backup em ambiente isolado.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();

      return {
        ok: reconPos.ok,
        modo: 'ISOLADO',
        backup_file_id: p.backup_file_id,
        planilha_restaurada_id: ssDestino.getId(),
        validacao_backup: verifBackup,
        reconciliacao_pos_restore: reconPos
      };
    }

    // Modo PRODUCAO com backup prévio obrigatório e snapshot de rollback atômico
    const preBackup = executarBackupDiarioDrive_(ssAtual, ctx);
    const snapshotPrevio = prepararSnapshotPlanilha_(ssAtual);
    const props = PropertiesService.getScriptProperties();
    const prevSeq = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ);
    const prevHmac = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC);
    const prevPendencias = props.getProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO);

    try {
      aplicarSnapshotPlanilha_(ssAtual, snapshotBackup);

      props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ, String(verifBackup.auditoria.ultimoSeq || 0));
      props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC, String(verifBackup.auditoria.ultimoHmac || 'GENESIS'));
      lerPendenciasReconciliacao_(ssAtual).forEach(function (pend) {
        resolverPendenciaReconciliacao_(ssAtual, pend.tipo, pend.id_registro);
      });

      registrarAuditoria_(ssAtual, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'AUDITORIA',
        id_registro: p.backup_file_id,
        acao: 'RESTORE',
        campos_alterados: ['modo', 'pre_restore_backup_id'],
        valor_anterior: { pre_restore_backup_id: preBackup.backup_id },
        valor_novo: { modo: 'PRODUCAO', backup_file_id: p.backup_file_id },
        motivo_ou_contexto: p.motivo,
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
    } catch (errRestore) {
      if (prevSeq === null) props.deleteProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ);
      else props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ, prevSeq);
      if (prevHmac === null) props.deleteProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC);
      else props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC, prevHmac);
      if (prevPendencias === null) props.deleteProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO);
      else props.setProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO, prevPendencias);

      try {
        aplicarSnapshotPlanilha_(ssAtual, snapshotPrevio);
        SpreadsheetApp.flush();
      } catch (errRollback) {
        throw new Error(
          'ERRO_INTEGRIDADE: Falha na restauração em PRODUCAO e no rollback local (pre_restore_backup_id=' +
          preBackup.backup_id + '): ' + (errRollback && errRollback.message ? errRollback.message : String(errRollback))
        );
      }
      throw new Error(
        'ERRO_INTEGRIDADE: Restauração em PRODUCAO abortada e revertida atomicamente (pre_restore_backup_id=' +
        preBackup.backup_id + '): ' + (errRestore && errRestore.message ? errRestore.message : String(errRestore))
      );
    }

    const reconProd = executarReconciliacaoIntegridade_(ssAtual);
    return {
      ok: reconProd.ok,
      modo: 'PRODUCAO',
      backup_file_id: p.backup_file_id,
      pre_restore_backup_id: preBackup.backup_id,
      reconciliacao_pos_restore: reconProd
    };
  });
}

/**
 * Triggers públicos (executados pelo relógio do Apps Script)
 */
function executarManutencao10Minutos() {
  const ss = obterSpreadsheetProducao_();
  return expirarPreReservasVencidas_(ss, null);
}

function executarRotinaDiariaManutencao() {
  const ss = obterSpreadsheetProducao_();
  const estornosRec = recuperarOperacoesInterrompidas_(ss, null);
  const expiracao = expirarPreReservasVencidas_(ss, null);
  const expurgoObs = expurgarObservacoesSensiveisPosViagem_(ss, null);
  const anon = anonimizarRegistrosVencidosLgpd_(ss, null);
  const reconciliacao = executarReconciliacaoIntegridade_(ss);

  if (!reconciliacao.ok) {
    registrarAuditoria_(ss, {
      id_usuario: 'SISTEMA',
      perfil_usuario: 'SISTEMA',
      aba_entidade: 'AUDITORIA',
      id_registro: 'RECONCILIACAO_DIARIA',
      acao: 'RECONCILIACAO',
      campos_alterados: ['divergencias'],
      valor_anterior: {},
      valor_novo: { total_divergencias: reconciliacao.totalDivergencias, amostra: reconciliacao.divergencias.slice(0, 5) },
      motivo_ou_contexto: 'Alerta automático da rotina diária de integridade.',
      origem_sessao_id: ''
    });
  }

  const backup = executarBackupDiarioDrive_(ss, null);
  return {
    recuperacao_estornos: estornosRec,
    expiracao: expiracao,
    expurgo_observacoes_sensiveis: expurgoObs,
    anonimizacao_lgpd: anon,
    reconciliacao: reconciliacao,
    backup: backup
  };
}

function instalarTriggersAutomaticos() {
  const alvos = ['executarManutencao10Minutos', 'executarRotinaDiariaManutencao'];
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (alvos.indexOf(t.getHandlerFunction()) !== -1) {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('executarManutencao10Minutos')
    .timeBased()
    .everyMinutes(10)
    .create();

  ScriptApp.newTrigger('executarRotinaDiariaManutencao')
    .timeBased()
    .everyDays(1)
    .atHour(2)
    .inTimezone(ODYSSEY_CONFIG.TIMEZONE)
    .create();

  Logger.log('Triggers automáticos instalados com sucesso.');
  return { ok: true, triggers: alvos };
}
