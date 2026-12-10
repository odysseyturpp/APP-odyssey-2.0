/**
 * 07_ExcursoesService.gs
 * Gestão operacional de Fornecedores, Veículos, Pontos de Embarque, Excursões,
 * Roteiro diário, Serviços incluídos/opcionais, Embarques, Assentos, Custos e Simulações.
 * Inclui validação estrita de capacidades inteiras, bloqueio de conflito de agenda de veículo
 * e sincronização automática de lotação.
 */

function parseDataDiaExcursao_(valor) {
  if (!valor) return null;
  if (Object.prototype.toString.call(valor) === '[object Date]') {
    return isNaN(valor.getTime()) ? null : valor;
  }
  const s = String(valor).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
  }
  return parseDataSeguro_(s);
}

function formatarDataIsoCurta_(valor) {
  if (valor === undefined || valor === null || valor === '') return '';
  if (Object.prototype.toString.call(valor) === '[object Date]' && !isNaN(valor.getTime())) {
    return Utilities.formatDate(valor, ODYSSEY_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  const s = String(valor).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (m) return m[1];
  const d = parseDataDiaExcursao_(s);
  return d ? Utilities.formatDate(d, ODYSSEY_CONFIG.TIMEZONE, 'yyyy-MM-dd') : s;
}

function formatarHoraCurta_(valor) {
  if (valor === undefined || valor === null || valor === '') return '';
  if (Object.prototype.toString.call(valor) === '[object Date]' && !isNaN(valor.getTime())) {
    return Utilities.formatDate(valor, ODYSSEY_CONFIG.TIMEZONE, 'HH:mm');
  }
  const s = String(valor).trim();
  const m = s.match(/^(\d{1,2}):(\d{2})/);
  if (m) return ('0' + Math.min(23, Math.max(0, Number(m[1])))).slice(-2) + ':' + m[2];
  return s;
}

function parsePeriodoExcursaoMs_(exc) {
  function parseDiaHoraMs(dataVal, horaStr, padraoHora) {
    let y, m, d;
    const dataIso = formatarDataIsoCurta_(dataVal);
    const mIso = dataIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (mIso) {
      y = Number(mIso[1]);
      m = Number(mIso[2]) - 1;
      d = Number(mIso[3]);
    } else if (Object.prototype.toString.call(dataVal) === '[object Date]' && !isNaN(dataVal.getTime())) {
      y = dataVal.getUTCFullYear();
      m = dataVal.getUTCMonth();
      d = dataVal.getUTCDate();
    } else {
      const dt = parseDataSeguro_(dataVal);
      if (!dt) return null;
      y = dt.getUTCFullYear();
      m = dt.getUTCMonth();
      d = dt.getUTCDate();
    }
    const horaNorm = formatarHoraCurta_(horaStr) || padraoHora;
    const hMatch = String(horaNorm).trim().match(/^(\d{1,2}):(\d{2})/);
    const hh = hMatch ? Math.min(23, Math.max(0, Number(hMatch[1]))) : 0;
    const mm = hMatch ? Math.min(59, Math.max(0, Number(hMatch[2]))) : 0;
    return Date.UTC(y, m, d, hh, mm, 0);
  }

  const inicio = parseDiaHoraMs(exc.data_saida, exc.hora_saida, '00:00');
  const fim = parseDiaHoraMs(exc.data_retorno || exc.data_saida, exc.hora_retorno, '23:59');
  if (inicio === null || fim === null) return null;
  return { inicio: inicio, fim: fim };
}

function periodosExcursaoConflitam_(excA, excB) {
  const pa = parsePeriodoExcursaoMs_(excA);
  const pb = parsePeriodoExcursaoMs_(excB);
  if (!pa || !pb) return false;
  return pa.inicio <= pb.fim && pb.inicio <= pa.fim;
}

function verificarConflitoHorarioVeiculo_(ss, idVeiculo, candidatoExc, ignorarId) {
  if (!idVeiculo) return;
  const excursoes = lerRegistrosAba_(ss, 'EXCURSOES', false);
  const conflito = excursoes.find(function (e) {
    if (e.id === ignorarId) return false;
    if (e.id_veiculo !== idVeiculo) return false;
    if (ehExcluidoLogico_(e.arquivado) || e.status === 'CANCELADA') return false;
    return periodosExcursaoConflitam_(candidatoExc, e);
  });
  if (conflito) {
    throw new Error(
      'CONFLITO_VEICULO: Veículo já alocado na excursão ' + conflito.codigo_excursao +
      ' (' + conflito.data_saida + ' a ' + conflito.data_retorno + ').'
    );
  }
}

function listarFornecedores_(ss, ctx) {
  exigirPermissao_(ctx, 'cadastros:ler');
  return lerRegistrosAba_(ss, 'FORNECEDORES', false).map(function (f) {
    return filtrarFornecedorPorPerfil_(f, ctx);
  });
}

function salvarFornecedor_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'cadastros:escrever');
  validarObrigatorio_(payload.razao_social_ou_nome, 'razao_social_ou_nome');
  validarObrigatorio_(payload.tipo_pessoa, 'tipo_pessoa');

  return executarComLock_(function () {
    const agora = agoraIso_();
    const docNorm = normalizarDocumento_(payload.documento_numero || '');
    const docHash = docNorm ? hashDocumento_(docNorm) : '';
    const docMask = docNorm ? mascararDocumento_(payload.documento_numero) : '';
    const existentes = lerRegistrosAba_(ss, 'FORNECEDORES', false);

    if (docHash) {
      const dup = existentes.find(function (f) {
        return f.documento_hash === docHash && f.id !== payload.id;
      });
      if (dup) {
        throw new Error('DUPLICIDADE: Já existe fornecedor cadastrado com este documento.');
      }
    }

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'FORNECEDORES', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Fornecedor inexistente.');
      const campos = {
        razao_social_ou_nome: String(payload.razao_social_ou_nome).trim(),
        nome_fantasia: payload.nome_fantasia !== undefined ? payload.nome_fantasia : atual.nome_fantasia,
        tipo_pessoa: payload.tipo_pessoa,
        categoria: payload.categoria !== undefined ? payload.categoria : atual.categoria,
        telefone_principal: payload.telefone_principal !== undefined ? payload.telefone_principal : atual.telefone_principal,
        email: payload.email !== undefined ? payload.email : atual.email,
        cidade_uf: payload.cidade_uf !== undefined ? payload.cidade_uf : atual.cidade_uf,
        dados_bancarios_pix: payload.dados_bancarios_pix !== undefined ? payload.dados_bancarios_pix : atual.dados_bancarios_pix,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      if (docNorm) {
        campos.documento_hash = docHash;
        campos.documento_mascarado = docMask;
        campos.documento_numero = String(payload.documento_numero).trim();
      }
      atualizarCamposLinhaAba_(ss, 'FORNECEDORES', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'FORNECEDORES',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização cadastral de fornecedor.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      return filtrarFornecedorPorPerfil_(buscarPorIdAba_(ss, 'FORNECEDORES', atual.id), ctx);
    }

    const id = novoUuid_();
    const novo = {
      id: id,
      razao_social_ou_nome: String(payload.razao_social_ou_nome).trim(),
      nome_fantasia: payload.nome_fantasia || payload.razao_social_ou_nome,
      tipo_pessoa: payload.tipo_pessoa,
      documento_hash: docHash,
      documento_mascarado: docMask,
      documento_numero: payload.documento_numero ? String(payload.documento_numero).trim() : '',
      categoria: payload.categoria || 'TRANSPORTE',
      telefone_principal: payload.telefone_principal || '',
      email: payload.email || '',
      cidade_uf: payload.cidade_uf || '',
      dados_bancarios_pix: payload.dados_bancarios_pix || '',
      observacoes: payload.observacoes || '',
      status: payload.status || 'ATIVO',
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
    inserirRegistroAba_(ss, 'FORNECEDORES', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'FORNECEDORES',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['razao_social_ou_nome', 'categoria'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Cadastro de fornecedor.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return filtrarFornecedorPorPerfil_(novo, ctx);
  });
}

function listarVeiculos_(ss, ctx) {
  exigirPermissao_(ctx, 'cadastros:ler');
  return lerRegistrosAba_(ss, 'VEICULOS', false).map(function (v) {
    const c = Object.assign({}, v);
    delete c._linha;
    return c;
  });
}

function salvarVeiculo_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'cadastros:escrever');
  validarObrigatorio_(payload.nome_identificacao, 'nome_identificacao');
  validarObrigatorio_(payload.tipo_transporte, 'tipo_transporte');
  const capLegal = validarInteiroEstrito_(payload.capacidade_legal_passageiros, 'capacidade_legal_passageiros', 1);
  const qtdAssentos = validarInteiroEstrito_(payload.qtd_assentos_fisicos_passageiros, 'qtd_assentos_fisicos_passageiros', 1);
  const qtdTrip = validarInteiroEstrito_(payload.qtd_assentos_tripulacao_cabine !== undefined ? payload.qtd_assentos_tripulacao_cabine : 1, 'qtd_assentos_tripulacao_cabine', 0);
  const qtdAndares = validarInteiroEstrito_(payload.qtd_andares !== undefined ? payload.qtd_andares : 1, 'qtd_andares', 1);

  if (payload.layout_mapa_json) {
    let parsed;
    try {
      parsed = typeof payload.layout_mapa_json === 'string' ? JSON.parse(payload.layout_mapa_json) : payload.layout_mapa_json;
    } catch (eJson) {
      throw new Error('JSON_INVALIDO: layout_mapa_json malformado.');
    }
    validarLayoutAssentos_(parsed, qtdAssentos);
  }

  return executarComLock_(function () {
    const agora = agoraIso_();
    const layoutStr = payload.layout_mapa_json
      ? (typeof payload.layout_mapa_json === 'string' ? payload.layout_mapa_json : JSON.stringify(payload.layout_mapa_json))
      : '';

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'VEICULOS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Veículo inexistente.');

      const statusNovo = payload.status || atual.status;
      const excursoesVinculadas = lerRegistrosAba_(ss, 'EXCURSOES', false).filter(function (e) {
        return e.id_veiculo === atual.id && !ehExcluidoLogico_(e.arquivado) &&
          e.status !== 'CONCLUIDA' && e.status !== 'CANCELADA';
      });

      if (excursoesVinculadas.length > 0) {
        if (statusNovo !== 'ATIVO') {
          throw new Error('REGRA_NEGOCIO: Não é permitido alterar veículo com excursões ativas para status ' + statusNovo + '.');
        }
        const excedida = excursoesVinculadas.find(function (e) {
          return Number(e.capacidade_legal_passageiros || 0) > capLegal || Number(e.qtd_assentos_veiculo || 0) > qtdAssentos;
        });
        if (excedida) {
          throw new Error('REGRA_NEGOCIO: Redução de capacidade incompatível com excursão ativa ' + excedida.codigo_excursao + '.');
        }
      }

      const campos = {
        id_fornecedor: payload.id_fornecedor !== undefined ? payload.id_fornecedor : atual.id_fornecedor,
        codigo_modelo: payload.codigo_modelo !== undefined ? payload.codigo_modelo : atual.codigo_modelo,
        nome_identificacao: String(payload.nome_identificacao).trim(),
        tipo_transporte: payload.tipo_transporte,
        capacidade_legal_passageiros: capLegal,
        qtd_assentos_fisicos_passageiros: qtdAssentos,
        qtd_assentos_tripulacao_cabine: qtdTrip,
        qtd_andares: qtdAndares,
        layout_mapa_json: layoutStr || atual.layout_mapa_json,
        possui_ar_condicionado: payload.possui_ar_condicionado !== undefined ? Boolean(payload.possui_ar_condicionado) : atual.possui_ar_condicionado,
        possui_sanitario: payload.possui_sanitario !== undefined ? Boolean(payload.possui_sanitario) : atual.possui_sanitario,
        possui_wifi: payload.possui_wifi !== undefined ? Boolean(payload.possui_wifi) : atual.possui_wifi,
        status: statusNovo,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'VEICULOS', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'VEICULOS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização de veículo.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      const out = buscarPorIdAba_(ss, 'VEICULOS', atual.id);
      delete out._linha;
      return out;
    }

    const id = novoUuid_();
    const novo = {
      id: id,
      id_fornecedor: payload.id_fornecedor || '',
      codigo_modelo: payload.codigo_modelo || '',
      nome_identificacao: String(payload.nome_identificacao).trim(),
      tipo_transporte: payload.tipo_transporte,
      capacidade_legal_passageiros: capLegal,
      qtd_assentos_fisicos_passageiros: qtdAssentos,
      qtd_assentos_tripulacao_cabine: qtdTrip,
      qtd_andares: qtdAndares,
      layout_mapa_json: layoutStr,
      possui_ar_condicionado: payload.possui_ar_condicionado !== false,
      possui_sanitario: payload.possui_sanitario !== false,
      possui_wifi: Boolean(payload.possui_wifi),
      status: payload.status || 'ATIVO',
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
    inserirRegistroAba_(ss, 'VEICULOS', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'VEICULOS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['nome_identificacao', 'capacidade_legal_passageiros', 'qtd_assentos_fisicos_passageiros'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Cadastro de veículo.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return novo;
  });
}

function listarPontosEmbarque_(ss, ctx) {
  exigirPermissao_(ctx, 'cadastros:ler');
  return lerRegistrosAba_(ss, 'PONTOS_EMBARQUE', false).map(function (p) {
    const c = Object.assign({}, p);
    delete c._linha;
    return c;
  });
}

function salvarPontoEmbarque_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'cadastros:escrever');
  validarObrigatorio_(payload.nome_ponto, 'nome_ponto');
  validarObrigatorio_(payload.cidade, 'cidade');
  validarObrigatorio_(payload.uf, 'uf');

  return executarComLock_(function () {
    const agora = agoraIso_();
    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'PONTOS_EMBARQUE', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Ponto de embarque inexistente.');
      const campos = {
        nome_ponto: String(payload.nome_ponto).trim(),
        cidade: String(payload.cidade).trim(),
        uf: String(payload.uf).trim().toUpperCase(),
        endereco_completo: payload.endereco_completo !== undefined ? payload.endereco_completo : atual.endereco_completo,
        ponto_referencia: payload.ponto_referencia !== undefined ? payload.ponto_referencia : atual.ponto_referencia,
        link_mapa: payload.link_mapa !== undefined ? payload.link_mapa : atual.link_mapa,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'PONTOS_EMBARQUE', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'PONTOS_EMBARQUE',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização de ponto de embarque.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      const out = buscarPorIdAba_(ss, 'PONTOS_EMBARQUE', atual.id);
      delete out._linha;
      return out;
    }

    const id = novoUuid_();
    const novo = {
      id: id,
      nome_ponto: String(payload.nome_ponto).trim(),
      cidade: String(payload.cidade).trim(),
      uf: String(payload.uf).trim().toUpperCase(),
      endereco_completo: payload.endereco_completo || '',
      ponto_referencia: payload.ponto_referencia || '',
      link_mapa: payload.link_mapa || '',
      status: payload.status || 'ATIVO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'PONTOS_EMBARQUE', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PONTOS_EMBARQUE',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['nome_ponto', 'cidade', 'uf'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Cadastro de ponto de embarque.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return novo;
  });
}

function filtrarExcursaoPorPerfil_(exc, ctx) {
  const podeFinanceiro = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
  const copia = Object.assign({}, exc);
  delete copia._linha;
  if (copia.data_saida !== undefined) copia.data_saida = formatarDataIsoCurta_(copia.data_saida);
  if (copia.data_retorno !== undefined) copia.data_retorno = formatarDataIsoCurta_(copia.data_retorno);
  if (copia.data_limite_quitacao !== undefined) copia.data_limite_quitacao = formatarDataIsoCurta_(copia.data_limite_quitacao);
  if (copia.hora_saida !== undefined) copia.hora_saida = formatarHoraCurta_(copia.hora_saida);
  if (copia.hora_retorno !== undefined) copia.hora_retorno = formatarHoraCurta_(copia.hora_retorno);

  if (!podeFinanceiro) {
    [
      'orcamento_inicial_congelado', 'custo_fixo_previsto', 'custo_variavel_estimado_passageiro',
      'orcamento_atualizado_meta', 'orcamento_atualizado_ocupacao', 'orcamento_nao_incorrido',
      'despesas_incorridas', 'despesas_pagas', 'despesas_pendentes', 'custo_final_projetado',
      'custo_por_passageiro_efetivo', 'margem_contribuicao_unitaria', 'ponto_equilibrio_qtd',
      'receita_contratada_confirmada', 'receita_multas_cancelamento', 'receita_em_pre_reserva',
      'valor_bruto_reservas_canceladas', 'receita_bruta_paga_clientes', 'total_estornado',
      'receita_liquida_estornos', 'total_taxas_operadora', 'valor_efetivamente_liquidado_caixa',
      'valor_a_liquidar_operadora', 'total_a_receber_clientes', 'resultado_projetado',
      'resultado_economico_contratado', 'resultado_operacional_realizado',
      'fluxo_caixa_efetivo', 'fluxo_caixa_projetado_com_aliquidar'
    ].forEach(function (campo) {
      delete copia[campo];
    });
  }
  return copia;
}

function calcularMapaOcupacaoExcursoesBatch_(excursoesLista, assentosLista, reservasLista, resPaxLista) {
  const reservasMap = mapearPorId_(reservasLista);
  const assentosPorExc = {};
  assentosLista.forEach(function (a) {
    if (!assentosPorExc[a.id_excursao]) assentosPorExc[a.id_excursao] = [];
    assentosPorExc[a.id_excursao].push(a);
  });

  const resPaxPorExc = {};
  resPaxLista.forEach(function (rp) {
    if (!resPaxPorExc[rp.id_excursao]) resPaxPorExc[rp.id_excursao] = [];
    resPaxPorExc[rp.id_excursao].push(rp);
  });

  const reservasAtivasPorExc = {};
  reservasLista.forEach(function (r) {
    if (ehExcluidoLogico_(r.excluido_logico)) return;
    if (r.status === 'CANCELADA' || r.status === 'EXPIRADA') return;
    reservasAtivasPorExc[r.id_excursao] = (reservasAtivasPorExc[r.id_excursao] || 0) + 1;
  });

  const mapa = {};
  excursoesLista.forEach(function (exc) {
    const capLegal = Number(exc.capacidade_legal_passageiros || 0);
    const qtdAssentosVeiculo = Number(exc.qtd_assentos_veiculo || 0);
    const assentos = assentosPorExc[exc.id] || [];
    const rps = resPaxPorExc[exc.id] || [];

    let assentosBloqueados = 0;
    let tripulacaoSalao = 0;
    assentos.forEach(function (a) {
      if (a.status_configuracao === 'BLOQUEADO') {
        assentosBloqueados++;
        if (a.tipo_bloqueio === 'TRIPULACAO_GUIA') tripulacaoSalao++;
      }
    });

    let assentosOcupados = 0;
    let semAssento = 0;
    let confirmados = 0;
    let passageirosNoShow = 0;

    rps.forEach(function (rp) {
      const res = reservasMap[rp.id_reserva];
      const ehNoShow = rp.status === 'NO_SHOW' || (res && res.status === 'NO_SHOW');
      if (ehNoShow && rp.status === 'NO_SHOW') {
        passageirosNoShow++;
      }
      const ocupaVaga = !ehExcluidoLogico_(rp.excluido_logico) &&
        rp.status !== 'CANCELADO' &&
        res && !ehExcluidoLogico_(res.excluido_logico) &&
        res.status !== 'CANCELADA' && res.status !== 'EXPIRADA' &&
        !(res.status === 'NO_SHOW' && rp.status === 'CANCELADO');
      if (!ocupaVaga) return;

      if (rp.ocupa_assento) {
        assentosOcupados++;
      } else {
        semAssento++;
      }
      if (res.status === 'CONFIRMADA_PARCIAL' || res.status === 'QUITADA') {
        confirmados++;
      }
    });

    const totaisAtivos = assentosOcupados + semAssento;
    const vagasAssentoDisponiveis = Math.max(0, qtdAssentosVeiculo - assentosOcupados - assentosBloqueados);
    const vagasLegaisDisponiveis = Math.max(0, capLegal - totaisAtivos - tripulacaoSalao);
    const vagasDisponiveis = Math.min(vagasAssentoDisponiveis, vagasLegaisDisponiveis);
    const taxaOcupacao = capLegal > 0 ? Number(((totaisAtivos + tripulacaoSalao) / capLegal).toFixed(4)) : 0;

    mapa[exc.id] = {
      qtd_assentos_ocupados: assentosOcupados,
      qtd_passageiros_sem_assento: semAssento,
      qtd_passageiros_no_show: passageirosNoShow,
      qtd_passageiros_totais_ativos: totaisAtivos,
      qtd_passageiros_confirmados: confirmados,
      qtd_assentos_bloqueados: assentosBloqueados,
      qtd_pessoas_tripulacao_salao: tripulacaoSalao,
      vagas_assento_disponiveis: vagasAssentoDisponiveis,
      vagas_legais_disponiveis: vagasLegaisDisponiveis,
      vagas_disponiveis: vagasDisponiveis,
      taxa_ocupacao: taxaOcupacao,
      total_reservas_ativas: reservasAtivasPorExc[exc.id] || 0
    };
  });

  return mapa;
}

function montarLocalEmbarqueResumo_(embarquesLista, pontosMap) {
  const ativos = embarquesLista
    .filter(function (eb) { return eb.status !== 'CANCELADO'; })
    .sort(function (a, b) { return Number(a.ordem_parada || 0) - Number(b.ordem_parada || 0); });
  if (ativos.length === 0) return '';
  const primeiro = ativos[0];
  const pt = pontosMap[primeiro.id_ponto_embarque];
  const nome = pt ? pt.nome_ponto : '';
  const cidadeUf = pt && pt.cidade ? (pt.cidade + (pt.uf ? '/' + pt.uf : '')) : '';
  const hora = formatarHoraCurta_(primeiro.horario_embarque);
  let base = nome || cidadeUf || 'Ponto definido';
  if (nome && cidadeUf) base = nome + ' (' + cidadeUf + ')';
  if (hora) base += ' · ' + hora;
  if (ativos.length > 1) base += ' +' + (ativos.length - 1);
  return base;
}

function listarExcursoes_(ss, ctx, filtros) {
  exigirPermissao_(ctx, 'excursoes:ler');
  const f = filtros || {};
  const dados = lerRegistrosMultiAbas_(ss, [
    'EXCURSOES', 'VEICULOS', 'FORNECEDORES', 'ASSENTOS',
    'RESERVAS', 'RESERVA_PASSAGEIROS', 'EMBARQUES', 'PONTOS_EMBARQUE'
  ], false);

  const lista = dados.EXCURSOES;
  const veiculosMap = mapearPorId_(dados.VEICULOS);
  const fornecedoresMap = mapearPorId_(dados.FORNECEDORES);
  const pontosMap = mapearPorId_(dados.PONTOS_EMBARQUE);
  const embarquesPorExc = {};
  dados.EMBARQUES.forEach(function (eb) {
    if (!embarquesPorExc[eb.id_excursao]) embarquesPorExc[eb.id_excursao] = [];
    embarquesPorExc[eb.id_excursao].push(eb);
  });

  const occMapa = calcularMapaOcupacaoExcursoesBatch_(
    lista, dados.ASSENTOS, dados.RESERVAS, dados.RESERVA_PASSAGEIROS
  );

  const dataInicioFiltro = f.data_inicio ? formatarDataIsoCurta_(f.data_inicio) : '';
  const dataFimFiltro = f.data_fim ? formatarDataIsoCurta_(f.data_fim) : '';
  const buscaNorm = f.busca ? String(f.busca).trim().toLowerCase() : '';
  const destinoNorm = f.destino ? String(f.destino).trim().toLowerCase() : '';

  return lista
    .map(function (e) {
      const occ = occMapa[e.id] || {};
      const veic = veiculosMap[e.id_veiculo] || null;
      const forn = veic && veic.id_fornecedor ? (fornecedoresMap[veic.id_fornecedor] || null) : null;
      const embarquesExc = embarquesPorExc[e.id] || [];
      const enriquecida = Object.assign({}, e, occ, {
        data_saida: formatarDataIsoCurta_(e.data_saida),
        data_retorno: formatarDataIsoCurta_(e.data_retorno),
        data_limite_quitacao: formatarDataIsoCurta_(e.data_limite_quitacao),
        hora_saida: formatarHoraCurta_(e.hora_saida),
        hora_retorno: formatarHoraCurta_(e.hora_retorno),
        veiculo_nome: veic ? veic.nome_identificacao : '',
        fornecedor_nome: forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '',
        local_embarque_resumo: montarLocalEmbarqueResumo_(embarquesExc, pontosMap),
        qtd_pontos_embarque: embarquesExc.filter(function (eb) { return eb.status !== 'CANCELADO'; }).length
      });
      return enriquecida;
    })
    .filter(function (e) {
      if (f.status) {
        if (f.status === 'ATIVAS') {
          if (e.status === 'CANCELADA' || e.status === 'CONCLUIDA') return false;
        } else if (e.status !== f.status) {
          return false;
        }
      }
      if (f.modalidade && e.modalidade !== f.modalidade) return false;
      if (destinoNorm) {
        const alvoDestino = (String(e.destino || '') + ' ' + String(e.uf_destino || '')).toLowerCase();
        if (alvoDestino.indexOf(destinoNorm) === -1) return false;
      }
      if (dataInicioFiltro && e.data_saida && e.data_saida < dataInicioFiltro) return false;
      if (dataFimFiltro && e.data_saida && e.data_saida > dataFimFiltro) return false;
      if (buscaNorm) {
        const textoBusca = [
          e.titulo, e.destino, e.uf_destino, e.codigo_excursao,
          e.observacoes_regras_especificas, e.veiculo_nome, e.local_embarque_resumo
        ].join(' ').toLowerCase();
        if (textoBusca.indexOf(buscaNorm) === -1) return false;
      }
      return true;
    })
    .sort(function (a, b) {
      return String(a.data_saida || '').localeCompare(String(b.data_saida || '')) ||
        String(a.hora_saida || '').localeCompare(String(b.hora_saida || '')) ||
        String(a.titulo || '').localeCompare(String(b.titulo || ''));
    })
    .map(function (e) { return filtrarExcursaoPorPerfil_(e, ctx); });
}

function detalharExcursao_(ss, ctx, idExcursao) {
  exigirPermissao_(ctx, 'excursoes:ler');
  validarObrigatorio_(idExcursao, 'id_excursao');
  const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
  if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

  const podeFinanceiro = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
  const podeReservas = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('reservas:ler') !== -1;
  const podePassageiros = podeReservas || ctx.permissoes.indexOf('passageiros:ler') !== -1;

  const veic = exc.id_veiculo ? buscarPorIdAba_(ss, 'VEICULOS', exc.id_veiculo) : null;
  const forn = veic && veic.id_fornecedor ? buscarPorIdAba_(ss, 'FORNECEDORES', veic.id_fornecedor) : null;
  const pontosMap = mapearPorId_(lerRegistrosAba_(ss, 'PONTOS_EMBARQUE', false));

  const roteiro = lerRegistrosAba_(ss, 'EXCURSAO_ROTEIRO', false)
    .filter(function (r) { return r.id_excursao === idExcursao; })
    .map(function (r) {
      const c = Object.assign({}, r);
      delete c._linha;
      if (c.data_atividade !== undefined) c.data_atividade = formatarDataIsoCurta_(c.data_atividade);
      return c;
    })
    .sort(function (a, b) { return (Number(a.dia_numero) - Number(b.dia_numero)) || (Number(a.ordem_no_dia) - Number(b.ordem_no_dia)); });

  const servicos = lerRegistrosAba_(ss, 'EXCURSAO_SERVICOS', false)
    .filter(function (s) { return s.id_excursao === idExcursao; })
    .map(function (s) { const c = Object.assign({}, s); delete c._linha; return c; })
    .sort(function (a, b) { return Number(a.ordem_exibicao || 0) - Number(b.ordem_exibicao || 0); });

  const embarques = lerRegistrosAba_(ss, 'EMBARQUES', false)
    .filter(function (eb) { return eb.id_excursao === idExcursao; })
    .map(function (eb) {
      const c = Object.assign({}, eb);
      delete c._linha;
      const pt = pontosMap[eb.id_ponto_embarque] || {};
      c.horario_embarque = formatarHoraCurta_(eb.horario_embarque);
      c.nome_ponto = pt.nome_ponto || '';
      c.cidade = pt.cidade || '';
      c.uf = pt.uf || '';
      c.endereco_completo = pt.endereco_completo || '';
      c.ponto_referencia = pt.ponto_referencia || '';
      return c;
    })
    .sort(function (a, b) { return Number(a.ordem_parada || 0) - Number(b.ordem_parada || 0); });

  const assentos = lerRegistrosAba_(ss, 'ASSENTOS', false)
    .filter(function (a) { return a.id_excursao === idExcursao; })
    .map(function (a) { const c = Object.assign({}, a); delete c._linha; return c; });

  const ocupacaoLive = calcularOcupacaoExcursaoLive_(ss, idExcursao);
  const capLegal = Number(exc.capacidade_legal_passageiros || 0);
  const taxaOcupacao = capLegal > 0 ? Number(((ocupacaoLive.totaisAtivos + ocupacaoLive.tripulacaoSalao) / capLegal).toFixed(4)) : 0;
  const excEnriquecida = Object.assign({}, exc, {
    qtd_assentos_ocupados: ocupacaoLive.assentosOcupados,
    qtd_passageiros_sem_assento: ocupacaoLive.semAssento,
    qtd_passageiros_totais_ativos: ocupacaoLive.totaisAtivos,
    qtd_passageiros_confirmados: ocupacaoLive.confirmados,
    qtd_assentos_bloqueados: ocupacaoLive.assentosBloqueados,
    qtd_pessoas_tripulacao_salao: ocupacaoLive.tripulacaoSalao,
    vagas_assento_disponiveis: ocupacaoLive.vagasAssentoDisponiveis,
    vagas_legais_disponiveis: ocupacaoLive.vagasLegaisDisponiveis,
    vagas_disponiveis: ocupacaoLive.vagasDisponiveis,
    taxa_ocupacao: taxaOcupacao,
    veiculo_nome: veic ? veic.nome_identificacao : '',
    fornecedor_nome: forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '',
    local_embarque_resumo: montarLocalEmbarqueResumo_(embarques, pontosMap)
  });

  const out = {
    excursao: filtrarExcursaoPorPerfil_(excEnriquecida, ctx),
    veiculo: veic ? {
      id: veic.id,
      nome_identificacao: veic.nome_identificacao,
      codigo_modelo: veic.codigo_modelo || '',
      tipo_transporte: veic.tipo_transporte,
      capacidade_legal_passageiros: Number(veic.capacidade_legal_passageiros || 0),
      qtd_assentos_fisicos_passageiros: Number(veic.qtd_assentos_fisicos_passageiros || 0),
      qtd_assentos_tripulacao_cabine: Number(veic.qtd_assentos_tripulacao_cabine || 0),
      qtd_andares: Number(veic.qtd_andares || 1),
      possui_ar_condicionado: Boolean(veic.possui_ar_condicionado),
      possui_sanitario: Boolean(veic.possui_sanitario),
      possui_wifi: Boolean(veic.possui_wifi),
      fornecedor_nome: forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '',
      status: veic.status
    } : null,
    ocupacao_live: {
      assentos_ocupados: ocupacaoLive.assentosOcupados,
      passageiros_sem_assento: ocupacaoLive.semAssento,
      passageiros_no_show: ocupacaoLive.passageirosNoShow,
      passageiros_totais_ativos: ocupacaoLive.totaisAtivos,
      passageiros_confirmados: ocupacaoLive.confirmados,
      assentos_bloqueados: ocupacaoLive.assentosBloqueados,
      tripulacao_salao: ocupacaoLive.tripulacaoSalao,
      vagas_assento_disponiveis: ocupacaoLive.vagasAssentoDisponiveis,
      vagas_legais_disponiveis: ocupacaoLive.vagasLegaisDisponiveis,
      vagas_disponiveis: ocupacaoLive.vagasDisponiveis,
      taxa_ocupacao: taxaOcupacao
    },
    roteiro: roteiro,
    servicos: servicos,
    embarques: embarques,
    assentos: assentos
  };

  if (podeReservas || podePassageiros) {
    const reservasExc = lerRegistrosAba_(ss, 'RESERVAS', false)
      .filter(function (r) { return r.id_excursao === idExcursao; });
    const resPaxExc = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false)
      .filter(function (rp) { return rp.id_excursao === idExcursao; });
    const clientesMap = mapearPorId_(lerRegistrosAba_(ss, 'CLIENTES', false));

    if (podeReservas) {
      const paxCountPorRes = {};
      resPaxExc.forEach(function (rp) {
        if (rp.status !== 'CANCELADO') {
          paxCountPorRes[rp.id_reserva] = (paxCountPorRes[rp.id_reserva] || 0) + 1;
        }
      });
      const pagoLiqPorResCents = {};
      if (podeFinanceiro) {
        const estornosTodos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
        const estornoPorPgCents = {};
        estornosTodos.forEach(function (e) {
          if (e.status === 'CONFIRMADO') {
            estornoPorPgCents[e.id_pagamento] = (estornoPorPgCents[e.id_pagamento] || 0) + Math.round(Number(e.valor_estorno || 0) * 100);
          }
        });
        lerRegistrosAba_(ss, 'PAGAMENTOS', false).forEach(function (pg) {
          if (pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO') return;
          const bruto = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
          const est = estornoPorPgCents[pg.id] || 0;
          pagoLiqPorResCents[pg.id_reserva] = (pagoLiqPorResCents[pg.id_reserva] || 0) + Math.max(0, bruto - est);
        });
      }

      out.reservas = reservasExc.map(function (r) {
        const cli = clientesMap[r.id_cliente] || {};
        const valorTotalLiq = r.valor_total_liquido !== '' && r.valor_total_liquido !== undefined
          ? Number(r.valor_total_liquido)
          : calcularValorLiquidoReservaLive_(ss, r, resPaxExc);
        const itemReserva = {
          id: r.id,
          codigo_reserva: r.codigo_reserva,
          id_cliente: r.id_cliente,
          cliente_nome: cli.nome_completo || 'Cliente não identificado',
          status: r.status,
          canal_venda: r.canal_venda || '',
          qtd_passageiros: paxCountPorRes[r.id] || 0,
          valor_total_liquido: valorTotalLiq,
          data_reserva: r.criado_em || ''
        };
        if (podeFinanceiro) {
          const valorLiqRec = r.valor_liquido_recebido !== '' && r.valor_liquido_recebido !== undefined
            ? Number(r.valor_liquido_recebido)
            : deCentavos_(pagoLiqPorResCents[r.id] || 0);
          const baseEco = (r.status === 'CANCELADA' || r.status === 'EXPIRADA')
            ? Math.min(valorTotalLiq, Number(r.valor_multa_retida || 0))
            : valorTotalLiq;
          const saldoDev = r.saldo_devedor !== '' && r.saldo_devedor !== undefined
            ? Number(r.saldo_devedor)
            : Math.max(0, roundMoeda_(baseEco - valorLiqRec));
          itemReserva.valor_liquido_recebido = valorLiqRec;
          itemReserva.saldo_devedor = saldoDev;
        }
        return itemReserva;
      });
    }

    if (podePassageiros) {
      const paxMap = mapearPorId_(lerRegistrosAba_(ss, 'PASSAGEIROS', false));
      const assentosMap = mapearPorId_(assentos);
      const reservasMap = mapearPorId_(reservasExc);
      const embarquesMap = mapearPorId_(embarques);
      out.passageiros = resPaxExc
        .filter(function (rp) { return rp.status !== 'CANCELADO'; })
        .map(function (rp) {
          const paxRaw = paxMap[rp.id_passageiro] || {};
          const paxFiltrado = paxRaw.id ? filtrarPassageiroPorPerfil_(paxRaw, ctx, false) : {};
          const res = reservasMap[rp.id_reserva] || {};
          const ass = assentosMap[rp.id_assento] || {};
          const eb = embarquesMap[rp.id_embarque] || {};
          return {
            id_reserva_passageiro: rp.id,
            id_passageiro: rp.id_passageiro,
            id_reserva: rp.id_reserva,
            codigo_reserva: res.codigo_reserva || '',
            status_reserva: res.status || '',
            nome_completo: paxFiltrado.nome_completo || '',
            documento_tipo: paxFiltrado.documento_tipo || '',
            documento_mascarado: paxFiltrado.documento_mascarado || '',
            categoria_tarifa: rp.categoria_tarifa || 'ADULTO',
            ocupa_assento: Boolean(rp.ocupa_assento),
            numero_assento: rp.ocupa_assento ? (ass.numero_assento || '') : 'COLO',
            ponto_embarque_nome: eb.nome_ponto || '',
            checkin_realizado: Boolean(rp.checkin_realizado),
            status: rp.status
          };
        });
    }
  }

  if (podeFinanceiro) {
    out.painel_financeiro = calcularPainelFinanceiroExcursaoLive_(ss, idExcursao);
    out.custos = lerRegistrosAba_(ss, 'CUSTOS', false)
      .filter(function (c) { return c.id_excursao === idExcursao; })
      .map(function (c) { const x = Object.assign({}, c); delete x._linha; return x; });
    out.despesas = lerRegistrosAba_(ss, 'DESPESAS', false)
      .filter(function (d) { return d.id_excursao === idExcursao; })
      .map(function (d) { const x = Object.assign({}, d); delete x._linha; return x; });
    out.simulacoes = lerRegistrosAba_(ss, 'SIMULACOES_OCUPACAO', false)
      .filter(function (s) { return s.id_excursao === idExcursao; })
      .map(function (s) { const x = Object.assign({}, s); delete x._linha; return x; });
  }

  return out;
}

function chaveIdempotenciaExcursaoProp_(ss, chave) {
  return 'ODYSSEY_EXC_IDEMP_' + sha256Hex_(ss.getId() + '|' + String(chave).trim()).slice(0, 24);
}

function verificarDuplicidadeAtivaExcursao_(ss, titulo, destino, dataSaidaStr, dataRetornoStr, ignorarId) {
  const tituloNorm = String(titulo || '').trim().toLowerCase();
  const destinoNorm = String(destino || '').trim().toLowerCase();
  const existentes = lerRegistrosAba_(ss, 'EXCURSOES', false);
  const dup = existentes.find(function (e) {
    if (ignorarId && e.id === ignorarId) return false;
    if (ehExcluidoLogico_(e.arquivado) || e.status === 'CANCELADA') return false;
    return String(e.titulo || '').trim().toLowerCase() === tituloNorm &&
      String(e.destino || '').trim().toLowerCase() === destinoNorm &&
      formatarDataIsoCurta_(e.data_saida) === dataSaidaStr &&
      formatarDataIsoCurta_(e.data_retorno) === dataRetornoStr;
  });
  if (dup) {
    throw new Error(
      'DUPLICIDADE: Já existe excursão ativa com mesmo título, destino e período (' + dup.codigo_excursao + ').'
    );
  }
}

function criarExcursao_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(payload.titulo, 'titulo');
  validarObrigatorio_(payload.destino, 'destino');
  validarObrigatorio_(payload.data_saida, 'data_saida');
  validarObrigatorio_(payload.data_retorno, 'data_retorno');
  validarObrigatorio_(payload.id_veiculo, 'id_veiculo');

  const dSaida = parseDataDiaExcursao_(payload.data_saida);
  const dRetorno = parseDataDiaExcursao_(payload.data_retorno);
  if (!dSaida || !dRetorno || formatarDataIsoCurta_(dRetorno) < formatarDataIsoCurta_(dSaida)) {
    throw new Error('VALIDACAO: data_retorno deve ser igual ou posterior a data_saida.');
  }

  const precoCents = paraCentavos_(payload.preco_venda_padrao, 'preco_venda_padrao', true);
  const orcCents = paraCentavos_(payload.orcamento_inicial_congelado !== undefined ? payload.orcamento_inicial_congelado : 0, 'orcamento_inicial_congelado', true);
  const qtdBase = validarInteiroEstrito_(payload.qtd_base_planejada !== undefined ? payload.qtd_base_planejada : 1, 'qtd_base_planejada', 1);
  const sinalPerc = payload.sinal_minimo_percentual !== undefined ? Number(payload.sinal_minimo_percentual) : 0.3;
  if (!Number.isFinite(sinalPerc) || sinalPerc < 0 || sinalPerc > 1) {
    throw new Error('VALIDACAO: sinal_minimo_percentual deve estar entre 0 e 1.');
  }

  if (payload.qtd_assentos_veiculo !== undefined) {
    throw new Error('VALIDACAO: qtd_assentos_veiculo é derivado exclusivamente do veículo cadastrado.');
  }

  const horaSaida = formatarHoraCurta_(payload.hora_saida) || '06:00';
  const horaRetorno = formatarHoraCurta_(payload.hora_retorno) || '22:00';
  const dataSaidaStr = formatarDataIsoCurta_(dSaida);
  const dataRetornoStr = formatarDataIsoCurta_(dRetorno);
  const dataQuitacaoStr = payload.data_limite_quitacao ? formatarDataIsoCurta_(parseDataDiaExcursao_(payload.data_limite_quitacao) || payload.data_limite_quitacao) : dataSaidaStr;

  if (dataSaidaStr === dataRetornoStr) {
    const pCheck = parsePeriodoExcursaoMs_({
      data_saida: dataSaidaStr, hora_saida: horaSaida,
      data_retorno: dataRetornoStr, hora_retorno: horaRetorno
    });
    if (pCheck && pCheck.fim < pCheck.inicio) {
      throw new Error('VALIDACAO: hora_retorno deve ser igual ou posterior a hora_saida no mesmo dia.');
    }
  }

  const statusInicial = payload.status || 'PLANEJAMENTO';
  if (statusInicial !== 'PLANEJAMENTO' && statusInicial !== 'ABERTA') {
    throw new Error('VALIDACAO: Status inicial permitido na criação é PLANEJAMENTO ou ABERTA.');
  }

  const chaveIdemp = payload.chave_idempotencia ? String(payload.chave_idempotencia).trim() : '';

  return executarComLock_(function () {
    const props = PropertiesService.getScriptProperties();
    if (chaveIdemp) {
      const propKey = chaveIdempotenciaExcursaoProp_(ss, chaveIdemp);
      const regRaw = props.getProperty(propKey);
      if (regRaw) {
        let regPrevio = null;
        try { regPrevio = JSON.parse(regRaw); } catch (eJsonIdemp) {}
        if (regPrevio && regPrevio.id) {
          const excExistente = buscarPorIdAba_(ss, 'EXCURSOES', regPrevio.id);
          if (excExistente && !ehExcluidoLogico_(excExistente.excluido_logico)) {
            const mesmoPayload =
              String(excExistente.titulo || '').trim() === String(payload.titulo).trim() &&
              String(excExistente.destino || '').trim() === String(payload.destino).trim() &&
              formatarDataIsoCurta_(excExistente.data_saida) === dataSaidaStr &&
              formatarDataIsoCurta_(excExistente.data_retorno) === dataRetornoStr &&
              excExistente.id_veiculo === payload.id_veiculo;
            if (!mesmoPayload) {
              throw new Error('DUPLICIDADE: chave_idempotencia já utilizada para outra excursão divergente.');
            }
            return Object.assign({ idempotente: true }, detalharExcursao_(ss, ctx, excExistente.id));
          }
        }
      }
    }

    verificarDuplicidadeAtivaExcursao_(ss, payload.titulo, payload.destino, dataSaidaStr, dataRetornoStr, null);

    const veiculo = buscarPorIdAba_(ss, 'VEICULOS', payload.id_veiculo);
    if (!veiculo || ehExcluidoLogico_(veiculo.excluido_logico)) {
      throw new Error('NAO_ENCONTRADO: Veículo não encontrado.');
    }
    if (veiculo.status !== 'ATIVO') {
      throw new Error('REGRA_NEGOCIO: Veículo com status ' + veiculo.status + ' não pode ser alocado.');
    }

    const capVeiculo = validarInteiroEstrito_(veiculo.capacidade_legal_passageiros, 'veiculo.capacidade_legal_passageiros', 1);
    const qtdAssentos = validarInteiroEstrito_(veiculo.qtd_assentos_fisicos_passageiros, 'veiculo.qtd_assentos_fisicos_passageiros', 1);

    const capLegal = payload.capacidade_legal_passageiros !== undefined
      ? validarInteiroEstrito_(payload.capacidade_legal_passageiros, 'capacidade_legal_passageiros', 1)
      : capVeiculo;

    if (capLegal > capVeiculo) {
      throw new Error('CAPACIDADE_LEGAL_EXCEDIDA: Capacidade informada (' + capLegal + ') supera capacidade do veículo (' + capVeiculo + ').');
    }

    if (veiculo.layout_mapa_json) {
      validarLayoutAssentos_(JSON.parse(veiculo.layout_mapa_json), qtdAssentos);
    }

    // Impede dupla alocação do mesmo veículo em datas conflitantes
    verificarConflitoHorarioVeiculo_(ss, veiculo.id, {
      data_saida: dataSaidaStr,
      hora_saida: horaSaida,
      data_retorno: dataRetornoStr,
      hora_retorno: horaRetorno
    }, null);

    // Pré-validação de subitens antes de gravar EXCURSOES
    if (Array.isArray(payload.roteiro)) {
      payload.roteiro.forEach(function (it) {
        if (!it.excluir) {
          validarInteiroEstrito_(it.dia_numero, 'roteiro[].dia_numero', 1);
          validarObrigatorio_(it.titulo_atividade, 'roteiro[].titulo_atividade');
        }
      });
    }
    if (Array.isArray(payload.servicos)) {
      payload.servicos.forEach(function (it) {
        if (!it.excluir) validarObrigatorio_(it.nome_item, 'servicos[].nome_item');
      });
    }
    if (Array.isArray(payload.embarques)) {
      const seenPontos = {};
      const seenOrdens = {};
      payload.embarques.forEach(function (it, idx) {
        if (it.excluir) return;
        validarObrigatorio_(it.id_ponto_embarque, 'embarques[].id_ponto_embarque');
        const pt = buscarPorIdAba_(ss, 'PONTOS_EMBARQUE', it.id_ponto_embarque);
        if (!pt || ehExcluidoLogico_(pt.excluido_logico)) throw new Error('NAO_ENCONTRADO: Ponto de embarque inválido.');
        const ord = validarInteiroEstrito_(it.ordem_parada !== undefined ? it.ordem_parada : idx + 1, 'embarques[].ordem_parada', 1);
        if (seenPontos[it.id_ponto_embarque] || seenOrdens[ord]) {
          throw new Error('DUPLICIDADE: Ponto de embarque ou ordem duplicada na criação.');
        }
        seenPontos[it.id_ponto_embarque] = true;
        seenOrdens[ord] = true;
      });
    }

    const agora = agoraIso_();
    const id = novoUuid_();
    const codigo = payload.codigo_excursao || ('ODY-' + dataSaidaStr.slice(0, 7).replace('-', '') + '-' + id.slice(0, 4).toUpperCase());

    const nova = {
      id: id,
      codigo_excursao: codigo,
      titulo: String(payload.titulo).trim(),
      destino: String(payload.destino).trim(),
      uf_destino: String(payload.uf_destino || '').trim().toUpperCase(),
      modalidade: payload.modalidade || (dataRetornoStr === dataSaidaStr ? 'BATE_VOLTA' : 'MULTI_DIAS'),
      data_saida: dataSaidaStr,
      hora_saida: horaSaida,
      data_retorno: dataRetornoStr,
      hora_retorno: horaRetorno,
      inclui_hospedagem_passageiros: Boolean(payload.inclui_hospedagem_passageiros),
      regime_hospedagem_padrao: payload.regime_hospedagem_padrao || 'NAO_APLICA',
      id_veiculo: veiculo.id,
      tipo_transporte_snapshot: veiculo.tipo_transporte,
      equipe_motorista_responsavel: payload.equipe_motorista_responsavel || '',
      equipe_demais_integrantes: payload.equipe_demais_integrantes || '',
      observacoes_regras_especificas: payload.observacoes_regras_especificas || '',
      capacidade_legal_passageiros: capLegal,
      qtd_assentos_veiculo: qtdAssentos,
      qtd_base_planejada: Math.min(capLegal, qtdBase),
      orcamento_inicial_congelado: deCentavos_(orcCents),
      preco_venda_padrao: deCentavos_(precoCents),
      sinal_minimo_percentual: sinalPerc,
      data_limite_quitacao: dataQuitacaoStr,
      status: statusInicial,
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

    const linhaExc = inserirRegistroAba_(ss, 'EXCURSOES', nova);
    try {
      gerarAssentosParaExcursao_(ss, id, veiculo, ctx.usuario.id, agora);

      if (Array.isArray(payload.roteiro) && payload.roteiro.length > 0) {
        salvarRoteiroExcursaoInterno_(ss, ctx, id, payload.roteiro, agora);
      }
      if (Array.isArray(payload.servicos) && payload.servicos.length > 0) {
        salvarServicosExcursaoInterno_(ss, ctx, id, payload.servicos, agora);
      }
      if (Array.isArray(payload.embarques) && payload.embarques.length > 0) {
        salvarEmbarquesExcursaoInterno_(ss, ctx, id, payload.embarques, agora);
      }
    } catch (errSub) {
      atualizarCamposLinhaAba_(ss, 'EXCURSOES', linhaExc, {
        status: 'CANCELADA', excluido_logico: true, excluido_em: agora, excluido_por: ctx.usuario.id
      });
      throw errSub;
    }

    if (chaveIdemp) {
      props.setProperty(
        chaveIdempotenciaExcursaoProp_(ss, chaveIdemp),
        JSON.stringify({ id: id, criado_em: agora })
      );
    }

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'EXCURSOES',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['codigo_excursao', 'titulo', 'destino', 'id_veiculo', 'capacidade_legal_passageiros'],
      valor_anterior: {},
      valor_novo: nova,
      motivo_ou_contexto: 'Criação de excursão e geração de mapa de assentos.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return detalharExcursao_(ss, ctx, id);
  });
}

function validarLayoutAssentos_(layout, qtdEsperada) {
  if (!Array.isArray(layout) || layout.length === 0) {
    throw new Error('VALIDACAO: layout_mapa_json deve ser um array não vazio.');
  }
  if (qtdEsperada && layout.length !== qtdEsperada) {
    throw new Error('VALIDACAO: layout_mapa_json possui ' + layout.length + ' assentos, mas veículo exige ' + qtdEsperada + '.');
  }
  const vistos = {};
  layout.forEach(function (it, idx) {
    if (!it || !it.numero_assento) {
      throw new Error('VALIDACAO: Assento sem numero_assento no índice ' + idx);
    }
    const num = String(it.numero_assento).trim();
    if (vistos[num]) {
      throw new Error('DUPLICIDADE: numero_assento duplicado no layout -> ' + num);
    }
    vistos[num] = true;
  });
}

function gerarAssentosParaExcursao_(ss, idExcursao, veiculo, idUsuario, agora) {
  let layout = null;
  if (veiculo.layout_mapa_json) {
    const parsed = JSON.parse(veiculo.layout_mapa_json);
    validarLayoutAssentos_(parsed, Number(veiculo.qtd_assentos_fisicos_passageiros || 0));
    layout = parsed;
  }

  const qtd = Number(veiculo.qtd_assentos_fisicos_passageiros || 0);
  if (!layout) {
    layout = [];
    for (var i = 1; i <= qtd; i++) {
      const posIdx = (i - 1) % 4;
      const pos = (posIdx === 0 || posIdx === 3) ? 'JANELA' : 'CORREDOR';
      layout.push({
        numero_assento: ('0' + i).slice(-2),
        andar: 1,
        fileira: Math.floor((i - 1) / 4) + 1,
        posicao: pos,
        tipo_assento: veiculo.tipo_transporte === 'ONIBUS_LEITO' ? 'LEITO' : (veiculo.tipo_transporte === 'ONIBUS_SEMI_LEITO' ? 'SEMI_LEITO' : 'PADRAO')
      });
    }
  }

  const sh = ss.getSheetByName('ASSENTOS');
  const schema = obterSchemaAba_('ASSENTOS');
  const startRow = sh.getLastRow() + 1;
  const rows = layout.map(function (item) {
    return [
      novoUuid_(),
      idExcursao,
      String(item.numero_assento),
      Number(item.andar || 1),
      Number(item.fileira || 1),
      item.posicao || 'JANELA',
      item.tipo_assento || 'PADRAO',
      '',
      'LIBERADO',
      'NENHUM',
      '',
      '',
      agora,
      agora,
      idUsuario,
      idUsuario,
      false,
      '',
      ''
    ];
  });

  sh.getRange(startRow, 1, rows.length, schema.cabecalhos.length).setValues(rows);
  for (var r = 0; r < rows.length; r++) {
    aplicarFormulasLinha_(ss, 'ASSENTOS', startRow + r);
  }
}

function atualizarExcursao_(ss, ctx, idExcursao, payload) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');

  if (payload.qtd_assentos_veiculo !== undefined) {
    throw new Error('VALIDACAO: qtd_assentos_veiculo não pode ser alterado manualmente fora do veículo.');
  }

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    if (exc.status === 'CONCLUIDA' || exc.status === 'CANCELADA') {
      throw new Error('REGRA_NEGOCIO: Excursão concluída ou cancelada não pode ser editada.');
    }

    const editaveis = [
      'titulo', 'destino', 'uf_destino', 'modalidade', 'data_saida', 'hora_saida',
      'data_retorno', 'hora_retorno', 'inclui_hospedagem_passageiros', 'regime_hospedagem_padrao',
      'equipe_motorista_responsavel', 'equipe_demais_integrantes', 'observacoes_regras_especificas',
      'capacidade_legal_passageiros', 'qtd_base_planejada', 'preco_venda_padrao', 'sinal_minimo_percentual',
      'data_limite_quitacao', 'id_veiculo'
    ];
    const campos = { atualizado_em: agoraIso_(), atualizado_por: ctx.usuario.id };
    editaveis.forEach(function (k) {
      if (payload[k] !== undefined) campos[k] = payload[k];
    });
    if (campos.titulo !== undefined) {
      validarObrigatorio_(campos.titulo, 'titulo');
      campos.titulo = String(campos.titulo).trim();
    }
    if (campos.destino !== undefined) {
      validarObrigatorio_(campos.destino, 'destino');
      campos.destino = String(campos.destino).trim();
    }
    if (campos.uf_destino !== undefined) {
      campos.uf_destino = String(campos.uf_destino || '').trim().toUpperCase();
    }
    if (campos.hora_saida !== undefined) {
      campos.hora_saida = formatarHoraCurta_(campos.hora_saida) || formatarHoraCurta_(exc.hora_saida);
    }
    if (campos.hora_retorno !== undefined) {
      campos.hora_retorno = formatarHoraCurta_(campos.hora_retorno) || formatarHoraCurta_(exc.hora_retorno);
    }

    const occ = calcularOcupacaoExcursaoLive_(ss, exc.id);

    // Validação de veículo (se alterado ou existente)
    const idVeiculoAlvo = campos.id_veiculo !== undefined ? campos.id_veiculo : exc.id_veiculo;
    const veiculo = buscarPorIdAba_(ss, 'VEICULOS', idVeiculoAlvo);
    if (!veiculo || ehExcluidoLogico_(veiculo.excluido_logico) || veiculo.status !== 'ATIVO') {
      throw new Error('REGRA_NEGOCIO: Veículo inexistente ou inativo.');
    }
    if (campos.id_veiculo !== undefined && campos.id_veiculo !== exc.id_veiculo) {
      if (occ.assentosOcupados > 0) {
        throw new Error('REGRA_NEGOCIO: Não é possível trocar o veículo após alocação de assentos em reservas.');
      }
      if (Number(veiculo.qtd_assentos_fisicos_passageiros || 0) < Number(exc.qtd_assentos_veiculo || 0)) {
        throw new Error('CAPACIDADE_LEGAL_EXCEDIDA: Novo veículo possui menos assentos físicos que o mapa atual da excursão.');
      }
      campos.tipo_transporte_snapshot = veiculo.tipo_transporte;
    }

    const dataSaidaFinal = parseDataDiaExcursao_(campos.data_saida !== undefined ? campos.data_saida : exc.data_saida);
    const dataRetornoFinal = parseDataDiaExcursao_(campos.data_retorno !== undefined ? campos.data_retorno : exc.data_retorno);
    const dataSaidaStr = dataSaidaFinal ? formatarDataIsoCurta_(dataSaidaFinal) : '';
    const dataRetornoStr = dataRetornoFinal ? formatarDataIsoCurta_(dataRetornoFinal) : '';
    if (!dataSaidaFinal || !dataRetornoFinal || dataRetornoStr < dataSaidaStr) {
      throw new Error('VALIDACAO: data_retorno deve ser igual ou posterior a data_saida.');
    }
    if (campos.data_saida !== undefined) campos.data_saida = dataSaidaStr;
    if (campos.data_retorno !== undefined) campos.data_retorno = dataRetornoStr;
    if (campos.data_limite_quitacao !== undefined && campos.data_limite_quitacao !== '') {
      const dQuit = parseDataDiaExcursao_(campos.data_limite_quitacao);
      if (!dQuit) throw new Error('VALIDACAO: data_limite_quitacao inválida.');
      campos.data_limite_quitacao = formatarDataIsoCurta_(dQuit);
    }

    const horaSaidaFinal = campos.hora_saida !== undefined ? campos.hora_saida : formatarHoraCurta_(exc.hora_saida);
    const horaRetornoFinal = campos.hora_retorno !== undefined ? campos.hora_retorno : formatarHoraCurta_(exc.hora_retorno);
    const candidatoPeriodo = {
      data_saida: dataSaidaStr,
      hora_saida: horaSaidaFinal,
      data_retorno: dataRetornoStr,
      hora_retorno: horaRetornoFinal
    };
    if (dataSaidaStr === dataRetornoStr) {
      const pCheck = parsePeriodoExcursaoMs_(candidatoPeriodo);
      if (pCheck && pCheck.fim < pCheck.inicio) {
        throw new Error('VALIDACAO: hora_retorno deve ser igual ou posterior a hora_saida no mesmo dia.');
      }
    }

    verificarDuplicidadeAtivaExcursao_(
      ss,
      campos.titulo !== undefined ? campos.titulo : exc.titulo,
      campos.destino !== undefined ? campos.destino : exc.destino,
      dataSaidaStr,
      dataRetornoStr,
      exc.id
    );
    verificarConflitoHorarioVeiculo_(ss, idVeiculoAlvo, candidatoPeriodo, exc.id);

    const capVeiculo = validarInteiroEstrito_(veiculo.capacidade_legal_passageiros, 'veiculo.capacidade_legal_passageiros', 1);
    const capFinal = campos.capacidade_legal_passageiros !== undefined
      ? validarInteiroEstrito_(campos.capacidade_legal_passageiros, 'capacidade_legal_passageiros', 1)
      : Number(exc.capacidade_legal_passageiros || capVeiculo);

    if (capFinal > capVeiculo) {
      throw new Error('CAPACIDADE_LEGAL_EXCEDIDA: Capacidade da excursão (' + capFinal + ') supera limite do veículo (' + capVeiculo + ').');
    }
    if (capFinal < (occ.totaisAtivos + occ.tripulacaoSalao)) {
      throw new Error('REGRA_NEGOCIO: Nova capacidade legal inferior à ocupação atual (' + (occ.totaisAtivos + occ.tripulacaoSalao) + ').');
    }
    if (campos.capacidade_legal_passageiros !== undefined) {
      campos.capacidade_legal_passageiros = capFinal;
    }

    if (campos.preco_venda_padrao !== undefined) {
      campos.preco_venda_padrao = deCentavos_(paraCentavos_(campos.preco_venda_padrao, 'preco_venda_padrao', true));
    }
    if (campos.qtd_base_planejada !== undefined) {
      const q = validarInteiroEstrito_(campos.qtd_base_planejada, 'qtd_base_planejada', 1);
      if (q > capFinal) {
        throw new Error('VALIDACAO: qtd_base_planejada excede capacidade_legal_passageiros.');
      }
      campos.qtd_base_planejada = q;
    }
    if (campos.sinal_minimo_percentual !== undefined) {
      const sp = Number(campos.sinal_minimo_percentual);
      if (!Number.isFinite(sp) || sp < 0 || sp > 1) {
        throw new Error('VALIDACAO: sinal_minimo_percentual deve estar entre 0 e 1.');
      }
    }

    if (Array.isArray(payload.embarques)) {
      salvarEmbarquesExcursaoInterno_(ss, ctx, exc.id, payload.embarques, campos.atualizado_em);
    }

    atualizarCamposLinhaAba_(ss, 'EXCURSOES', exc._linha, campos);
    sincronizarStatusLotacaoExcursao_(ss, exc.id, ctx.usuario.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'EXCURSOES',
      id_registro: exc.id,
      acao: 'UPDATE',
      campos_alterados: Object.keys(campos),
      valor_anterior: exc,
      valor_novo: campos,
      motivo_ou_contexto: payload.motivo || 'Atualização de dados da excursão.',
      origem_sessao_id: ctx.sessao.id
    });

    if (payload.status && payload.status !== exc.status) {
      const excAtual = buscarPorIdAba_(ss, 'EXCURSOES', exc.id);
      if (excAtual && excAtual.status !== payload.status) {
        if (payload.status === 'CANCELADA') {
          cancelarExcursao_(ss, ctx, exc.id, { motivo: payload.motivo || 'Cancelamento via edição de excursão' });
        } else {
          atualizarStatusExcursao_(ss, ctx, exc.id, payload.status, payload.motivo || 'Atualização de status na edição.');
        }
      }
    }

    SpreadsheetApp.flush();
    return detalharExcursao_(ss, ctx, exc.id);
  });
}

