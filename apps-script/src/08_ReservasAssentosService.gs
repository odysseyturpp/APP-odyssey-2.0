/**
 * 08_ReservasAssentosService.gs
 * Gestão de Clientes, Passageiros (LGPD + janela temporal), Pré-reservas atômicas com LockService,
 * troca de assento, check-in, manifesto ANTT, cancelamento, política operacional de NO_SHOW,
 * expiração em lote otimizada e lista de espera validada.
 */

function listarClientes_(ss, ctx) {
  exigirPermissao_(ctx, 'clientes:ler');
  return lerRegistrosAba_(ss, 'CLIENTES', false).map(function (c) {
    return filtrarClientePorPerfil_(c, ctx);
  });
}

function salvarCliente_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'clientes:escrever');
  validarObrigatorio_(payload.nome_completo, 'nome_completo');
  validarObrigatorio_(payload.telefone_whatsapp, 'telefone_whatsapp');

  return executarComLock_(function () {
    const agora = agoraIso_();
    let cpfNorm = '';
    if (payload.cpf_numero && String(payload.cpf_numero).trim() !== '') {
      cpfNorm = validarCpfDigitos_(payload.cpf_numero);
    }
    const cpfHash = cpfNorm ? hashDocumento_(cpfNorm) : '';
    const cpfMask = cpfNorm ? mascararDocumento_(cpfNorm) : '';
    const existentes = lerRegistrosAba_(ss, 'CLIENTES', false);

    if (cpfHash) {
      const dup = existentes.find(function (c) {
        return c.cpf_hash === cpfHash && c.id !== payload.id;
      });
      if (dup) {
        throw new Error('DUPLICIDADE: Já existe cliente cadastrado com este CPF.');
      }
    }

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'CLIENTES', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Cliente inexistente.');
      const campos = {
        nome_completo: String(payload.nome_completo).trim(),
        data_nascimento: payload.data_nascimento !== undefined ? payload.data_nascimento : atual.data_nascimento,
        telefone_whatsapp: String(payload.telefone_whatsapp).trim(),
        email: payload.email !== undefined ? String(payload.email).trim().toLowerCase() : atual.email,
        cidade_uf: payload.cidade_uf !== undefined ? payload.cidade_uf : atual.cidade_uf,
        origem_contato: payload.origem_contato !== undefined ? payload.origem_contato : atual.origem_contato,
        base_legal_tratamento: payload.base_legal_tratamento || atual.base_legal_tratamento,
        finalidade_tratamento: payload.finalidade_tratamento || atual.finalidade_tratamento,
        consentimento_marketing: payload.consentimento_marketing !== undefined ? Boolean(payload.consentimento_marketing) : atual.consentimento_marketing,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      if (cpfNorm) {
        campos.cpf_hash = cpfHash;
        campos.cpf_mascarado = cpfMask;
        campos.cpf_numero = String(payload.cpf_numero).trim();
      }
      atualizarCamposLinhaAba_(ss, 'CLIENTES', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'CLIENTES',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização cadastral de cliente.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      return filtrarClientePorPerfil_(buscarPorIdAba_(ss, 'CLIENTES', atual.id), ctx);
    }

    const retencaoDias = obterConfiguracaoNumero_(ss, 'retencao_dados_pessoais_dias', 1825);
    const prazoRet = new Date(Date.now() + retencaoDias * 86400000);
    const id = novoUuid_();
    const novo = {
      id: id,
      nome_completo: String(payload.nome_completo).trim(),
      cpf_hash: cpfHash,
      cpf_mascarado: cpfMask,
      cpf_numero: payload.cpf_numero ? String(payload.cpf_numero).trim() : '',
      data_nascimento: payload.data_nascimento || '',
      telefone_whatsapp: String(payload.telefone_whatsapp).trim(),
      email: payload.email ? String(payload.email).trim().toLowerCase() : '',
      cidade_uf: payload.cidade_uf || '',
      origem_contato: payload.origem_contato || 'WHATSAPP',
      base_legal_tratamento: payload.base_legal_tratamento || 'EXECUCAO_CONTRATO',
      finalidade_tratamento: payload.finalidade_tratamento || 'Gestão de reservas e contratos de excursão Odyssey Tur.',
      data_registro_base_legal: agora,
      consentimento_marketing: Boolean(payload.consentimento_marketing),
      data_consentimento_marketing: payload.consentimento_marketing ? agora : '',
      prazo_retencao_ate: Utilities.formatDate(prazoRet, ODYSSEY_CONFIG.TIMEZONE, 'yyyy-MM-dd'),
      anonimizado: false,
      data_anonimizacao: '',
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
    inserirRegistroAba_(ss, 'CLIENTES', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CLIENTES',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['nome_completo', 'base_legal_tratamento'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Cadastro de cliente com base legal LGPD.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return filtrarClientePorPerfil_(novo, ctx);
  });
}

function excluirCliente_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'clientes:escrever');
  const idCliente = payload && (payload.id_cliente || payload.id);
  validarObrigatorio_(idCliente, 'id_cliente');

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'CLIENTES', idCliente);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) {
      throw new Error('NAO_ENCONTRADO: Cliente inexistente ou já excluído.');
    }

    const refs = [];
    const checkSheet = function (nomeAba, label, pred) {
      if (!ss.getSheetByName(nomeAba)) return;
      const ativos = lerRegistrosAba_(ss, nomeAba, false);
      if (ativos.some(pred)) {
        refs.push(label);
      }
    };

    checkSheet('PASSAGEIROS', 'PASSAGEIROS', function (p) {
      return p.id_cliente_pessoa === idCliente || p.id_cliente_responsavel_padrao === idCliente;
    });
    checkSheet('RESERVAS', 'RESERVAS', function (r) {
      return r.id_cliente === idCliente;
    });
    checkSheet('LISTA_ESPERA', 'LISTA_ESPERA', function (w) {
      return w.id_cliente === idCliente;
    });
    checkSheet('PAGAMENTOS', 'PAGAMENTOS', function (pg) {
      return pg.id_cliente === idCliente;
    });
    checkSheet('CRM_LEADS', 'CRM_LEADS', function (l) {
      return l.id_cliente === idCliente;
    });
    checkSheet('CRM_INTERACOES', 'CRM_INTERACOES', function (i) {
      return i.id_cliente === idCliente;
    });
    checkSheet('CRM_TAREFAS', 'CRM_TAREFAS', function (t) {
      return t.id_cliente === idCliente;
    });
    checkSheet('COTACOES', 'COTACOES', function (c) {
      return c.id_cliente === idCliente;
    });
    checkSheet('VENDAS_INTERMEDIADAS', 'VENDAS_INTERMEDIADAS', function (v) {
      return v.id_cliente_comprador === idCliente;
    });
    checkSheet('VENDA_PASSAGEIROS', 'VENDA_PASSAGEIROS', function (vp) {
      return vp.id_cliente_pessoa === idCliente;
    });
    checkSheet('LANCAMENTOS_FINANCEIROS', 'LANCAMENTOS_FINANCEIROS', function (lf) {
      return lf.id_cliente === idCliente;
    });

    if (refs.length > 0) {
      throw new Error('REGRA_NEGOCIO: Cliente não pode ser excluído pois possui registros vinculados em: ' + refs.join(', ') + '.');
    }

    const agora = agoraIso_();
    atualizarCamposLinhaAba_(ss, 'CLIENTES', atual._linha, {
      status: 'INATIVO',
      excluido_logico: true,
      excluido_em: agora,
      excluido_por: ctx.usuario.id,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CLIENTES',
      id_registro: atual.id,
      acao: 'DELETE',
      campos_alterados: ['excluido_logico', 'status', 'excluido_em', 'excluido_por'],
      valor_anterior: { status: atual.status, excluido_logico: false },
      valor_novo: { status: 'INATIVO', excluido_logico: true, excluido_em: agora },
      motivo_ou_contexto: (payload && payload.motivo) || 'Exclusão lógica de cliente sem vínculos ativos.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return {
      ok: true,
      id: atual.id,
      excluido_logico: true,
      excluido_em: agora
    };
  });
}

