/**
 * 04_AuditAndIntegrity.gs
 * Auditoria encadeada com HMAC-SHA256 fail-closed:
 * - Serialização canônica versionada v2 (JSON ordenado sem ambiguidade de delimitador '|')
 * - Compatibilidade retroativa explícita para registros v1 legados
 * - Blindagem contra formula injection com preservação exata do HMAC
 * - Reconciliação estrutural, financeira, operacional e de chaves estrangeiras
 */

function ordenarJsonCanonico_(valor) {
  if (valor === null || valor === undefined) return valor;
  if (Object.prototype.toString.call(valor) === '[object Date]') {
    return isNaN(valor.getTime()) ? '' : valor.toISOString();
  }
  if (typeof valor !== 'object') return valor;
  if (Array.isArray(valor)) {
    return valor.map(function (item) {
      return ordenarJsonCanonico_(item);
    });
  }
  const out = {};
  Object.keys(valor).sort().forEach(function (k) {
    if (valor[k] !== undefined) {
      out[k] = ordenarJsonCanonico_(valor[k]);
    }
  });
  return out;
}

function seguroTextoAuditoria_(valor) {
  const s = valor === undefined || valor === null ? '' : String(valor);
  if (/^[\s\u0000-\u001F]*['=+\-@]/.test(s)) {
    return '[TEXTO] ' + s;
  }
  return s;
}

function montarPayloadAuditoriaV1_(campos) {
  return [
    campos.seq,
    campos.id,
    campos.dataHoraIso,
    campos.idUsuario,
    campos.perfilUsuario,
    campos.abaEntidade,
    campos.idRegistro,
    campos.acao,
    campos.camposStr,
    campos.antStr,
    campos.novoStr,
    campos.motivoStr,
    campos.sessaoId,
    campos.prevHash
  ].join('|');
}

function montarPayloadAuditoriaV2_(campos) {
  return JSON.stringify([
    'ODYSSEY_AUDIT_V2',
    Number(campos.seq),
    String(campos.id),
    String(campos.dataHoraIso),
    String(campos.idUsuario),
    String(campos.perfilUsuario),
    String(campos.abaEntidade),
    String(campos.idRegistro),
    String(campos.acao),
    String(campos.camposStr),
    String(campos.antStr),
    String(campos.novoStr),
    String(campos.motivoStr),
    String(campos.sessaoId),
    String(campos.prevHash)
  ]);
}

function registrarAuditoria_(ss, evento) {
  return executarComLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const secret = obterSegredoObrigatorio_(ODYSSEY_CONFIG.PROP_AUDIT_SECRET);

    const shAud = ss.getSheetByName('AUDITORIA');
    const lastSeq = Number(props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ) || '0');
    const prevHash = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC) || 'GENESIS';
    const seq = lastSeq + 1;
    const id = novoUuid_();
    const agoraDate = agoraDateSegundos_();
    const agoraIso = agoraDate.toISOString();

    const antVal = evento.valor_anterior === undefined ? {} : evento.valor_anterior;
    const novoVal = evento.valor_novo === undefined ? {} : evento.valor_novo;
    const antSanit = ordenarJsonCanonico_(sanitizarObjetoParaAuditoria_(antVal, 0));
    const novoSanit = ordenarJsonCanonico_(sanitizarObjetoParaAuditoria_(novoVal, 0));

    const camposArr = Array.isArray(evento.campos_alterados) ? evento.campos_alterados : [];
    const camposStr = JSON.stringify(camposArr);
    const antStr = JSON.stringify(antSanit);
    const novoStr = JSON.stringify(novoSanit);
    const motivoStr = seguroTextoAuditoria_(evento.motivo_ou_contexto);
    const idUsuario = seguroTextoAuditoria_(evento.id_usuario || 'SISTEMA');
    const perfilUsuario = seguroTextoAuditoria_(evento.perfil_usuario || 'SISTEMA');
    const abaEntidade = seguroTextoAuditoria_(evento.aba_entidade || '');
    const idRegistro = seguroTextoAuditoria_(evento.id_registro || '');
    const acao = seguroTextoAuditoria_(evento.acao || 'UPDATE');
    const sessaoId = seguroTextoAuditoria_(evento.origem_sessao_id || '');

    const payloadCanonicoV2 = montarPayloadAuditoriaV2_({
      seq: seq,
      id: id,
      dataHoraIso: agoraIso,
      idUsuario: idUsuario,
      perfilUsuario: perfilUsuario,
      abaEntidade: abaEntidade,
      idRegistro: idRegistro,
      acao: acao,
      camposStr: camposStr,
      antStr: antStr,
      novoStr: novoStr,
      motivoStr: motivoStr,
      sessaoId: sessaoId,
      prevHash: prevHash
    });

    const hmacEvento = ODYSSEY_CONFIG.AUDIT_FORMAT_VERSION + ':' + hmacSha256Hex_(payloadCanonicoV2, secret);

    const linhaDestino = shAud.getLastRow() + 1;
    shAud.getRange(linhaDestino, 1, 1, 15).setValues([[
      id,
      seq,
      agoraDate,
      idUsuario,
      perfilUsuario,
      abaEntidade,
      idRegistro,
      acao,
      camposStr,
      antStr,
      novoStr,
      motivoStr,
      sessaoId,
      prevHash,
      hmacEvento
    ]]);

    props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ, String(seq));
    props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC, hmacEvento);
    return { id: id, seq: seq, hmac: hmacEvento, versao: ODYSSEY_CONFIG.AUDIT_FORMAT_VERSION };
  });
}