function atualizarStatusExcursao_(ss, ctx, idExcursao, novoStatus, motivo) {
  exigirPermissao_(ctx, novoStatus === 'CONCLUIDA' ? 'excursoes:concluir' : 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');
  validarObrigatorio_(novoStatus, 'novo_status');

  const transicoes = {
    PLANEJAMENTO: ['ABERTA', 'CANCELADA'],
    ABERTA: ['LOTADA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CANCELADA'],
    LOTADA: ['ABERTA', 'CONFIRMADA', 'EM_ANDAMENTO', 'CANCELADA'],
    CONFIRMADA: ['LOTADA', 'EM_ANDAMENTO', 'CONCLUIDA', 'CANCELADA'],
    EM_ANDAMENTO: ['CONCLUIDA', 'CANCELADA'],
    CONCLUIDA: [],
    CANCELADA: []
  };

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    if (exc.status === novoStatus) return filtrarExcursaoPorPerfil_(exc, ctx);

    const permitidas = transicoes[exc.status] || [];
    if (permitidas.indexOf(novoStatus) === -1) {
      throw new Error('TRANSICAO_INVALIDA: Não é possível mudar excursão de ' + exc.status + ' para ' + novoStatus);
    }

    const campos = {
      status: novoStatus,
      atualizado_em: agoraIso_(),
      atualizado_por: ctx.usuario.id
    };

    if (exc.status === 'PLANEJAMENTO' && novoStatus === 'ABERTA' && Number(exc.orcamento_inicial_congelado || 0) === 0) {
      const fin = calcularPainelFinanceiroExcursaoLive_(ss, exc.id);
      campos.orcamento_inicial_congelado = roundMoeda_(fin.custo_fixo_previsto + fin.custo_variavel_unitario * Number(exc.qtd_base_planejada || 0));
    }

    atualizarCamposLinhaAba_(ss, 'EXCURSOES', exc._linha, campos);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'EXCURSOES',
      id_registro: exc.id,
      acao: 'UPDATE',
      campos_alterados: Object.keys(campos),
      valor_anterior: { status: exc.status, orcamento_inicial_congelado: exc.orcamento_inicial_congelado },
      valor_novo: campos,
      motivo_ou_contexto: motivo || ('Mudança de status da excursão para ' + novoStatus),
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return filtrarExcursaoPorPerfil_(buscarPorIdAba_(ss, 'EXCURSOES', exc.id), ctx);
  });
}