function verificarJanelaSensivelPassageiroBatch_(idPassageiro, idExcursaoOpcional, diasAntes, resPax, reservasMap, excursoesMap) {
  const agoraMs = Date.now();
  return resPax.some(function (rp) {
    if (rp.id_passageiro !== idPassageiro || rp.status === 'CANCELADO') return false;
    if (idExcursaoOpcional && rp.id_excursao !== idExcursaoOpcional) return false;
    const res = reservasMap[rp.id_reserva];
    if (!res || ehExcluidoLogico_(res.excluido_logico) || res.status === 'CANCELADA' || res.status === 'EXPIRADA') return false;
    const exc = excursoesMap[rp.id_excursao];
    if (!exc || exc.status === 'CANCELADA') return false;
    const dSaida = parseDataSeguro_(exc.data_saida);
    const dRetorno = parseDataSeguro_(exc.data_retorno) || dSaida;
    if (!dSaida) return false;
    const inicioJanela = dSaida.getTime() - diasAntes * 86400000;
    const fimJanela = dRetorno.getTime() + 86400000;
    return agoraMs >= inicioJanela && agoraMs <= fimJanela;
  });
}

function listarPassageiros_(ss, ctx, filtros) {
  exigirPermissao_(ctx, 'passageiros:ler');
  const f = filtros || {};
  const passageiros = lerRegistrosAba_(ss, 'PASSAGEIROS', false);
  const precisaJanela = passageiros.some(function (p) { return Boolean(p.possui_observacao_embarque); });
  let diasAntes = 7;
  let resPax = [];
  let reservasMap = {};
  let excursoesMap = {};

  if (precisaJanela) {
    diasAntes = obterConfiguracaoNumero_(ss, 'janela_acesso_sensivel_antes_dias', 7);
    resPax = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
    reservasMap = mapearPorId_(lerRegistrosAba_(ss, 'RESERVAS', false));
    excursoesMap = mapearPorId_(lerRegistrosAba_(ss, 'EXCURSOES', false));
  }

  let revelouSensivel = false;
  const resultado = passageiros
    .filter(function (p) {
      if (f.id_cliente && p.id_cliente_pessoa !== f.id_cliente && p.id_cliente_responsavel_padrao !== f.id_cliente) return false;
      return true;
    })
    .map(function (p) {
      const janela = p.possui_observacao_embarque
        ? verificarJanelaSensivelPassageiroBatch_(p.id, f.id_excursao, diasAntes, resPax, reservasMap, excursoesMap)
        : false;
      const filtrado = filtrarPassageiroPorPerfil_(p, ctx, janela);
      if (p.observacao_sensivel_restrita && filtrado.observacao_sensivel_restrita === p.observacao_sensivel_restrita) {
        revelouSensivel = true;
      }
      return filtrado;
    });

  if (revelouSensivel) {
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PASSAGEIROS',
      id_registro: f.id_excursao || 'LISTAGEM_GERAL',
      acao: 'ACESSO_DADO_SENSIVEL',
      campos_alterados: ['observacao_sensivel_restrita'],
      valor_anterior: {},
      valor_novo: { total_listados: resultado.length },
      motivo_ou_contexto: 'Consulta autorizada a dados/restrições de embarque de passageiros.',
      origem_sessao_id: ctx.sessao.id
    });
  }

  return resultado;
}