/**
 * Verifica integridade completa da aba AUDITORIA:
 * 1) Sequência contínua sem lacunas
 * 2) Encadeamento hash_anterior == hmac anterior
 * 3) Validade criptográfica HMAC-SHA256 fail-closed (v2 JSON canônico + v1 legado)
 * 4) Checkpoint final contra PropertiesService (opcionalmente ignorado ao validar cópia isolada de backup)
 */
function verificarIntegridadeAuditoria_(ss, opcoes) {
  const opts = opcoes || {};
  const props = PropertiesService.getScriptProperties();
  const secret = obterSegredoObrigatorio_(ODYSSEY_CONFIG.PROP_AUDIT_SECRET);
  const checkpointSeq = Number(props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ) || '0');
  const checkpointHmac = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC) || 'GENESIS';

  const sh = ss.getSheetByName('AUDITORIA');
  if (!sh) {
    return { integro: false, totalEventos: 0, anomalias: ['Aba AUDITORIA ausente na planilha.'] };
  }

  const lastRow = sh.getLastRow();
  const anomalias = [];

  if (lastRow < 2) {
    if (!opts.ignorarCheckpointExterno && checkpointSeq > 0) {
      anomalias.push('AUDITORIA vazia, mas checkpoint externo espera seq=' + checkpointSeq);
    }
    return {
      integro: anomalias.length === 0,
      totalEventos: 0,
      ultimoSeq: 0,
      ultimoHmac: 'GENESIS',
      anomalias: anomalias
    };
  }

  const dados = sh.getRange(2, 1, lastRow - 1, 15).getValues();
  let seqEsperada = 1;
  let hashAnteriorEsperado = 'GENESIS';
  let eventosV1 = 0;
  let eventosV2 = 0;

  for (var i = 0; i < dados.length; i++) {
    const r = dados[i];
    const linhaPlanilha = i + 2;
    const id = String(r[0]);
    const seq = Number(r[1]);
    const dataHora = r[2] instanceof Date
      ? (Math.floor(r[2].getTime() / 1000) * 1000)
      : null;
    const dataHoraStr = dataHora !== null ? new Date(dataHora).toISOString() : String(r[2]);
    const idUsuario = String(r[3]);
    const perfil = String(r[4]);
    const aba = String(r[5]);
    const idReg = String(r[6]);
    const acao = String(r[7]);
    const campos = String(r[8]);
    const valAnt = String(r[9]);
    const valNov = String(r[10]);
    const motivo = String(r[11]);
    const sessId = String(r[12]);
    const hashAnt = String(r[13]);
    const hmacSalvo = String(r[14]);

    if (seq !== seqEsperada) {
      anomalias.push('Quebra de sequência na linha ' + linhaPlanilha + ': esperado ' + seqEsperada + ', encontrado ' + seq);
    }
    if (hashAnt !== hashAnteriorEsperado) {
      anomalias.push('Quebra de encadeamento hash_anterior na linha ' + linhaPlanilha);
    }

    let hmacRecalculado = '';
    if (/^v2:[0-9a-f]{64}$/.test(hmacSalvo)) {
      eventosV2++;
      const payloadV2 = montarPayloadAuditoriaV2_({
        seq: seq,
        id: id,
        dataHoraIso: dataHoraStr,
        idUsuario: idUsuario,
        perfilUsuario: perfil,
        abaEntidade: aba,
        idRegistro: idReg,
        acao: acao,
        camposStr: campos,
        antStr: valAnt,
        novoStr: valNov,
        motivoStr: motivo,
        sessaoId: sessId,
        prevHash: hashAnt
      });
      hmacRecalculado = 'v2:' + hmacSha256Hex_(payloadV2, secret);
      if (hmacRecalculado !== hmacSalvo) {
        anomalias.push('HMAC inválido na linha ' + linhaPlanilha + ' (possível adulteração ou divergência de serialização)');
      }
    } else if (/^[0-9a-f]{64}$/.test(hmacSalvo)) {
      eventosV1++;
      const payloadV1 = montarPayloadAuditoriaV1_({
        seq: seq,
        id: id,
        dataHoraIso: dataHoraStr,
        idUsuario: idUsuario,
        perfilUsuario: perfil,
        abaEntidade: aba,
        idRegistro: idReg,
        acao: acao,
        camposStr: campos,
        antStr: valAnt,
        novoStr: valNov,
        motivoStr: motivo,
        sessaoId: sessId,
        prevHash: hashAnt
      });
      hmacRecalculado = hmacSha256Hex_(payloadV1, secret);
      if (hmacRecalculado !== hmacSalvo) {
        anomalias.push('HMAC inválido na linha ' + linhaPlanilha + ' (possível adulteração ou divergência de serialização)');
      }
    } else {
      anomalias.push('Formato HMAC desconhecido ou malformado na linha ' + linhaPlanilha + ' (' + (hmacSalvo ? hmacSalvo.slice(0, 12) : 'vazio') + ')');
    }

    seqEsperada = seq + 1;
    hashAnteriorEsperado = hmacSalvo;
  }

  const ultimo = dados[dados.length - 1];
  const ultimoSeq = Number(ultimo[1]);
  const ultimoHmac = String(ultimo[14]);

  if (!opts.ignorarCheckpointExterno) {
    if (ultimoSeq !== checkpointSeq || ultimoHmac !== checkpointHmac) {
      anomalias.push('Divergência com checkpoint externo (possível truncamento ou inclusão externa)');
    }
  }

  return {
    integro: anomalias.length === 0,
    totalEventos: dados.length,
    eventosV1: eventosV1,
    eventosV2: eventosV2,
    ultimoSeq: ultimoSeq,
    ultimoHmac: ultimoHmac,
    anomalias: anomalias
  };
}