function cancelarExcursao_(ss, ctx, idExcursao, payload) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');
  const p = payload || {};
  const motivo = p.motivo !== undefined ? String(p.motivo).trim() : 'Cancelamento operacional confirmado';
  if (p.motivo !== undefined && motivo.length < 3) {
    throw new Error('VALIDACAO: Informe o motivo do cancelamento (mínimo 3 caracteres).');
  }

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    if (exc.status === 'CONCLUIDA') {
      throw new Error('REGRA_NEGOCIO: Excursão concluída não pode ser cancelada.');
    }
    if (exc.status === 'CANCELADA') {
      throw new Error('REGRA_NEGOCIO: Excursão já se encontra cancelada.');
    }

    const reservasExc = lerRegistrosAba_(ss, 'RESERVAS', false).filter(function (r) {
      return r.id_excursao === exc.id;
    });
    const resIdsMap = {};
    reservasExc.forEach(function (r) { resIdsMap[r.id] = true; });
    const pagamentosVinculados = lerRegistrosAba_(ss, 'PAGAMENTOS', false).filter(function (pg) {
      return Boolean(resIdsMap[pg.id_reserva]);
    });
    const despesasVinculadas = lerRegistrosAba_(ss, 'DESPESAS', false).filter(function (d) {
      return d.id_excursao === exc.id;
    });
    const custosVinculados = lerRegistrosAba_(ss, 'CUSTOS', false).filter(function (c) {
      return c.id_excursao === exc.id;
    });

    const reservasAtivasCount = reservasExc.filter(function (r) {
      return r.status !== 'CANCELADA' && r.status !== 'EXPIRADA';
    }).length;
    const movimentacoesCount = pagamentosVinculados.length + despesasVinculadas.length + custosVinculados.length;

    const agora = agoraIso_();
    const campos = {
      status: 'CANCELADA',
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'EXCURSOES', exc._linha, campos);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'EXCURSOES',
      id_registro: exc.id,
      acao: 'CANCEL',
      campos_alterados: ['status'],
      valor_anterior: { status: exc.status },
      valor_novo: {
        status: 'CANCELADA',
        reservas_vinculadas: reservasExc.length,
        reservas_ativas_vinculadas: reservasAtivasCount,
        movimentacoes_vinculadas: movimentacoesCount
      },
      motivo_ou_contexto: motivo || 'Cancelamento lógico de excursão.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return {
      excursao: filtrarExcursaoPorPerfil_(buscarPorIdAba_(ss, 'EXCURSOES', exc.id), ctx),
      reservas_vinculadas: reservasExc.length,
      reservas_ativas_vinculadas: reservasAtivasCount,
      movimentacoes_vinculadas: movimentacoesCount,
      exclusao_fisica: false
    };
  });
}