function salvarPassageiro_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'passageiros:escrever');
  validarObrigatorio_(payload.nome_completo, 'nome_completo');
  validarObrigatorio_(payload.documento_tipo, 'documento_tipo');

  const docValidado = validarDocumentoPassageiro_(payload.documento_tipo, payload.documento_numero);

  return executarComLock_(function () {
    const agora = agoraIso_();
    const docNorm = docValidado.normalizado;
    const docHash = docNorm ? hashDocumento_(docNorm) : '';
    const docMask = docValidado.numero
      ? mascararDocumento_(docValidado.numero)
      : (docValidado.tipo === 'SEM_DOCUMENTO' ? 'Sem documento' : '');
    const existentes = lerRegistrosAba_(ss, 'PASSAGEIROS', false);

    if (docHash) {
      const dup = existentes.find(function (p) {
        return p.documento_hash === docHash && p.id !== payload.id;
      });
      if (dup) {
        throw new Error('DUPLICIDADE: Já existe passageiro cadastrado com este documento.');
      }
    }

    const idClientePessoa = payload.id_cliente_pessoa !== undefined
      ? String(payload.id_cliente_pessoa || '').trim()
      : undefined;

    if (idClientePessoa) {
      const cliPessoa = buscarPorIdAba_(ss, 'CLIENTES', idClientePessoa);
      if (!cliPessoa || ehExcluidoLogico_(cliPessoa.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Cliente/pessoa informado em id_cliente_pessoa não encontrado.');
      }
      const dupPessoa = existentes.find(function (p) {
        return p.id_cliente_pessoa === idClientePessoa && p.id !== payload.id;
      });
      if (dupPessoa) {
        throw new Error('DUPLICIDADE: Esta pessoa do cadastro central já possui registro próprio de passageiro (' + dupPessoa.id + ').');
      }
    }

    if (payload.id_cliente_responsavel_padrao) {
      const cliResp = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente_responsavel_padrao);
      if (!cliResp || ehExcluidoLogico_(cliResp.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Responsável padrão informado não encontrado em CLIENTES.');
      }
    }

    const obsSensivel = payload.observacao_sensivel_restrita !== undefined
      ? String(payload.observacao_sensivel_restrita || '').trim()
      : undefined;

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'PASSAGEIROS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Passageiro inexistente.');
      const novaObs = obsSensivel !== undefined ? obsSensivel : atual.observacao_sensivel_restrita;
      const campos = {
        id_cliente_responsavel_padrao: payload.id_cliente_responsavel_padrao !== undefined ? payload.id_cliente_responsavel_padrao : atual.id_cliente_responsavel_padrao,
        id_cliente_pessoa: idClientePessoa !== undefined ? idClientePessoa : (atual.id_cliente_pessoa || ''),
        nome_completo: String(payload.nome_completo).trim(),
        documento_tipo: docValidado.tipo,
        documento_hash: docHash,
        documento_mascarado: docMask,
        documento_numero: docValidado.numero,
        orgao_emissor: payload.orgao_emissor !== undefined ? payload.orgao_emissor : atual.orgao_emissor,
        data_nascimento: payload.data_nascimento !== undefined ? payload.data_nascimento : atual.data_nascimento,
        telefone_contato: payload.telefone_contato !== undefined ? payload.telefone_contato : atual.telefone_contato,
        contato_emergencia_nome: payload.contato_emergencia_nome !== undefined ? payload.contato_emergencia_nome : atual.contato_emergencia_nome,
        contato_emergencia_telefone: payload.contato_emergencia_telefone !== undefined ? payload.contato_emergencia_telefone : atual.contato_emergencia_telefone,
        possui_observacao_embarque: Boolean(novaObs),
        observacao_sensivel_restrita: novaObs,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'PASSAGEIROS', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'PASSAGEIROS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: atual,
        valor_novo: campos,
        motivo_ou_contexto: 'Atualização cadastral de passageiro.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      return filtrarPassageiroPorPerfil_(buscarPorIdAba_(ss, 'PASSAGEIROS', atual.id), ctx, true);
    }

    const retencaoDias = obterConfiguracaoNumero_(ss, 'retencao_dados_pessoais_dias', 1825);
    const prazoRet = new Date(Date.now() + retencaoDias * 86400000);
    const id = novoUuid_();
    const novo = {
      id: id,
      id_cliente_responsavel_padrao: payload.id_cliente_responsavel_padrao || '',
      id_cliente_pessoa: idClientePessoa || '',
      nome_completo: String(payload.nome_completo).trim(),
      documento_tipo: docValidado.tipo,
      documento_hash: docHash,
      documento_mascarado: docMask,
      documento_numero: docValidado.numero,
      orgao_emissor: payload.orgao_emissor || '',
      data_nascimento: payload.data_nascimento || '',
      telefone_contato: payload.telefone_contato || '',
      contato_emergencia_nome: payload.contato_emergencia_nome || '',
      contato_emergencia_telefone: payload.contato_emergencia_telefone || '',
      possui_observacao_embarque: Boolean(obsSensivel),
      observacao_sensivel_restrita: obsSensivel || '',
      base_legal_tratamento: payload.base_legal_tratamento || 'OBRIGACAO_LEGAL_REGULATORIA',
      finalidade_tratamento: payload.finalidade_tratamento || 'Emissão de lista/manifesto ANTT e logística segura de embarque.',
      data_registro_base_legal: agora,
      consentimento_marketing: Boolean(payload.consentimento_marketing),
      data_consentimento_marketing: payload.consentimento_marketing ? agora : '',
      prazo_retencao_ate: Utilities.formatDate(prazoRet, ODYSSEY_CONFIG.TIMEZONE, 'yyyy-MM-dd'),
      anonimizado: false,
      data_anonimizacao: '',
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
    inserirRegistroAba_(ss, 'PASSAGEIROS', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PASSAGEIROS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['nome_completo', 'documento_tipo', 'base_legal_tratamento'],
      valor_anterior: {},
      valor_novo: novo,
      motivo_ou_contexto: 'Cadastro de passageiro com base legal LGPD.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return filtrarPassageiroPorPerfil_(novo, ctx, true);
  });
}

function mapearPorId_(lista) {
  const m = {};
  lista.forEach(function (item) { m[item.id] = item; });
  return m;
}

/**
 * Calcula ocupação em tempo real diretamente das abas-fonte (independente do recálculo assíncrono do Sheets).
 * Inclui contagem explícita de NO_SHOW: assentos em NO_SHOW ficam retidos por padrão, exceto quando liberados
 * explicitamente em excursão ainda não em andamento/concluída.
 */
function calcularOcupacaoExcursaoLive_(ss, idExcursao) {
  const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
  if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

  const capLegal = Number(exc.capacidade_legal_passageiros || 0);
  const qtdAssentosVeiculo = Number(exc.qtd_assentos_veiculo || 0);

  const assentos = lerRegistrosAba_(ss, 'ASSENTOS', false).filter(function (a) { return a.id_excursao === idExcursao; });
  const reservasMap = mapearPorId_(lerRegistrosAba_(ss, 'RESERVAS', false));
  const resPax = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false).filter(function (rp) { return rp.id_excursao === idExcursao; });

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
  const assentosOcupadosIds = {};
  const passageirosAtivosIds = {};

  resPax.forEach(function (rp) {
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

    passageirosAtivosIds[rp.id_passageiro] = rp.id;
    if (rp.ocupa_assento) {
      assentosOcupados++;
      if (rp.id_assento) assentosOcupadosIds[rp.id_assento] = rp.id;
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

  return {
    capacidadeLegal: capLegal,
    qtdAssentosVeiculo: qtdAssentosVeiculo,
    assentosOcupados: assentosOcupados,
    semAssento: semAssento,
    passageirosNoShow: passageirosNoShow,
    totaisAtivos: totaisAtivos,
    confirmados: confirmados,
    assentosBloqueados: assentosBloqueados,
    tripulacaoSalao: tripulacaoSalao,
    vagasAssentoDisponiveis: vagasAssentoDisponiveis,
    vagasLegaisDisponiveis: vagasLegaisDisponiveis,
    vagasDisponiveis: Math.min(vagasAssentoDisponiveis, vagasLegaisDisponiveis),
    assentosOcupadosIds: assentosOcupadosIds,
    passageirosAtivosIds: passageirosAtivosIds
  };
}

function sincronizarStatusLotacaoExcursao_(ss, idExcursao, idUsuario) {
  const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
  if (!exc || ehExcluidoLogico_(exc.excluido_logico)) return;
  if (exc.status !== 'ABERTA' && exc.status !== 'LOTADA') return;

  const occ = calcularOcupacaoExcursaoLive_(ss, idExcursao);
  if (exc.status === 'ABERTA' && occ.vagasDisponiveis === 0) {
    atualizarCamposLinhaAba_(ss, 'EXCURSOES', exc._linha, {
      status: 'LOTADA', atualizado_em: agoraIso_(), atualizado_por: idUsuario || 'SISTEMA'
    });
  } else if (exc.status === 'LOTADA' && occ.vagasDisponiveis > 0) {
    atualizarCamposLinhaAba_(ss, 'EXCURSOES', exc._linha, {
      status: 'ABERTA', atualizado_em: agoraIso_(), atualizado_por: idUsuario || 'SISTEMA'
    });
  }
}

function criarPreReserva_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'reservas:escrever');
  validarObrigatorio_(payload.id_excursao, 'id_excursao');
  validarObrigatorio_(payload.id_cliente, 'id_cliente');
  if (!Array.isArray(payload.passageiros) || payload.passageiros.length === 0) {
    throw new Error('VALIDACAO: Informe ao menos 1 passageiro para a reserva.');
  }

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', payload.id_excursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    if (['PLANEJAMENTO', 'CONCLUIDA', 'CANCELADA'].indexOf(exc.status) !== -1) {
      throw new Error('REGRA_NEGOCIO: Excursão no status ' + exc.status + ' não aceita novas reservas.');
    }

    const cliente = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente);
    if (!cliente || ehExcluidoLogico_(cliente.excluido_logico) || cliente.status === 'BLOQUEADO') {
      throw new Error('REGRA_NEGOCIO: Cliente inexistente ou bloqueado.');
    }

    const occ = calcularOcupacaoExcursaoLive_(ss, exc.id);
    const assentosExc = mapearPorId_(lerRegistrosAba_(ss, 'ASSENTOS', false).filter(function (a) { return a.id_excursao === exc.id; }));
    const embarquesExc = mapearPorId_(lerRegistrosAba_(ss, 'EMBARQUES', false).filter(function (e) { return e.id_excursao === exc.id && e.status !== 'CANCELADO'; }));
    const passageirosDb = mapearPorId_(lerRegistrosAba_(ss, 'PASSAGEIROS', false));

    let novosComAssento = 0;
    const novosTotal = payload.passageiros.length;
    const seenPax = {};
    const seenAssentos = {};
    let valorBrutoCents = 0;

    const itensNormalizados = payload.passageiros.map(function (item) {
      validarObrigatorio_(item.id_passageiro, 'passageiros[].id_passageiro');
      validarObrigatorio_(item.id_embarque, 'passageiros[].id_embarque');

      const pax = passageirosDb[item.id_passageiro];
      if (!pax || ehExcluidoLogico_(pax.excluido_logico)) throw new Error('NAO_ENCONTRADO: Passageiro inválido (' + item.id_passageiro + ').');
      if (occ.passageirosAtivosIds[item.id_passageiro] || seenPax[item.id_passageiro]) {
        throw new Error('DUPLICIDADE: Passageiro já possui vaga ativa nesta excursão.');
      }
      seenPax[item.id_passageiro] = true;

      if (!embarquesExc[item.id_embarque]) {
        throw new Error('NAO_ENCONTRADO: Embarque inválido para esta excursão.');
      }

      const catTarifa = item.categoria_tarifa || 'ADULTO';
      const ocupaAssento = catTarifa === 'CRIANCA_COLO' ? false : (item.ocupa_assento !== false);
      let idAssento = '';

      if (ocupaAssento) {
        novosComAssento++;
        validarObrigatorio_(item.id_assento, 'passageiros[].id_assento');
        const assento = assentosExc[item.id_assento];
        if (!assento) throw new Error('NAO_ENCONTRADO: Assento não pertence à excursão.');
        if (assento.status_configuracao === 'BLOQUEADO') {
          throw new Error('ASSENTO_BLOQUEADO: Assento ' + assento.numero_assento + ' está bloqueado (' + assento.tipo_bloqueio + ').');
        }
        if (occ.assentosOcupadosIds[assento.id] || seenAssentos[assento.id]) {
          throw new Error('ASSENTO_OCUPADO: Assento ' + assento.numero_assento + ' já está ocupado.');
        }
        seenAssentos[assento.id] = true;
        idAssento = assento.id;
      }

      const valorIndCents = item.valor_individual !== undefined
        ? paraCentavos_(item.valor_individual, 'valor_individual', true)
        : (catTarifa === 'CRIANCA_COLO' || catTarifa === 'CORTESIA' ? 0 : paraCentavos_(exc.preco_venda_padrao || 0, 'preco_venda_padrao', true));
      valorBrutoCents += valorIndCents;

      return {
        id_passageiro: item.id_passageiro,
        id_assento: idAssento,
        id_embarque: item.id_embarque,
        categoria_tarifa: catTarifa,
        ocupa_assento: ocupaAssento,
        valor_individual: deCentavos_(valorIndCents)
      };
    });

    if (novosTotal > occ.vagasLegaisDisponiveis) {
      throw new Error('CAPACIDADE_LEGAL_EXCEDIDA: Restam apenas ' + occ.vagasLegaisDisponiveis + ' vagas na capacidade legal do veículo.');
    }
    if (novosComAssento > occ.vagasAssentoDisponiveis) {
      throw new Error('ASSENTOS_INSUFICIENTES: Restam apenas ' + occ.vagasAssentoDisponiveis + ' assentos físicos disponíveis.');
    }

    const descontoCents = paraCentavos_(payload.desconto_valor !== undefined ? payload.desconto_valor : 0, 'desconto_valor', true);
    if (descontoCents > valorBrutoCents) {
      throw new Error('VALIDACAO: Desconto não pode superar valor bruto da reserva.');
    }

    const agora = new Date();
    const agoraIso = agora.toISOString();
    const prazoHoras = Number(payload.prazo_validade_horas || obterConfiguracaoNumero_(ss, 'prazo_validade_pre_reserva_horas', 24));
    const prazoValidade = new Date(agora.getTime() + prazoHoras * 3600000).toISOString();
    const valorLiquidoCents = valorBrutoCents - descontoCents;
    const valorLiquido = deCentavos_(valorLiquidoCents);
    const sinalPerc = Number(exc.sinal_minimo_percentual || 0.3);
    const valorSinalPrev = payload.valor_sinal_previsto !== undefined
      ? deCentavos_(paraCentavos_(payload.valor_sinal_previsto, 'valor_sinal_previsto', true))
      : deCentavos_(Math.round(valorLiquidoCents * sinalPerc));

    // Pré-validação estrita das parcelas em centavos antes de qualquer escrita
    if (Array.isArray(payload.parcelas) && payload.parcelas.length > 0) {
      let somaPreCents = 0;
      payload.parcelas.forEach(function (pc) {
        validarObrigatorio_(pc.data_vencimento, 'parcelas[].data_vencimento');
        if (!parseDataSeguro_(pc.data_vencimento)) {
          throw new Error('VALIDACAO: Data de vencimento inválida na parcela.');
        }
        somaPreCents += paraCentavos_(pc.valor_previsto, 'parcelas[].valor_previsto', false);
      });
      if (somaPreCents > valorLiquidoCents) {
        throw new Error('VALIDACAO: Soma das parcelas (' + deCentavos_(somaPreCents) + ') excede valor líquido da reserva (' + valorLiquido + ').');
      }
    }

    const idReserva = novoUuid_();
    const codigoReserva = payload.codigo_reserva || ('RES-' + idReserva.slice(0, 8).toUpperCase());

    const reservaObj = {
      id: idReserva,
      codigo_reserva: codigoReserva,
      id_excursao: exc.id,
      id_cliente: cliente.id,
      data_reserva: agoraIso,
      prazo_validade_reserva: prazoValidade,
      canal_venda: payload.canal_venda || 'WHATSAPP',
      desconto_valor: deCentavos_(descontoCents),
      motivo_desconto: payload.motivo_desconto || '',
      valor_sinal_previsto: valorSinalPrev,
      regra_cancelamento_aplicada: 'NENHUMA',
      valor_multa_retida: 0,
      observacoes_internas: payload.observacoes_internas || '',
      motivo_cancelamento: '',
      data_cancelamento: '',
      status: payload.status_inicial === 'AGUARDANDO_SINAL' ? 'AGUARDANDO_SINAL' : 'PRE_RESERVA',
      arquivado: false,
      arquivado_em: '',
      criado_em: agoraIso,
      atualizado_em: agoraIso,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    const linhaReserva = inserirRegistroAba_(ss, 'RESERVAS', reservaObj);
    const linhasRp = [];
    const rpCriados = [];
    let parcelasCriadas = [];

    try {
      itensNormalizados.forEach(function (it) {
        const rp = {
          id: novoUuid_(),
          id_reserva: idReserva,
          id_excursao: exc.id,
          id_passageiro: it.id_passageiro,
          id_assento: it.id_assento,
          id_embarque: it.id_embarque,
          categoria_tarifa: it.categoria_tarifa,
          ocupa_assento: it.ocupa_assento,
          valor_individual: it.valor_individual,
          checkin_realizado: false,
          checkin_em: '',
          checkin_por: '',
          status: 'ATIVO',
          criado_em: agoraIso,
          atualizado_em: agoraIso,
          criado_por: ctx.usuario.id,
          atualizado_por: ctx.usuario.id,
          excluido_logico: false,
          excluido_em: '',
          excluido_por: ''
        };
        const linhaRp = inserirRegistroAba_(ss, 'RESERVA_PASSAGEIROS', rp);
        linhasRp.push(linhaRp);
        rpCriados.push(rp);
      });

      if (Array.isArray(payload.parcelas) && payload.parcelas.length > 0) {
        parcelasCriadas = gerarParcelasReservaInterno_(ss, ctx, reservaObj, valorLiquido, payload.parcelas, false, agoraIso);
      }
    } catch (errComp) {
      linhasRp.forEach(function (lrp) {
        atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', lrp, {
          status: 'CANCELADO', excluido_logico: true, excluido_em: agoraIso, excluido_por: ctx.usuario.id
        });
      });
      atualizarCamposLinhaAba_(ss, 'RESERVAS', linhaReserva, {
        status: 'CANCELADA', excluido_logico: true, excluido_em: agoraIso, excluido_por: ctx.usuario.id,
        motivo_cancelamento: 'Compensação automática por falha na criação.'
      });
      throw errComp;
    }

    sincronizarStatusLotacaoExcursao_(ss, exc.id, ctx.usuario.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'RESERVAS',
      id_registro: idReserva,
      acao: 'CREATE',
      campos_alterados: ['id_excursao', 'id_cliente', 'passageiros', 'status'],
      valor_anterior: {},
      valor_novo: { codigo_reserva: codigoReserva, qtd_passageiros: rpCriados.length, valor_liquido: valorLiquido },
      motivo_ou_contexto: 'Criação atômica de pré-reserva e bloqueio de assentos.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    const podeFinCriar = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
    const reservaSaida = Object.assign({}, reservaObj, {
      valor_total_bruto: deCentavos_(valorBrutoCents),
      valor_total_liquido: valorLiquido
    });
    if (!podeFinCriar) {
      delete reservaSaida.total_taxas_operadora;
      delete reservaSaida.valor_efetivamente_liquidado;
      delete reservaSaida.valor_a_liquidar_operadora;
      delete reservaSaida.valor_liquido_recebido;
      delete reservaSaida.saldo_devedor;
    }
    return {
      reserva: reservaSaida,
      passageiros: rpCriados,
      parcelas: podeFinCriar ? parcelasCriadas : []
    };
  });
}