/**
 * Rotina abrangente de reconciliação financeira, operacional, estrutural e de integridade referencial.
 * Não altera dados automaticamente (somente diagnóstico estruturado).
 */
function executarReconciliacaoIntegridade_(ss, opcoes) {
  const opts = opcoes || {};
  const divergencias = [];

  try {
    validarEstruturaPlanilha_(ss);
  } catch (errSchema) {
    divergencias.push('SCHEMA: ' + errSchema.message);
    return {
      ok: false,
      totalDivergencias: divergencias.length,
      divergencias: divergencias
    };
  }

  // 1. Diagnóstico de linhas sem ID e IDs/chaves únicas duplicadas nas abas gerenciadas
  const registrosPorAba = {};
  const mapasPorAba = {};

  SCHEMA_ABAS.forEach(function (schema) {
    const sh = ss.getSheetByName(schema.nome);
    const lastRow = sh.getLastRow();
    const registros = [];
    const idsVistos = {};

    if (lastRow >= 2) {
      const matriz = sh.getRange(2, 1, lastRow - 1, schema.cabecalhos.length).getValues();
      for (var i = 0; i < matriz.length; i++) {
        const row = matriz[i];
        const temConteudo = row.some(function (cell) { return cell !== '' && cell !== null && cell !== undefined && cell !== false; });
        if (!row[0]) {
          if (temConteudo) {
            divergencias.push('LINHA_SEM_ID em ' + schema.nome + ' linha ' + (i + 2) + '.');
          }
          continue;
        }
        const obj = { _linha: i + 2 };
        for (var c = 0; c < schema.cabecalhos.length; c++) {
          obj[schema.cabecalhos[c]] = row[c];
        }
        if (idsVistos[obj.id]) {
          divergencias.push('ID_DUPLICADO em ' + schema.nome + ': ' + obj.id);
        }
        idsVistos[obj.id] = obj;
        registros.push(obj);
      }
    }
    registrosPorAba[schema.nome] = registros;
    mapasPorAba[schema.nome] = idsVistos;

    const meta = REPO_META[schema.nome];
    if (meta && meta.unicos && meta.unicos.length > 0) {
      meta.unicos.forEach(function (campoUnico) {
        const seenUnico = {};
        registros.forEach(function (r) {
          if (ehExcluidoLogico_(r.excluido_logico)) return;
          const v = String(r[campoUnico] || '').trim().toLowerCase();
          if (!v) return;
          if (seenUnico[v]) {
            divergencias.push('UNICO_DUPLICADO em ' + schema.nome + '.' + campoUnico + ': ' + v);
          }
          seenUnico[v] = r.id;
        });
      });
    }
  });

  // 2. Verificação de chaves estrangeiras (FKs) em todas as abas configuradas
  Object.keys(REPO_META).forEach(function (nomeAba) {
    const meta = REPO_META[nomeAba];
    if (!meta.fks) return;
    const regs = registrosPorAba[nomeAba] || [];
    regs.forEach(function (r) {
      if (ehExcluidoLogico_(r.excluido_logico)) return;
      Object.keys(meta.fks).forEach(function (campoFk) {
        const valFk = r[campoFk];
        if (valFk === undefined || valFk === null || valFk === '') return;
        const abaAlvo = meta.fks[campoFk];
        const alvo = mapasPorAba[abaAlvo] ? mapasPorAba[abaAlvo][valFk] : null;
        if (!alvo || ehExcluidoLogico_(alvo.excluido_logico)) {
          divergencias.push('FK_QUEBRADA em ' + nomeAba + '(' + r.id + ').' + campoFk + ' -> ' + abaAlvo + '(' + valFk + ')');
        }
      });
    });
  });

  const reservas = (registrosPorAba.RESERVAS || []).filter(function (r) { return !ehExcluidoLogico_(r.excluido_logico); });
  const reservasMap = mapasPorAba.RESERVAS || {};
  const parcelas = (registrosPorAba.PARCELAS || []).filter(function (p) { return !ehExcluidoLogico_(p.excluido_logico); });
  const parcelasMap = mapasPorAba.PARCELAS || {};
  const pagamentos = (registrosPorAba.PAGAMENTOS || []).filter(function (p) { return !ehExcluidoLogico_(p.excluido_logico); });
  const pagamentosMap = mapasPorAba.PAGAMENTOS || {};
  const estornos = (registrosPorAba.ESTORNOS_PAGAMENTOS || []).filter(function (e) { return !ehExcluidoLogico_(e.excluido_logico); });
  const estornosMap = mapasPorAba.ESTORNOS_PAGAMENTOS || {};
  const alocacoes = (registrosPorAba.ALOCACOES_PAGAMENTO || []).filter(function (a) { return !ehExcluidoLogico_(a.excluido_logico); });
  const alocacoesMap = mapasPorAba.ALOCACOES_PAGAMENTO || {};
  const resPax = (registrosPorAba.RESERVA_PASSAGEIROS || []).filter(function (rp) { return !ehExcluidoLogico_(rp.excluido_logico); });
  const excursoes = (registrosPorAba.EXCURSOES || []).filter(function (e) { return !ehExcluidoLogico_(e.excluido_logico); });
  const veiculosMap = mapasPorAba.VEICULOS || {};
  const cotacoes = (registrosPorAba.COTACOES || []).filter(function (c) { return !ehExcluidoLogico_(c.excluido_logico); });

  // Agrupamentos em memória (sem varreduras O(N^2) na planilha)
  const estornosPorPgCents = {};
  const alocsPorPgCents = {};
  const alocsPorPcCents = {};
  const parcelasAbertasPorRes = {};

  cotacoes.forEach(function (c) {
    if (c.status === 'EM_CONVERSAO') {
      divergencias.push('OPERACAO_INTERROMPIDA: COTACAO ' + c.id + ' presa em status EM_CONVERSAO.');
    }
  });

  estornos.forEach(function (e) {
    if (e.status === 'PENDENTE') {
      divergencias.push('OPERACAO_INTERROMPIDA: ESTORNO ' + e.id + ' (pagamento ' + e.id_pagamento + ') preso em status PENDENTE.');
    }
    const pgEst = pagamentosMap[e.id_pagamento];
    if (!pgEst || ehExcluidoLogico_(pgEst.excluido_logico)) {
      divergencias.push('ESTORNO_ORFAO ' + e.id + ': vinculado a pagamento inexistente (' + e.id_pagamento + ').');
    } else if (pgEst.id_reserva !== e.id_reserva) {
      divergencias.push('INCONSISTENCIA_CRUZADA: ESTORNO ' + e.id + ' (reserva ' + e.id_reserva + ') vinculado a pagamento ' + e.id_pagamento + ' da reserva ' + pgEst.id_reserva + '.');
    }
    if (e.status === 'CONFIRMADO') {
      const c = Math.round(Number(e.valor_estorno || 0) * 100);
      estornosPorPgCents[e.id_pagamento] = (estornosPorPgCents[e.id_pagamento] || 0) + c;
    }
  });

  alocacoes.forEach(function (a) {
    if (a.status !== 'CONFIRMADA') return;
    const valCents = Math.round(Number(a.valor_efeito_liquido || 0) * 100);
    alocsPorPgCents[a.id_pagamento] = (alocsPorPgCents[a.id_pagamento] || 0) + valCents;
    alocsPorPcCents[a.id_parcela] = (alocsPorPcCents[a.id_parcela] || 0) + valCents;

    const pg = pagamentosMap[a.id_pagamento];
    if (!pg || ehExcluidoLogico_(pg.excluido_logico) || pg.status === 'CANCELADO' || pg.status === 'PENDENTE_CONFERENCIA') {
      divergencias.push('ALOCACAO_ORFA ' + a.id + ': vinculada a pagamento inexistente/inválido (' + a.id_pagamento + ').');
    }
    const pc = parcelasMap[a.id_parcela];
    if (!pc || ehExcluidoLogico_(pc.excluido_logico)) {
      divergencias.push('ALOCACAO_ORFA ' + a.id + ': vinculada a parcela inexistente (' + a.id_parcela + ').');
    }
    const res = reservasMap[a.id_reserva];
    if (!res || ehExcluidoLogico_(res.excluido_logico)) {
      divergencias.push('ALOCACAO_ORFA ' + a.id + ': vinculada a reserva inexistente (' + a.id_reserva + ').');
    }

    if (pg && !ehExcluidoLogico_(pg.excluido_logico) && pg.id_reserva !== a.id_reserva) {
      divergencias.push('INCONSISTENCIA_CRUZADA: ALOCACAO ' + a.id + ' (reserva ' + a.id_reserva + ') vinculada a pagamento ' + a.id_pagamento + ' da reserva ' + pg.id_reserva + '.');
    }
    if (pc && !ehExcluidoLogico_(pc.excluido_logico) && pc.id_reserva !== a.id_reserva) {
      divergencias.push('INCONSISTENCIA_CRUZADA: ALOCACAO ' + a.id + ' (reserva ' + a.id_reserva + ') vinculada a parcela ' + a.id_parcela + ' da reserva ' + pc.id_reserva + '.');
    }
    if (pg && pc && !ehExcluidoLogico_(pg.excluido_logico) && !ehExcluidoLogico_(pc.excluido_logico) && pg.id_reserva !== pc.id_reserva) {
      divergencias.push('INCONSISTENCIA_CRUZADA: ALOCACAO ' + a.id + ' cruza pagamento da reserva ' + pg.id_reserva + ' com parcela da reserva ' + pc.id_reserva + '.');
    }
    if (a.id_estorno_pagamento) {
      const estRef = estornosMap[a.id_estorno_pagamento];
      if (!estRef || ehExcluidoLogico_(estRef.excluido_logico)) {
        divergencias.push('ALOCACAO_ORFA ' + a.id + ': vinculada a estorno inexistente (' + a.id_estorno_pagamento + ').');
      } else if (estRef.id_pagamento !== a.id_pagamento || estRef.id_reserva !== a.id_reserva) {
        divergencias.push('INCONSISTENCIA_CRUZADA: ALOCACAO ' + a.id + ' diverge do estorno ' + a.id_estorno_pagamento + '.');
      }
    }
    if (a.id_alocacao_origem) {
      const origRef = alocacoesMap[a.id_alocacao_origem];
      if (!origRef || ehExcluidoLogico_(origRef.excluido_logico)) {
        divergencias.push('ALOCACAO_ORFA ' + a.id + ': vinculada a alocação origem inexistente (' + a.id_alocacao_origem + ').');
      } else if (origRef.id_pagamento !== a.id_pagamento || origRef.id_parcela !== a.id_parcela || origRef.id_reserva !== a.id_reserva) {
        divergencias.push('INCONSISTENCIA_CRUZADA: REVERSAO ' + a.id + ' diverge da alocação origem ' + a.id_alocacao_origem + '.');
      }
    }
  });

  parcelas.forEach(function (pc) {
    if (pc.status === 'CANCELADA' || pc.status === 'RENEGOCIADA') return;
    const previstoCents = Math.round(Number(pc.valor_previsto || 0) * 100);
    const alocadoCents = alocsPorPcCents[pc.id] || 0;
    const saldoCents = Math.max(0, previstoCents - alocadoCents);

    if (pc.status === 'ABERTA' || pc.status === 'PARCIAL') {
      parcelasAbertasPorRes[pc.id_reserva] = (parcelasAbertasPorRes[pc.id_reserva] || 0) + 1;
      if (saldoCents <= 1) {
        divergencias.push('PARCELA ' + pc.id + ': status ' + pc.status + ' mas saldo integralmente alocado.');
      } else if (pc.status === 'PARCIAL' && alocadoCents <= 1) {
        divergencias.push('PARCELA ' + pc.id + ': marcada PARCIAL mas possui valor alocado zerado.');
      } else if (pc.status === 'ABERTA' && alocadoCents > 1) {
        divergencias.push('PARCELA ' + pc.id + ': marcada ABERTA mas possui alocação parcial (' + deCentavos_(alocadoCents) + ').');
      }
    } else if (pc.status === 'QUITADA' && saldoCents > 1) {
      divergencias.push('PARCELA ' + pc.id + ': marcada QUITADA mas possui saldo pendente (' + deCentavos_(saldoCents) + ').');
    }
  });

  const pagoLiqPorReservaCents = {};
  pagamentos.forEach(function (p) {
    const brutoCents = Math.round(Number(p.valor_recebido_bruto || 0) * 100);
    const estCents = estornosPorPgCents[p.id] || 0;
    const aloCents = alocsPorPgCents[p.id] || 0;
    const ativo = p.status !== 'PENDENTE_CONFERENCIA' && p.status !== 'CANCELADO';
    const liqCents = ativo ? Math.max(0, brutoCents - estCents) : 0;
    pagoLiqPorReservaCents[p.id_reserva] = (pagoLiqPorReservaCents[p.id_reserva] || 0) + liqCents;

    if (estCents > brutoCents + 1) {
      divergencias.push('PAGAMENTO ' + p.id + ': estornos (' + deCentavos_(estCents) + ') superam bruto (' + deCentavos_(brutoCents) + ').');
    }
    if (!ativo && estCents > 0) {
      divergencias.push('PAGAMENTO ' + p.id + ': possui estornos confirmados (' + deCentavos_(estCents) + ') em status ' + p.status + '.');
    }
    if (aloCents > liqCents + 1) {
      divergencias.push('PAGAMENTO ' + p.id + ': alocações (' + deCentavos_(aloCents) + ') superam líquido (' + deCentavos_(liqCents) + ').');
    }
    if (!ativo && p.situacao_liquidacao === 'LIQUIDADO') {
      divergencias.push('PAGAMENTO ' + p.id + ': marcado LIQUIDADO em status ' + p.status + '.');
    }
    if (p.status === 'ESTORNADO_INTEGRAL' && p.situacao_liquidacao === 'LIQUIDADO' && Math.max(0, brutoCents - Math.round(Number(p.taxa_operadora_valor || 0) * 100) - estCents) === 0 && aloCents > 0) {
      divergencias.push('PAGAMENTO ' + p.id + ': estornado integralmente mas mantém alocações ativas (' + deCentavos_(aloCents) + ').');
    }
    if (ativo && (liqCents - aloCents) > 1 && (parcelasAbertasPorRes[p.id_reserva] || 0) > 0) {
      divergencias.push('PAGAMENTO ' + p.id + ': crédito não alocado (' + deCentavos_(liqCents - aloCents) + ') com parcelas abertas na reserva ' + p.id_reserva + '.');
    }
  });

  // 2b. Consistência de status financeiro das RESERVAS em relação aos recebimentos líquidos
  const somaPaxReservaCents = {};
  resPax.forEach(function (rp) {
    if (rp.status === 'CANCELADO') return;
    somaPaxReservaCents[rp.id_reserva] = (somaPaxReservaCents[rp.id_reserva] || 0) + Math.round(Number(rp.valor_individual || 0) * 100);
  });
  reservas.forEach(function (r) {
    if (r.status === 'CANCELADA' || r.status === 'EXPIRADA' || r.status === 'NO_SHOW') return;
    const descCents = Math.round(Number(r.desconto_valor || 0) * 100);
    const valorLiqResCents = Math.max(0, (somaPaxReservaCents[r.id] || 0) - descCents);
    const liqRecebidoCents = pagoLiqPorReservaCents[r.id] || 0;
    const minimoSinalCents = Math.round(Number(r.valor_sinal_previsto || 0) * 100);
    const sinalAtingido = minimoSinalCents > 0 ? (liqRecebidoCents >= minimoSinalCents) : (liqRecebidoCents > 0);

    if (r.status === 'QUITADA' && valorLiqResCents > 0 && (liqRecebidoCents + 1) < valorLiqResCents) {
      divergencias.push('RESERVA ' + r.id + ': marcada QUITADA com saldo financeiro em aberto (' + deCentavos_(valorLiqResCents - liqRecebidoCents) + ').');
    } else if (r.status === 'CONFIRMADA_PARCIAL' && !sinalAtingido) {
      divergencias.push('RESERVA ' + r.id + ': marcada CONFIRMADA_PARCIAL sem recebimento suficiente de sinal.');
    } else if ((r.status === 'PRE_RESERVA' || r.status === 'AGUARDANDO_SINAL') && valorLiqResCents > 0 && liqRecebidoCents >= valorLiqResCents) {
      divergencias.push('RESERVA ' + r.id + ': integralmente paga mas permanece em status ' + r.status + '.');
    }
  });

  // 3. Ocupação e capacidade de excursões + conflitos de agenda de veículos
  const mapaAssentos = {};
  const mapaPaxExc = {};
  resPax.forEach(function (rp) {
    const res = reservasMap[rp.id_reserva];
    const ocupaOperacional = !ehExcluidoLogico_(rp.excluido_logico) &&
      rp.status !== 'CANCELADO' &&
      res && !ehExcluidoLogico_(res.excluido_logico) &&
      res.status !== 'CANCELADA' && res.status !== 'EXPIRADA' &&
      !(res.status === 'NO_SHOW' && rp.status === 'CANCELADO');
    if (!ocupaOperacional) return;
    if (rp.ocupa_assento && rp.id_assento) {
      if (mapaAssentos[rp.id_assento]) {
        divergencias.push('ASSENTO duplicado em ocupação ativa: ' + rp.id_assento);
      }
      mapaAssentos[rp.id_assento] = rp.id;
    }
    const chavePax = rp.id_excursao + '|' + rp.id_passageiro;
    if (mapaPaxExc[chavePax]) {
      divergencias.push('PASSAGEIRO duplicado na excursão: ' + chavePax);
    }
    mapaPaxExc[chavePax] = rp.id;
  });

  const excursoesAtivas = excursoes.filter(function (e) {
    return !ehExcluidoLogico_(e.arquivado) && e.status !== 'CANCELADA';
  });
  excursoesAtivas.forEach(function (e) {
    const v = veiculosMap[e.id_veiculo];
    if (v && Number(e.capacidade_legal_passageiros || 0) > Number(v.capacidade_legal_passageiros || 0)) {
      divergencias.push('CAPACIDADE_VEICULO_EXCEDIDA em excursão ' + e.id + ': ' + e.capacidade_legal_passageiros + ' > ' + v.capacidade_legal_passageiros);
    }
  });

  for (var i = 0; i < excursoesAtivas.length; i++) {
    for (var j = i + 1; j < excursoesAtivas.length; j++) {
      const a = excursoesAtivas[i];
      const b = excursoesAtivas[j];
      if (!a.id_veiculo || a.id_veiculo !== b.id_veiculo) continue;
      if (typeof periodosExcursaoConflitam_ === 'function' && periodosExcursaoConflitam_(a, b)) {
        divergencias.push('CONFLITO_AGENDA_VEICULO (' + a.id_veiculo + ') entre excursões ' + a.codigo_excursao + ' e ' + b.codigo_excursao);
      }
    }
  }

  // 4. Trilha de Auditoria HMAC e Pendências de Reconciliação persistidas
  const auditCheck = verificarIntegridadeAuditoria_(ss, { ignorarCheckpointExterno: Boolean(opts.ignorarCheckpointExterno) });
  if (!auditCheck.integro) {
    auditCheck.anomalias.forEach(function (a) { divergencias.push('AUDITORIA: ' + a); });
  }

  if (!opts.ignorarCheckpointExterno) {
    const pendenciasRec = lerPendenciasReconciliacao_(ss);
    pendenciasRec.forEach(function (pend) {
      divergencias.push(
        'RECONCILIACAO_PENDENTE [' + pend.tipo + '] registro=' + pend.id_registro +
        ' etapas=[' + (pend.etapas_pendentes || []).join(',') + ']' +
        ' modo=' + (pend.requer_reconciliacao || 'MANUAL_OU_AUTOMATICA') +
        (pend.ultimo_erro ? ' erro=' + pend.ultimo_erro : '')
      );
    });
  }

  return {
    ok: divergencias.length === 0,
    totalDivergencias: divergencias.length,
    divergencias: divergencias,
    resumoAbas: Object.keys(registrosPorAba).length
  };
}