function salvarRoteiroExcursao_(ss, ctx, idExcursao, itens) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');
  if (!Array.isArray(itens)) throw new Error('VALIDACAO: itens deve ser um array.');

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    const res = salvarRoteiroExcursaoInterno_(ss, ctx, idExcursao, itens, agoraIso_());
    SpreadsheetApp.flush();
    return res;
  });
}

function salvarRoteiroExcursaoInterno_(ss, ctx, idExcursao, itens, agora) {
  const salvos = [];
  itens.forEach(function (item) {
    if (item.id && item.excluir) {
      const atual = buscarPorIdAba_(ss, 'EXCURSAO_ROTEIRO', item.id);
      if (atual && atual.id_excursao === idExcursao && !ehExcluidoLogico_(atual.excluido_logico)) {
        atualizarCamposLinhaAba_(ss, 'EXCURSAO_ROTEIRO', atual._linha, {
          excluido_logico: true, excluido_em: agora, excluido_por: ctx.usuario.id,
          atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      }
      return;
    }

    const diaNum = validarInteiroEstrito_(item.dia_numero, 'dia_numero', 1);
    validarObrigatorio_(item.titulo_atividade, 'titulo_atividade');

    if (item.id) {
      const atual = buscarPorIdAba_(ss, 'EXCURSAO_ROTEIRO', item.id);
      if (!atual || atual.id_excursao !== idExcursao) throw new Error('NAO_ENCONTRADO: Item de roteiro inválido.');
      const campos = {
        dia_numero: diaNum,
        data_atividade: item.data_atividade !== undefined ? item.data_atividade : atual.data_atividade,
        hora_inicio: item.hora_inicio !== undefined ? item.hora_inicio : atual.hora_inicio,
        hora_fim: item.hora_fim !== undefined ? item.hora_fim : atual.hora_fim,
        ordem_no_dia: Number(item.ordem_no_dia || atual.ordem_no_dia || 1),
        tipo_bloco: item.tipo_bloco || atual.tipo_bloco,
        titulo_atividade: String(item.titulo_atividade).trim(),
        local_ou_estabelecimento: item.local_ou_estabelecimento !== undefined ? item.local_ou_estabelecimento : atual.local_ou_estabelecimento,
        descricao_detalhada: item.descricao_detalhada !== undefined ? item.descricao_detalhada : atual.descricao_detalhada,
        orientacoes_passageiros: item.orientacoes_passageiros !== undefined ? item.orientacoes_passageiros : atual.orientacoes_passageiros,
        status: item.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'EXCURSAO_ROTEIRO', atual._linha, campos);
      salvos.push(Object.assign({ id: atual.id }, campos));
    } else {
      const novo = {
        id: novoUuid_(),
        id_excursao: idExcursao,
        dia_numero: diaNum,
        data_atividade: item.data_atividade || '',
        hora_inicio: item.hora_inicio || '',
        hora_fim: item.hora_fim || '',
        ordem_no_dia: Number(item.ordem_no_dia || 1),
        tipo_bloco: item.tipo_bloco || 'PASSEIO',
        titulo_atividade: String(item.titulo_atividade).trim(),
        local_ou_estabelecimento: item.local_ou_estabelecimento || '',
        descricao_detalhada: item.descricao_detalhada || '',
        orientacoes_passageiros: item.orientacoes_passageiros || '',
        status: item.status || 'ATIVO',
        criado_em: agora,
        atualizado_em: agora,
        criado_por: ctx.usuario.id,
        atualizado_por: ctx.usuario.id,
        excluido_logico: false,
        excluido_em: '',
        excluido_por: ''
      };
      inserirRegistroAba_(ss, 'EXCURSAO_ROTEIRO', novo);
      salvos.push(novo);
    }
  });

  registrarAuditoria_(ss, {
    id_usuario: ctx.usuario.id,
    perfil_usuario: ctx.usuario.perfil,
    aba_entidade: 'EXCURSAO_ROTEIRO',
    id_registro: idExcursao,
    acao: 'UPDATE',
    campos_alterados: ['roteiro'],
    valor_anterior: {},
    valor_novo: { quantidade_itens: salvos.length },
    motivo_ou_contexto: 'Atualização de roteiro diário da excursão.',
    origem_sessao_id: ctx.sessao.id
  });
  return salvos;
}

function salvarServicosExcursao_(ss, ctx, idExcursao, itens) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');
  if (!Array.isArray(itens)) throw new Error('VALIDACAO: itens deve ser um array.');

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    const res = salvarServicosExcursaoInterno_(ss, ctx, idExcursao, itens, agoraIso_());
    SpreadsheetApp.flush();
    return res;
  });
}