function enriquecerValoresReservaLive_(r, resPaxLista, pagoLiqPorResCents) {
  const valorBruto = r.valor_total_bruto !== '' && r.valor_total_bruto !== undefined
    ? Number(r.valor_total_bruto)
    : (() => {
        const ehHist = r.status === 'CANCELADA' || r.status === 'EXPIRADA' || r.status === 'NO_SHOW';
        let soma = 0;
        resPaxLista.forEach(function (rp) {
          if (rp.id_reserva !== r.id) return;
          if (!ehHist && rp.status === 'CANCELADO') return;
          soma += Math.round(Number(rp.valor_individual || 0) * 100);
        });
        return deCentavos_(soma);
      })();
  const desc = Number(r.desconto_valor || 0);
  const valorLiq = r.valor_total_liquido !== '' && r.valor_total_liquido !== undefined
    ? Number(r.valor_total_liquido)
    : Math.max(0, roundMoeda_(valorBruto - desc));
  const valorRec = r.valor_liquido_recebido !== '' && r.valor_liquido_recebido !== undefined
    ? Number(r.valor_liquido_recebido)
    : deCentavos_(pagoLiqPorResCents[r.id] || 0);
  const baseEco = (r.status === 'CANCELADA' || r.status === 'EXPIRADA')
    ? Math.min(valorLiq, Number(r.valor_multa_retida || 0))
    : valorLiq;
  const saldoDev = r.saldo_devedor !== '' && r.saldo_devedor !== undefined
    ? Number(r.saldo_devedor)
    : Math.max(0, roundMoeda_(baseEco - valorRec));

  return {
    valor_total_bruto: valorBruto,
    valor_total_liquido: valorLiq,
    valor_liquido_recebido: valorRec,
    saldo_devedor: saldoDev
  };
}