function lerTodasPendenciasReconciliacaoRaw_() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function lerPendenciasReconciliacao_(ssOpcional) {
  const todas = lerTodasPendenciasReconciliacaoRaw_();
  if (!ssOpcional) return todas;
  const ssId = ssOpcional.getId();
  return todas.filter(function (p) { return p && p.spreadsheet_id === ssId; });
}

function salvarPendenciaReconciliacao_(ss, entrada) {
  return executarComLock_(function () {
    const ssId = ss.getId();
    const agora = agoraIso_();
    const lista = lerTodasPendenciasReconciliacaoRaw_();
    const idx = lista.findIndex(function (p) {
      return p && p.spreadsheet_id === ssId && p.tipo === entrada.tipo && p.id_registro === entrada.id_registro;
    });

    const anterior = idx !== -1 ? lista[idx] : null;
    const etapas = Array.isArray(entrada.etapas_pendentes)
      ? entrada.etapas_pendentes.filter(function (v, i, arr) { return v && arr.indexOf(v) === i; })
      : [];
    const parcelasAf = Array.isArray(entrada.parcelas_afetadas)
      ? entrada.parcelas_afetadas.filter(function (v, i, arr) { return v && arr.indexOf(v) === i; })
      : (anterior && Array.isArray(anterior.parcelas_afetadas) ? anterior.parcelas_afetadas : []);

    const registro = {
      id: anterior ? anterior.id : novoUuid_(),
      spreadsheet_id: ssId,
      tipo: String(entrada.tipo || 'COMPENSACAO'),
      id_registro: String(entrada.id_registro || ''),
      id_pagamento: String(entrada.id_pagamento || (anterior ? anterior.id_pagamento : '') || ''),
      id_estorno: String(entrada.id_estorno || (anterior ? anterior.id_estorno : '') || ''),
      id_reserva: String(entrada.id_reserva || (anterior ? anterior.id_reserva : '') || ''),
      parcelas_afetadas: parcelasAf,
      etapas_pendentes: etapas,
      status_pagamento_alvo: String(entrada.status_pagamento_alvo || (anterior ? anterior.status_pagamento_alvo : '') || ''),
      requer_reconciliacao: String(entrada.requer_reconciliacao || 'AUTOMATICA_OU_MANUAL'),
      status: 'PENDENTE_RECONCILIACAO',
      tentativas: (anterior ? Number(anterior.tentativas || 0) : 0) + 1,
      erro_origem: mascararTextoSensivelParaLog_(String(entrada.erro_origem || (anterior ? anterior.erro_origem : '') || '')),
      ultimo_erro: mascararTextoSensivelParaLog_(String(entrada.ultimo_erro || '')),
      criado_em: anterior ? anterior.criado_em : agora,
      atualizado_em: agora
    };

    if (idx !== -1) {
      lista[idx] = registro;
    } else {
      lista.push(registro);
    }

    PropertiesService.getScriptProperties().setProperty(
      ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO,
      JSON.stringify(lista)
    );
    Logger.log(
      '[RECONCILIACAO_OBRIGATORIA] tipo=' + registro.tipo +
      ' id=' + registro.id_registro +
      ' etapas=' + registro.etapas_pendentes.join(',') +
      ' erro=' + registro.ultimo_erro
    );
    return registro;
  });
}

function resolverPendenciaReconciliacao_(ss, tipo, idRegistro) {
  return executarComLock_(function () {
    const ssId = ss.getId();
    const lista = lerTodasPendenciasReconciliacaoRaw_();
    const filtrada = lista.filter(function (p) {
      return !(p && p.spreadsheet_id === ssId && p.tipo === tipo && p.id_registro === idRegistro);
    });
    if (filtrada.length === lista.length) return false;
    const props = PropertiesService.getScriptProperties();
    if (filtrada.length === 0) {
      props.deleteProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO);
    } else {
      props.setProperty(ODYSSEY_CONFIG.PROP_PENDENCIAS_RECONCILIACAO, JSON.stringify(filtrada));
    }
    return true;
  });
}