function salvarServicosExcursaoInterno_(ss, ctx, idExcursao, itens, agora) {
  const salvos = [];
  itens.forEach(function (item, idx) {
    if (item.id && item.excluir) {
      const atual = buscarPorIdAba_(ss, 'EXCURSAO_SERVICOS', item.id);
      if (atual && atual.id_excursao === idExcursao && !ehExcluidoLogico_(atual.excluido_logico)) {
        atualizarCamposLinhaAba_(ss, 'EXCURSAO_SERVICOS', atual._linha, {
          excluido_logico: true, excluido_em: agora, excluido_por: ctx.usuario.id,
          atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      }
      return;
    }

    validarObrigatorio_(item.nome_item, 'nome_item');
    if (item.id) {
      const atual = buscarPorIdAba_(ss, 'EXCURSAO_SERVICOS', item.id);
      if (!atual || atual.id_excursao !== idExcursao) throw new Error('NAO_ENCONTRADO: Serviço da excursão inválido.');
      const valOpc = item.valor_opcional_referencia !== undefined
        ? deCentavos_(paraCentavos_(item.valor_opcional_referencia, 'valor_opcional_referencia', true))
        : atual.valor_opcional_referencia;
      const campos = {
        categoria_servico: item.categoria_servico || atual.categoria_servico,
        nome_item: String(item.nome_item).trim(),
        esta_incluido: item.esta_incluido !== undefined ? Boolean(item.esta_incluido) : atual.esta_incluido,
        valor_opcional_referencia: valOpc,
        ordem_exibicao: item.ordem_exibicao !== undefined ? Number(item.ordem_exibicao) : atual.ordem_exibicao,
        observacoes: item.observacoes !== undefined ? item.observacoes : atual.observacoes,
        status: item.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'EXCURSAO_SERVICOS', atual._linha, campos);
      salvos.push(Object.assign({ id: atual.id }, campos));
    } else {
      const valOpc = deCentavos_(paraCentavos_(item.valor_opcional_referencia !== undefined ? item.valor_opcional_referencia : 0, 'valor_opcional_referencia', true));
      const novo = {
        id: novoUuid_(),
        id_excursao: idExcursao,
        categoria_servico: item.categoria_servico || 'Personalizado',
        nome_item: String(item.nome_item).trim(),
        esta_incluido: item.esta_incluido !== false,
        valor_opcional_referencia: valOpc,
        ordem_exibicao: Number(item.ordem_exibicao || idx + 1),
        observacoes: item.observacoes || '',
        status: item.status || 'ATIVO',
        criado_em: agora,
        atualizado_em: agora,
        criado_por: ctx.usuario.id,
        atualizado_por: ctx.usuario.id,
        excluido_logico: false,
        excluido_em: '',
        excluido_por: ''
      };
      inserirRegistroAba_(ss, 'EXCURSAO_SERVICOS', novo);
      salvos.push(novo);
    }
  });
  return salvos;
}

function salvarEmbarquesExcursao_(ss, ctx, idExcursao, itens) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(idExcursao, 'id_excursao');
  if (!Array.isArray(itens)) throw new Error('VALIDACAO: itens deve ser um array.');

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    const res = salvarEmbarquesExcursaoInterno_(ss, ctx, idExcursao, itens, agoraIso_());
    SpreadsheetApp.flush();
    return res;
  });
}