function calcularMapaPagoLiquidoPorReserva_(ss) {
  const estornos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
  const estPorPgCents = {};
  estornos.forEach(function (e) {
    if (e.status === 'CONFIRMADO') {
      estPorPgCents[e.id_pagamento] = (estPorPgCents[e.id_pagamento] || 0) + Math.round(Number(e.valor_estorno || 0) * 100);
    }
  });
  const pagoPorResCents = {};
  lerRegistrosAba_(ss, 'PAGAMENTOS', false).forEach(function (pg) {
    if (pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO') return;
    const bruto = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
    const est = estPorPgCents[pg.id] || 0;
    pagoPorResCents[pg.id_reserva] = (pagoPorResCents[pg.id_reserva] || 0) + Math.max(0, bruto - est);
  });
  return pagoPorResCents;
}

function listarReservas_(ss, ctx, filtros) {
  exigirPermissao_(ctx, 'reservas:ler');
  const f = filtros || {};
  const podeFinanceiro = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
  const resPaxTodos = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
  const pagoLiqPorResCents = podeFinanceiro ? calcularMapaPagoLiquidoPorReserva_(ss) : {};

  return lerRegistrosAba_(ss, 'RESERVAS', false)
    .filter(function (r) {
      if (f.id_excursao && r.id_excursao !== f.id_excursao) return false;
      if (f.id_cliente && r.id_cliente !== f.id_cliente) return false;
      if (f.status && r.status !== f.status) return false;
      return true;
    })
    .map(function (r) {
      const c = Object.assign({}, r, enriquecerValoresReservaLive_(r, resPaxTodos, pagoLiqPorResCents));
      delete c._linha;
      if (!podeFinanceiro) {
        delete c.total_taxas_operadora;
        delete c.valor_efetivamente_liquidado;
        delete c.valor_a_liquidar_operadora;
        delete c.valor_liquido_recebido;
        delete c.saldo_devedor;
      }
      return c;
    });
}

function detalharReserva_(ss, ctx, idReserva) {
  exigirPermissao_(ctx, 'reservas:ler');
  validarObrigatorio_(idReserva, 'id_reserva');

  const res = buscarPorIdAba_(ss, 'RESERVAS', idReserva);
  if (!res || ehExcluidoLogico_(res.excluido_logico)) throw new Error('NAO_ENCONTRADO: Reserva inexistente.');

  const podeFin = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
  const passageirosRes = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false)
    .filter(function (rp) { return rp.id_reserva === idReserva; })
    .map(function (rp) { const x = Object.assign({}, rp); delete x._linha; return x; });

  const pagoLiqPorResCents = podeFin ? calcularMapaPagoLiquidoPorReserva_(ss) : {};
  const rCopy = Object.assign({}, res, enriquecerValoresReservaLive_(res, passageirosRes, pagoLiqPorResCents));
  delete rCopy._linha;

  if (!podeFin) {
    delete rCopy.total_taxas_operadora;
    delete rCopy.valor_efetivamente_liquidado;
    delete rCopy.valor_a_liquidar_operadora;
    delete rCopy.valor_liquido_recebido;
    delete rCopy.saldo_devedor;
  }

  const parcelas = podeFin
    ? lerRegistrosAba_(ss, 'PARCELAS', false)
        .filter(function (p) { return p.id_reserva === idReserva; })
        .map(function (p) { const x = Object.assign({}, p); delete x._linha; return x; })
        .sort(function (a, b) { return Number(a.numero_parcela) - Number(b.numero_parcela); })
    : [];

  const pagamentos = podeFin
    ? lerRegistrosAba_(ss, 'PAGAMENTOS', false)
        .filter(function (pg) { return pg.id_reserva === idReserva; })
        .map(function (pg) { const x = Object.assign({}, pg); delete x._linha; return x; })
    : [];

  return {
    reserva: rCopy,
    passageiros: passageirosRes,
    parcelas: parcelas,
    pagamentos: pagamentos
  };
}

function trocarAssentoPassageiro_(ss, ctx, idReservaPassageiro, idNovoAssento, motivo) {
  exigirPermissao_(ctx, 'reservas:escrever');
  validarObrigatorio_(idReservaPassageiro, 'id_reserva_passageiro');
  validarObrigatorio_(idNovoAssento, 'id_novo_assento');

  return executarComLock_(function () {
    const rp = buscarPorIdAba_(ss, 'RESERVA_PASSAGEIROS', idReservaPassageiro);
    if (!rp || ehExcluidoLogico_(rp.excluido_logico) || rp.status === 'CANCELADO' || rp.status === 'NO_SHOW') {
      throw new Error('NAO_ENCONTRADO: Passageiro da reserva inexistente ou inativo.');
    }
    const res = buscarPorIdAba_(ss, 'RESERVAS', rp.id_reserva);
    if (!res || res.status === 'CANCELADA' || res.status === 'EXPIRADA' || res.status === 'NO_SHOW') {
      throw new Error('REGRA_NEGOCIO: Reserva inativa não permite troca de assento.');
    }

    const assentoNovo = buscarPorIdAba_(ss, 'ASSENTOS', idNovoAssento);
    if (!assentoNovo || ehExcluidoLogico_(assentoNovo.excluido_logico) || assentoNovo.id_excursao !== rp.id_excursao) {
      throw new Error('NAO_ENCONTRADO: Novo assento não pertence à excursão.');
    }
    if (assentoNovo.status_configuracao === 'BLOQUEADO') {
      throw new Error('ASSENTO_BLOQUEADO: Novo assento está bloqueado.');
    }

    const occ = calcularOcupacaoExcursaoLive_(ss, rp.id_excursao);
    if (occ.assentosOcupadosIds[idNovoAssento] && occ.assentosOcupadosIds[idNovoAssento] !== rp.id) {
      throw new Error('ASSENTO_OCUPADO: Novo assento já está ocupado por outro passageiro.');
    }
    if (!rp.ocupa_assento && occ.vagasAssentoDisponiveis < 1) {
      throw new Error('ASSENTOS_INSUFICIENTES: Sem assento físico disponível.');
    }

    const assentoAntigo = rp.id_assento;
    atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', rp._linha, {
      id_assento: idNovoAssento,
      ocupa_assento: true,
      atualizado_em: agoraIso_(),
      atualizado_por: ctx.usuario.id
    });
    sincronizarStatusLotacaoExcursao_(ss, rp.id_excursao, ctx.usuario.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'RESERVA_PASSAGEIROS',
      id_registro: rp.id,
      acao: 'UPDATE',
      campos_alterados: ['id_assento', 'ocupa_assento'],
      valor_anterior: { id_assento: assentoAntigo },
      valor_novo: { id_assento: idNovoAssento },
      motivo_ou_contexto: motivo || 'Troca de assento do passageiro.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    const out = buscarPorIdAba_(ss, 'RESERVA_PASSAGEIROS', rp.id);
    delete out._linha;
    return out;
  });
}

function realizarCheckinPassageiro_(ss, ctx, idReservaPassageiro, realizado) {
  exigirPermissao_(ctx, 'reservas:escrever');
  validarObrigatorio_(idReservaPassageiro, 'id_reserva_passageiro');

  return executarComLock_(function () {
    const rp = buscarPorIdAba_(ss, 'RESERVA_PASSAGEIROS', idReservaPassageiro);
    if (!rp || ehExcluidoLogico_(rp.excluido_logico) || rp.status === 'CANCELADO' || rp.status === 'NO_SHOW') {
      throw new Error('NAO_ENCONTRADO: Passageiro da reserva inválido.');
    }
    const res = buscarPorIdAba_(ss, 'RESERVAS', rp.id_reserva);
    if (!res || (res.status !== 'CONFIRMADA_PARCIAL' && res.status !== 'QUITADA')) {
      throw new Error('REGRA_NEGOCIO: Check-in permitido apenas para reservas confirmadas ou quitadas.');
    }

    const flag = realizado !== false;
    const agora = agoraIso_();
    const campos = {
      checkin_realizado: flag,
      checkin_em: flag ? agora : '',
      checkin_por: flag ? ctx.usuario.id : '',
      status: flag ? 'EMBARCADO' : 'ATIVO',
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', rp._linha, campos);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'RESERVA_PASSAGEIROS',
      id_registro: rp.id,
      acao: 'UPDATE',
      campos_alterados: Object.keys(campos),
      valor_anterior: { checkin_realizado: rp.checkin_realizado, status: rp.status },
      valor_novo: campos,
      motivo_ou_contexto: flag ? 'Check-in de embarque realizado.' : 'Check-in desfeito.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    const out = buscarPorIdAba_(ss, 'RESERVA_PASSAGEIROS', rp.id);
    delete out._linha;
    return out;
  });
}

function gerarManifestoAntt_(ss, ctx, idExcursao) {
  exigirPermissao_(ctx, 'reservas:ler');
  exigirPermissao_(ctx, 'passageiros:documento_completo');
  validarObrigatorio_(idExcursao, 'id_excursao');

  const exc = buscarPorIdAba_(ss, 'EXCURSOES', idExcursao);
  if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');

  const reservasMap = mapearPorId_(lerRegistrosAba_(ss, 'RESERVAS', false));
  const paxMap = mapearPorId_(lerRegistrosAba_(ss, 'PASSAGEIROS', false));
  const assentosMap = mapearPorId_(lerRegistrosAba_(ss, 'ASSENTOS', false));
  const embarquesMap = mapearPorId_(lerRegistrosAba_(ss, 'EMBARQUES', false));
  const pontosMap = mapearPorId_(lerRegistrosAba_(ss, 'PONTOS_EMBARQUE', false));

  const lista = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false)
    .filter(function (rp) {
      if (rp.id_excursao !== idExcursao || rp.status === 'CANCELADO') return false;
      const r = reservasMap[rp.id_reserva];
      return r && !ehExcluidoLogico_(r.excluido_logico) && (r.status === 'CONFIRMADA_PARCIAL' || r.status === 'QUITADA');
    })
    .map(function (rp) {
      const p = paxMap[rp.id_passageiro] || {};
      const a = assentosMap[rp.id_assento] || {};
      const eb = embarquesMap[rp.id_embarque] || {};
      const pt = pontosMap[eb.id_ponto_embarque] || {};
      return {
        id_reserva_passageiro: rp.id,
        nome_completo: p.nome_completo || '',
        documento_tipo: p.documento_tipo || '',
        documento_numero: p.documento_numero || '',
        orgao_emissor: p.orgao_emissor || '',
        data_nascimento: p.data_nascimento || '',
        categoria_tarifa: rp.categoria_tarifa,
        ocupa_assento: rp.ocupa_assento,
        numero_assento: rp.ocupa_assento ? (a.numero_assento || '') : 'COLO',
        ponto_embarque: pt.nome_ponto || '',
        horario_embarque: eb.horario_embarque || '',
        checkin_realizado: Boolean(rp.checkin_realizado)
      };
    });

  registrarAuditoria_(ss, {
    id_usuario: ctx.usuario.id,
    perfil_usuario: ctx.usuario.perfil,
    aba_entidade: 'PASSAGEIROS',
    id_registro: idExcursao,
    acao: 'ACESSO_DADO_SENSIVEL',
    campos_alterados: ['documento_numero'],
    valor_anterior: {},
    valor_novo: { total_passageiros_manifesto: lista.length },
    motivo_ou_contexto: 'Geração de manifesto de passageiros ANTT.',
    origem_sessao_id: ctx.sessao.id
  });

  return {
    excursao: {
      id: exc.id,
      codigo_excursao: exc.codigo_excursao,
      titulo: exc.titulo,
      destino: exc.destino,
      data_saida: exc.data_saida,
      data_retorno: exc.data_retorno,
      tipo_transporte: exc.tipo_transporte_snapshot,
      capacidade_legal: exc.capacidade_legal_passageiros
    },
    gerado_em: agoraIso_(),
    total_passageiros: lista.length,
    passageiros: lista
  };
}

function cancelarReserva_(ss, ctx, idReserva, payload) {
  exigirPermissao_(ctx, 'reservas:cancelar');
  validarObrigatorio_(idReserva, 'id_reserva');

  return executarComLock_(function () {
    const res = buscarPorIdAba_(ss, 'RESERVAS', idReserva);
    if (!res || ehExcluidoLogico_(res.excluido_logico)) throw new Error('NAO_ENCONTRADO: Reserva inexistente.');
    if (res.status === 'CANCELADA' || res.status === 'EXPIRADA') {
      throw new Error('REGRA_NEGOCIO: Reserva já se encontra ' + res.status + '.');
    }

    const estPend = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false).find(function (e) {
      return e.id_reserva === idReserva && e.status === 'PENDENTE';
    });
    if (estPend) {
      throw new Error('OPERACAO_INTERROMPIDA: Reserva possui estorno PENDENTE (' + estPend.id + '). Execute recuperação antes de cancelar.');
    }

    const p = payload || {};
    const regra = p.regra_cancelamento_aplicada || 'REEMBOLSO_INTEGRAL';
    const valorTotalLiqCents = paraCentavos_(calcularValorLiquidoReservaLive_(ss, res), 'valor_total_liquido', true);
    let multaCents = p.valor_multa_retida !== undefined ? paraCentavos_(p.valor_multa_retida, 'valor_multa_retida', true) : 0;
    if (regra === 'REEMBOLSO_INTEGRAL') multaCents = 0;
    if (multaCents > valorTotalLiqCents) {
      throw new Error('VALIDACAO: Valor de multa retida não pode ultrapassar o valor total líquido da reserva.');
    }

    const agora = agoraIso_();
    const campos = {
      status: 'CANCELADA',
      regra_cancelamento_aplicada: regra,
      valor_multa_retida: deCentavos_(multaCents),
      motivo_cancelamento: p.motivo_cancelamento || 'Cancelamento operacional',
      data_cancelamento: agora,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'RESERVAS', res._linha, campos);

    const rps = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false).filter(function (rp) {
      return rp.id_reserva === idReserva && rp.status !== 'CANCELADO';
    });
    rps.forEach(function (rp) {
      atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', rp._linha, {
        status: 'CANCELADO', atualizado_em: agora, atualizado_por: ctx.usuario.id
      });
    });

    const parcelas = lerRegistrosAba_(ss, 'PARCELAS', false).filter(function (pc) {
      return pc.id_reserva === idReserva && (pc.status === 'ABERTA' || pc.status === 'PARCIAL');
    });
    parcelas.forEach(function (pc) {
      atualizarCamposLinhaAba_(ss, 'PARCELAS', pc._linha, {
        status: 'CANCELADA', atualizado_em: agora, atualizado_por: ctx.usuario.id
      });
    });

    sincronizarStatusLotacaoExcursao_(ss, res.id_excursao, ctx.usuario.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'RESERVAS',
      id_registro: idReserva,
      acao: 'CANCEL',
      campos_alterados: ['status', 'regra_cancelamento_aplicada', 'valor_multa_retida'],
      valor_anterior: { status: res.status },
      valor_novo: campos,
      motivo_ou_contexto: campos.motivo_cancelamento,
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return detalharReserva_(ss, ctx, idReserva);
  });
}