function salvarEmbarquesExcursaoInterno_(ss, ctx, idExcursao, itens, agora) {
  const existentes = lerRegistrosAba_(ss, 'EMBARQUES', false).filter(function (e) { return e.id_excursao === idExcursao; });
  const salvos = [];

  itens.forEach(function (item, idx) {
    if (item.id && item.excluir) {
      const atual = buscarPorIdAba_(ss, 'EMBARQUES', item.id);
      if (atual && atual.id_excursao === idExcursao) {
        atualizarCamposLinhaAba_(ss, 'EMBARQUES', atual._linha, {
          excluido_logico: true, excluido_em: agora, excluido_por: ctx.usuario.id,
          status: 'CANCELADO', atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      }
      return;
    }

    validarObrigatorio_(item.id_ponto_embarque, 'id_ponto_embarque');
    const ponto = buscarPorIdAba_(ss, 'PONTOS_EMBARQUE', item.id_ponto_embarque);
    if (!ponto || ehExcluidoLogico_(ponto.excluido_logico)) throw new Error('NAO_ENCONTRADO: Ponto de embarque inválido.');

    const ordem = validarInteiroEstrito_(item.ordem_parada !== undefined ? item.ordem_parada : idx + 1, 'ordem_parada', 1);
    const conflito = existentes.find(function (e) {
      return e.id !== item.id && e.status !== 'CANCELADO' && (e.id_ponto_embarque === item.id_ponto_embarque || Number(e.ordem_parada) === ordem);
    });
    if (conflito) {
      throw new Error('DUPLICIDADE: Ponto de embarque ou ordem de parada já cadastrado nesta excursão.');
    }

    if (item.id) {
      const atual = buscarPorIdAba_(ss, 'EMBARQUES', item.id);
      const campos = {
        id_ponto_embarque: item.id_ponto_embarque,
        ordem_parada: ordem,
        horario_embarque: item.horario_embarque || atual.horario_embarque,
        tolerancia_minutos: Number(item.tolerancia_minutos !== undefined ? item.tolerancia_minutos : atual.tolerancia_minutos),
        instrucoes_especificas: item.instrucoes_especificas !== undefined ? item.instrucoes_especificas : atual.instrucoes_especificas,
        status: item.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'EMBARQUES', atual._linha, campos);
      salvos.push(Object.assign({ id: atual.id }, campos));
    } else {
      const novo = {
        id: novoUuid_(),
        id_excursao: idExcursao,
        id_ponto_embarque: item.id_ponto_embarque,
        ordem_parada: ordem,
        horario_embarque: item.horario_embarque || '06:00',
        tolerancia_minutos: Number(item.tolerancia_minutos !== undefined ? item.tolerancia_minutos : 15),
        instrucoes_especificas: item.instrucoes_especificas || '',
        status: item.status || 'ATIVO',
        criado_em: agora,
        atualizado_em: agora,
        criado_por: ctx.usuario.id,
        atualizado_por: ctx.usuario.id,
        excluido_logico: false,
        excluido_em: '',
        excluido_por: ''
      };
      inserirRegistroAba_(ss, 'EMBARQUES', novo);
      existentes.push(novo);
      salvos.push(novo);
    }
  });
  return salvos;
}

function bloquearOuLiberarAssento_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'excursoes:escrever');
  validarObrigatorio_(payload.id_assento, 'id_assento');
  validarObrigatorio_(payload.status_configuracao, 'status_configuracao');
  if (payload.status_configuracao !== 'BLOQUEADO' && payload.status_configuracao !== 'LIBERADO') {
    throw new Error('VALIDACAO: status_configuracao deve ser BLOQUEADO ou LIBERADO.');
  }

  return executarComLock_(function () {
    const assento = buscarPorIdAba_(ss, 'ASSENTOS', payload.id_assento);
    if (!assento || ehExcluidoLogico_(assento.excluido_logico)) throw new Error('NAO_ENCONTRADO: Assento inexistente.');

    const exc = buscarPorIdAba_(ss, 'EXCURSOES', assento.id_excursao);
    if (!exc || exc.status === 'CONCLUIDA' || exc.status === 'CANCELADA') {
      throw new Error('REGRA_NEGOCIO: Excursão concluída ou cancelada não permite alterar bloqueio de assentos.');
    }

    const bloqueando = payload.status_configuracao === 'BLOQUEADO';
    const tipoBloqueio = bloqueando ? (payload.tipo_bloqueio || 'TRIPULACAO_GUIA') : 'NENHUM';

    if (bloqueando) {
      const occ = calcularOcupacaoExcursaoLive_(ss, assento.id_excursao);
      if (occ.assentosOcupadosIds[assento.id]) {
        throw new Error('ASSENTO_OCUPADO: Não é possível bloquear um assento ocupado por passageiro.');
      }
      if (tipoBloqueio === 'TRIPULACAO_GUIA' && assento.tipo_bloqueio !== 'TRIPULACAO_GUIA' && occ.vagasLegaisDisponiveis < 1) {
        throw new Error('CAPACIDADE_ESGOTADA: Não há vaga legal disponível para alocar equipe/guia no salão.');
      }
    }

    const campos = {
      status_configuracao: bloqueando ? 'BLOQUEADO' : 'LIBERADO',
      tipo_bloqueio: tipoBloqueio,
      motivo_bloqueio: bloqueando ? (payload.motivo_bloqueio || 'Bloqueio operacional') : '',
      atualizado_em: agoraIso_(),
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'ASSENTOS', assento._linha, campos);

    // Sincroniza status ABERTA <-> LOTADA após alteração de assentos bloqueados/liberados
    sincronizarStatusLotacaoExcursao_(ss, assento.id_excursao, ctx.usuario.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'ASSENTOS',
      id_registro: assento.id,
      acao: 'UPDATE',
      campos_alterados: Object.keys(campos),
      valor_anterior: { status_configuracao: assento.status_configuracao, tipo_bloqueio: assento.tipo_bloqueio },
      valor_novo: campos,
      motivo_ou_contexto: 'Alteração de bloqueio de assento.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    const out = buscarPorIdAba_(ss, 'ASSENTOS', assento.id);
    delete out._linha;
    return out;
  });
}

function salvarCustoExcursao_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:despesas');
  validarObrigatorio_(payload.id_excursao, 'id_excursao');
  validarObrigatorio_(payload.categoria, 'categoria');
  validarObrigatorio_(payload.descricao, 'descricao');
  validarObrigatorio_(payload.tipo_custo, 'tipo_custo');

  const valorUnitCents = paraCentavos_(payload.valor_unitario_previsto, 'valor_unitario_previsto', true);
  const fator = validarNumeroPositivo_(payload.fator_quantidade !== undefined ? payload.fator_quantidade : 1, 'fator_quantidade', false);

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', payload.id_excursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    if (payload.id_fornecedor) {
      const forn = buscarPorIdAba_(ss, 'FORNECEDORES', payload.id_fornecedor);
      if (!forn || ehExcluidoLogico_(forn.excluido_logico)) throw new Error('NAO_ENCONTRADO: Fornecedor inexistente.');
    }

    const agora = agoraIso_();
    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'CUSTOS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico) || atual.id_excursao !== payload.id_excursao) {
        throw new Error('NAO_ENCONTRADO: Item de custo inexistente.');
      }
      const campos = {
        id_fornecedor: payload.id_fornecedor !== undefined ? payload.id_fornecedor : atual.id_fornecedor,
        categoria: String(payload.categoria).trim(),
        subtipo_aplicacao: payload.subtipo_aplicacao || atual.subtipo_aplicacao,
        descricao: String(payload.descricao).trim(),
        tipo_custo: payload.tipo_custo,
        unidade_medida: payload.unidade_medida !== undefined ? payload.unidade_medida : atual.unidade_medida,
        valor_unitario_previsto: deCentavos_(valorUnitCents),
        fator_quantidade: fator,
        data_contratacao_prevista: payload.data_contratacao_prevista !== undefined ? payload.data_contratacao_prevista : atual.data_contratacao_prevista,
        data_vencimento_prevista: payload.data_vencimento_prevista !== undefined ? payload.data_vencimento_prevista : atual.data_vencimento_prevista,
        status: payload.status || atual.status,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'CUSTOS', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'CUSTOS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: payload.motivo || 'Atualização de custo orçado.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      const out = buscarPorIdAba_(ss, 'CUSTOS', atual.id);
      delete out._linha;
      return out;
    }

    const id = novoUuid_();
    const novo = {
      id: id,
      id_excursao: payload.id_excursao,
      id_fornecedor: payload.id_fornecedor || '',
      categoria: String(payload.categoria).trim(),
      subtipo_aplicacao: payload.subtipo_aplicacao || 'GERAL_EXCURSAO',
      descricao: String(payload.descricao).trim(),
      tipo_custo: payload.tipo_custo,
      unidade_medida: payload.unidade_medida || 'UNIDADE',
      valor_unitario_previsto: deCentavos_(valorUnitCents),
      fator_quantidade: fator,
      data_contratacao_prevista: payload.data_contratacao_prevista || '',
      data_vencimento_prevista: payload.data_vencimento_prevista || '',
      status: payload.status || 'ATIVO',
      observacoes: payload.observacoes || '',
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
    inserirRegistroAba_(ss, 'CUSTOS', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CUSTOS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['categoria', 'tipo_custo', 'valor_unitario_previsto', 'fator_quantidade'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Inclusão de custo previsto na excursão.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    const criado = buscarPorIdAba_(ss, 'CUSTOS', id);
    delete criado._linha;
    return criado;
  });
}