/**
 * Política operacional de NO_SHOW:
 * - Por padrão (liberar_assento !== true), o passageiro passa para NO_SHOW mantendo o assento retido
 *   no manifesto/contrato da viagem (evitando reabertura indevida de vaga com o veículo já em trânsito).
 * - Caso payload.liberar_assento === true, somente é permitido se a excursão ainda estiver pré-viagem
 *   (ABERTA, LOTADA ou CONFIRMADA), liberando o assento (RESERVA_PASSAGEIROS -> CANCELADO) e
 *   ressincronizando a lotação da excursão.
 */
function marcarNoShowReserva_(ss, ctx, idReserva, payload) {
  exigirPermissao_(ctx, 'reservas:cancelar');
  validarObrigatorio_(idReserva, 'id_reserva');

  return executarComLock_(function () {
    const res = buscarPorIdAba_(ss, 'RESERVAS', idReserva);
    if (!res || ehExcluidoLogico_(res.excluido_logico)) throw new Error('NAO_ENCONTRADO: Reserva inexistente.');
    if (res.status !== 'CONFIRMADA_PARCIAL' && res.status !== 'QUITADA') {
      throw new Error('REGRA_NEGOCIO: NO_SHOW aplica-se apenas a reservas confirmadas ou quitadas.');
    }

    const p = payload || {};
    const liberarAssento = p.liberar_assento === true;
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', res.id_excursao);
    if (liberarAssento && (!exc || ['ABERTA', 'LOTADA', 'CONFIRMADA'].indexOf(exc.status) === -1)) {
      throw new Error('REGRA_NEGOCIO: Liberação de assento em NO_SHOW permitida somente antes da saída (status atual: ' + (exc ? exc.status : 'DESCONHECIDO') + ').');
    }

    const agora = agoraIso_();
    const valorLiquidoCents = paraCentavos_(calcularValorLiquidoReservaLive_(ss, res), 'valor_liquido', true);
    const multaCents = p.valor_multa_retida !== undefined
      ? Math.min(valorLiquidoCents, paraCentavos_(p.valor_multa_retida, 'valor_multa_retida', true))
      : valorLiquidoCents;

    atualizarCamposLinhaAba_(ss, 'RESERVAS', res._linha, {
      status: 'NO_SHOW',
      regra_cancelamento_aplicada: p.regra_cancelamento_aplicada || 'RETENCAO_INTEGRAL_NO_SHOW',
      valor_multa_retida: deCentavos_(multaCents),
      motivo_cancelamento: p.motivo_cancelamento || 'Não comparecimento no embarque (NO_SHOW).',
      data_cancelamento: agora,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });

    const statusRpDestino = liberarAssento ? 'CANCELADO' : 'NO_SHOW';
    lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false)
      .filter(function (rp) { return rp.id_reserva === idReserva && (rp.status === 'ATIVO' || rp.status === 'EMBARCADO'); })
      .forEach(function (rp) {
        atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', rp._linha, {
          status: statusRpDestino, atualizado_em: agora, atualizado_por: ctx.usuario.id
        });
      });

    if (liberarAssento) {
      sincronizarStatusLotacaoExcursao_(ss, res.id_excursao, ctx.usuario.id);
    }

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'RESERVAS',
      id_registro: idReserva,
      acao: 'UPDATE',
      campos_alterados: ['status', 'regra_cancelamento_aplicada', 'valor_multa_retida'],
      valor_anterior: { status: res.status },
      valor_novo: { status: 'NO_SHOW', liberar_assento: liberarAssento, status_passageiros: statusRpDestino },
      motivo_ou_contexto: 'Marcação de No-Show no embarque (assento ' + (liberarAssento ? 'liberado pré-embarque' : 'retido por política padrão') + ').',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return detalharReserva_(ss, ctx, idReserva);
  });
}

function expirarPreReservasVencidas_(ss, ctxSistema) {
  return executarComLock_(function () {
    const agoraMs = Date.now();
    const agoraIso = new Date(agoraMs).toISOString();
    const usuarioId = ctxSistema && ctxSistema.usuario ? ctxSistema.usuario.id : 'SISTEMA';
    const perfilUsuario = ctxSistema && ctxSistema.usuario ? ctxSistema.usuario.perfil : 'SISTEMA';
    const sessaoId = ctxSistema && ctxSistema.sessao ? ctxSistema.sessao.id : '';

    const reservas = lerRegistrosAba_(ss, 'RESERVAS', false);
    const pagamentos = lerRegistrosAba_(ss, 'PAGAMENTOS', false);
    const estornos = lerRegistrosAba_(ss, 'ESTORNOS_PAGAMENTOS', false);
    const rps = lerRegistrosAba_(ss, 'RESERVA_PASSAGEIROS', false);
    const parcelas = lerRegistrosAba_(ss, 'PARCELAS', false);

    // Pré-agregação O(N) para eliminar varreduras repetidas por reserva/pagamento
    const estornoPorPgCents = {};
    estornos.forEach(function (e) {
      if (e.status === 'CONFIRMADO') {
        estornoPorPgCents[e.id_pagamento] = (estornoPorPgCents[e.id_pagamento] || 0) + Math.round(Number(e.valor_estorno || 0) * 100);
      }
    });
    const pagoLiqPorReservaCents = {};
    pagamentos.forEach(function (pg) {
      if (pg.status === 'PENDENTE_CONFERENCIA' || pg.status === 'CANCELADO') return;
      const brutoCents = Math.round(Number(pg.valor_recebido_bruto || 0) * 100);
      const estCents = estornoPorPgCents[pg.id] || 0;
      const liqCents = Math.max(0, brutoCents - estCents);
      pagoLiqPorReservaCents[pg.id_reserva] = (pagoLiqPorReservaCents[pg.id_reserva] || 0) + liqCents;
    });

    const expiradas = [];
    const excursoesAfetadas = {};

    reservas.forEach(function (r) {
      if (r.status !== 'PRE_RESERVA' && r.status !== 'AGUARDANDO_SINAL') return;
      const prazo = parseDataSeguro_(r.prazo_validade_reserva);
      if (!prazo || prazo.getTime() >= agoraMs) return;

      const pagoLiqCents = pagoLiqPorReservaCents[r.id] || 0;
      const minimoSinalCents = Math.round(Number(r.valor_sinal_previsto || 0) * 100);
      const sinalAtingido = minimoSinalCents > 0 ? (pagoLiqCents >= minimoSinalCents) : (pagoLiqCents > 0);
      if (sinalAtingido) return;

      atualizarCamposLinhaAba_(ss, 'RESERVAS', r._linha, {
        status: 'EXPIRADA',
        regra_cancelamento_aplicada: 'NENHUMA',
        valor_multa_retida: 0,
        motivo_cancelamento: 'Expiração automática por decurso de prazo sem sinal pago.',
        data_cancelamento: agoraIso,
        atualizado_em: agoraIso,
        atualizado_por: usuarioId
      });

      rps.filter(function (rp) { return rp.id_reserva === r.id && rp.status !== 'CANCELADO'; })
        .forEach(function (rp) {
          atualizarCamposLinhaAba_(ss, 'RESERVA_PASSAGEIROS', rp._linha, {
            status: 'CANCELADO', atualizado_em: agoraIso, atualizado_por: usuarioId
          });
        });

      parcelas.filter(function (pc) { return pc.id_reserva === r.id && (pc.status === 'ABERTA' || pc.status === 'PARCIAL'); })
        .forEach(function (pc) {
          atualizarCamposLinhaAba_(ss, 'PARCELAS', pc._linha, {
            status: 'CANCELADA', atualizado_em: agoraIso, atualizado_por: usuarioId
          });
        });

      excursoesAfetadas[r.id_excursao] = true;

      registrarAuditoria_(ss, {
        id_usuario: usuarioId,
        perfil_usuario: perfilUsuario,
        aba_entidade: 'RESERVAS',
        id_registro: r.id,
        acao: 'EXPIRE',
        campos_alterados: ['status'],
        valor_anterior: { status: r.status },
        valor_novo: { status: 'EXPIRADA' },
        motivo_ou_contexto: 'Expiração automática de pré-reserva vencida.',
        origem_sessao_id: sessaoId
      });

      expiradas.push(r.id);
    });

    Object.keys(excursoesAfetadas).forEach(function (idExc) {
      sincronizarStatusLotacaoExcursao_(ss, idExc, usuarioId);
    });

    if (expiradas.length > 0) SpreadsheetApp.flush();
    return { total_expiradas: expiradas.length, ids_expiradas: expiradas };
  });
}

function listarListaEspera_(ss, ctx, idExcursao) {
  exigirPermissao_(ctx, 'reservas:ler');
  return lerRegistrosAba_(ss, 'LISTA_ESPERA', false)
    .filter(function (le) { return !idExcursao || le.id_excursao === idExcursao; })
    .map(function (le) { const c = Object.assign({}, le); delete c._linha; return c; })
    .sort(function (a, b) { return Number(a.ordem_fila) - Number(b.ordem_fila); });
}

function adicionarListaEspera_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'reservas:escrever');
  validarObrigatorio_(payload.id_excursao, 'id_excursao');
  validarObrigatorio_(payload.id_cliente, 'id_cliente');
  const qtdVagas = validarInteiroEstrito_(payload.qtd_vagas_desejadas !== undefined ? payload.qtd_vagas_desejadas : 1, 'qtd_vagas_desejadas', 1);

  return executarComLock_(function () {
    const exc = buscarPorIdAba_(ss, 'EXCURSOES', payload.id_excursao);
    if (!exc || ehExcluidoLogico_(exc.excluido_logico)) throw new Error('NAO_ENCONTRADO: Excursão inexistente.');
    const cli = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente);
    if (!cli || ehExcluidoLogico_(cli.excluido_logico)) throw new Error('NAO_ENCONTRADO: Cliente inexistente.');

    const filaAtual = lerRegistrosAba_(ss, 'LISTA_ESPERA', false).filter(function (le) {
      return le.id_excursao === payload.id_excursao;
    });
    const maxOrdem = filaAtual.reduce(function (m, x) { return Math.max(m, Number(x.ordem_fila || 0)); }, 0);
    const agora = agoraIso_();
    const id = novoUuid_();

    const item = {
      id: id,
      id_excursao: payload.id_excursao,
      id_cliente: payload.id_cliente,
      qtd_vagas_desejadas: qtdVagas,
      ordem_fila: maxOrdem + 1,
      data_entrada_fila: agora,
      data_notificacao_vaga: '',
      expira_oferta_em: '',
      id_reserva_convertida: '',
      observacoes: payload.observacoes || '',
      status: 'AGUARDANDO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'LISTA_ESPERA', item);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'LISTA_ESPERA',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['id_excursao', 'id_cliente', 'ordem_fila'],
      valor_anterior: {},
      valor_novo: item,
      motivo_ou_contexto: 'Inclusão na lista de espera.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return item;
  });
}

function atualizarListaEspera_(ss, ctx, idListaEspera, payload) {
  exigirPermissao_(ctx, 'reservas:escrever');
  validarObrigatorio_(idListaEspera, 'id_lista_espera');

  const transicoesLe = {
    AGUARDANDO: ['NOTIFICADO', 'CONVERTIDA', 'DESISTENCIA', 'EXPIRADA'],
    NOTIFICADO: ['CONVERTIDA', 'DESISTENCIA', 'EXPIRADA'],
    CONVERTIDA: [],
    DESISTENCIA: [],
    EXPIRADA: []
  };

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'LISTA_ESPERA', idListaEspera);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Item da lista de espera inexistente.');

    const novoStatus = payload.status || (payload.notificar ? 'NOTIFICADO' : atual.status);
    if (novoStatus !== atual.status) {
      const permitidos = transicoesLe[atual.status] || [];
      if (permitidos.indexOf(novoStatus) === -1) {
        throw new Error('TRANSICAO_INVALIDA: Lista de espera não pode mudar de ' + atual.status + ' para ' + novoStatus + '.');
      }
    }

    const idResConv = payload.id_reserva_convertida !== undefined ? payload.id_reserva_convertida : atual.id_reserva_convertida;
    if (novoStatus === 'CONVERTIDA') {
      validarObrigatorio_(idResConv, 'id_reserva_convertida');
      const resConv = buscarPorIdAba_(ss, 'RESERVAS', idResConv);
      if (!resConv || ehExcluidoLogico_(resConv.excluido_logico)) {
        throw new Error('NAO_ENCONTRADO: Reserva convertida inexistente.');
      }
      if (resConv.id_excursao !== atual.id_excursao || resConv.id_cliente !== atual.id_cliente) {
        throw new Error('REGRA_NEGOCIO: Reserva convertida deve pertencer à mesma excursão e ao mesmo cliente da fila.');
      }
      if (resConv.status === 'CANCELADA' || resConv.status === 'EXPIRADA') {
        throw new Error('REGRA_NEGOCIO: Não é possível converter fila para reserva ' + resConv.status + '.');
      }
    }

    const agora = agoraIso_();
    const campos = {
      status: novoStatus,
      data_notificacao_vaga: payload.notificar ? agora : (payload.data_notificacao_vaga !== undefined ? payload.data_notificacao_vaga : atual.data_notificacao_vaga),
      expira_oferta_em: payload.expira_oferta_em !== undefined ? payload.expira_oferta_em : atual.expira_oferta_em,
      id_reserva_convertida: idResConv,
      observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'LISTA_ESPERA', atual._linha, campos);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'LISTA_ESPERA',
      id_registro: idListaEspera,
      acao: 'UPDATE',
      campos_alterados: Object.keys(campos),
      valor_anterior: { status: atual.status, id_reserva_convertida: atual.id_reserva_convertida },
      valor_novo: { status: campos.status, id_reserva_convertida: campos.id_reserva_convertida },
      motivo_ou_contexto: 'Atualização de item da lista de espera.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    const out = buscarPorIdAba_(ss, 'LISTA_ESPERA', idListaEspera);
    delete out._linha;
    return out;
  });
}