function criarSimulacaoOcupacao_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'simulacoes:escrever');
  validarObrigatorio_(payload.id_excursao, 'id_excursao');
  validarObrigatorio_(payload.nome_cenario, 'nome_cenario');
  const ocupacaoSim = validarInteiroEstrito_(payload.ocupacao_simulada_qtd, 'ocupacao_simulada_qtd', 0);
  const precoSimCents = paraCentavos_(payload.preco_simulado_passageiro, 'preco_simulado_passageiro', true);

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', payload.id_excursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

    const fin = calcularPainelFinanceiroExcursaoLive_(ss, exc.id);
    const custoFixoRef = payload.custo_fixo_referencia !== undefined
      ? deCentavos_(paraCentavos_(payload.custo_fixo_referencia, 'custo_fixo_referencia', true))
      : fin.custo_fixo_previsto;
    const custoVarRef = payload.custo_variavel_unitario_referencia !== undefined
      ? deCentavos_(paraCentavos_(payload.custo_variavel_unitario_referencia, 'custo_variavel_unitario_referencia', true))
      : fin.custo_variavel_unitario;

    const agora = agoraIso_();
    const id = novoUuid_();
    const novo = {
      id: id,
      id_excursao: exc.id,
      nome_cenario: String(payload.nome_cenario).trim(),
      ocupacao_simulada_qtd: ocupacaoSim,
      preco_simulado_passageiro: deCentavos_(precoSimCents),
      custo_fixo_referencia: custoFixoRef,
      custo_variavel_unitario_referencia: custoVarRef,
      cenario_selecionado: Boolean(payload.cenario_selecionado),
      status: payload.status || 'ATIVO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'SIMULACOES_OCUPACAO', novo);

    const custoVarTotal = roundMoeda_(novo.ocupacao_simulada_qtd * custoVarRef);
    const custoTotal = roundMoeda_(custoFixoRef + custoVarTotal);
    const receitaBruta = roundMoeda_(novo.ocupacao_simulada_qtd * novo.preco_simulado_passageiro);
    const margemUnit = roundMoeda_(novo.preco_simulado_passageiro - custoVarRef);
    const lucro = roundMoeda_(receitaBruta - custoTotal);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'SIMULACOES_OCUPACAO',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['nome_cenario', 'ocupacao_simulada_qtd', 'preco_simulado_passageiro'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Simulação de ocupação e precificação.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();

    return Object.assign({}, novo, {
      custo_variavel_total_simulado: custoVarTotal,
      custo_total_simulado: custoTotal,
      custo_por_passageiro_simulado: novo.ocupacao_simulada_qtd > 0 ? roundMoeda_(custoTotal / novo.ocupacao_simulada_qtd) : 0,
      receita_bruta_simulada: receitaBruta,
      margem_contribuicao_unitaria_simulada: margemUnit,
      lucro_liquido_simulado: lucro,
      margem_lucro_percentual: receitaBruta > 0 ? roundMoeda_(lucro / receitaBruta) : 0,
      ponto_equilibrio_cenario: margemUnit > 0 ? Math.ceil(custoFixoRef / margemUnit) : 'INVIAVEL'
    });
  });
}
