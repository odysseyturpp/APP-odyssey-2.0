/**
 * 11_Router.gs
 * Ponto de entrada HTTP (Web App Google Apps Script) para integração com React + TypeScript.
 * - doGet estritamente restrito à verificação de saúde (health), bloqueando tokens em URL e ações mutáveis
 * - doPost com validação exata em bytes UTF-8
 * - RBAC estrito (ações administrativas exigem perfil ADMINISTRADOR real)
 * - Logs internos com mascaramento de dados sensíveis
 */

const PREFIXOS_ERRO_PUBLICO_ = [
  'VALIDACAO:', 'ACESSO_NEGADO:', 'NAO_ENCONTRADO:', 'REGRA_NEGOCIO:',
  'TRANSICAO_INVALIDA:', 'DUPLICIDADE:', 'OVERPAYMENT:', 'ESTORNO_EXCEDENTE:',
  'REVERSAO_EXCEDENTE:', 'REVERSAO_DIVERGENTE:', 'SALDO_PAGAMENTO_INSUFICIENTE:',
  'EXCESSO_PARCELA:', 'PAGAMENTO_EXCEDENTE:', 'ASSENTO_OCUPADO:', 'ASSENTO_BLOQUEADO:',
  'ASSENTOS_INSUFICIENTES:', 'CAPACIDADE_LEGAL_EXCEDIDA:', 'CAPACIDADE_ESGOTADA:',
  'CONFLITO_VEICULO:', 'OPERACAO_INTERROMPIDA:', 'METODO_NAO_PERMITIDO:',
  'CAMPO_CALCULADO:', 'FK_INEXISTENTE:', 'RATE_LIMIT:', 'CONCORRENCIA_TIMEOUT:',
  'BOOTSTRAP_', 'HOMOLOGACAO_', 'SCHEMA_', 'SEGURANCA_', 'SEGURANCA:', 'AUTH_', 'JWT_',
  'SESSAO_', 'USUARIO_INATIVO:', 'ACAO_DESCONHECIDA:', 'JSON_INVALIDO:',
  'ERRO_INTEGRIDADE:'
];

function formatarErroPublicoApi_(err) {
  const msg = err && err.message ? String(err.message) : String(err || '');
  const ehPublico = PREFIXOS_ERRO_PUBLICO_.some(function (prefix) {
    return msg.indexOf(prefix) === 0;
  });
  if (ehPublico) {
    return msg;
  }
  let correlationId = '';
  try {
    correlationId = Utilities.getUuid().slice(0, 12);
  } catch (e) {
    correlationId = String(Date.now());
  }
  const msgLimpa = mascararTextoSensivelParaLog_(msg);
  const stackLimpa = err && err.stack ? mascararTextoSensivelParaLog_(err.stack) : '';
  Logger.log('[ERRO_INTERNO ref=' + correlationId + '] ' + msgLimpa + (stackLimpa ? '\n' + stackLimpa : ''));
  return 'ERRO_INTERNO: Falha interna ao processar solicitação [ref: ' + correlationId + '].';
}

function doGet(e) {
  const params = (e && e.parameter) || {};
  if (
    (params.session_token !== undefined && String(params.session_token).trim() !== '') ||
    (params.id_token !== undefined && String(params.id_token).trim() !== '')
  ) {
    return respostaJson_({
      ok: false,
      erro: 'SEGURANCA: Tokens de autenticação não são aceitos em URL/GET. Utilize HTTP POST.'
    });
  }
  if (!params.action || params.action === 'health') {
    return respostaJson_({
      ok: true,
      servico: 'Odyssey Tur Backend (Google Apps Script + Sheets)',
      versao: ODYSSEY_CONFIG.BACKEND_VERSION,
      auth_mode: 'FIREBASE_EMAIL_PASSWORD',
      schema_versao: ODYSSEY_CONFIG.SCHEMA_VERSION,
      timestamp: agoraIso_()
    });
  }

  return respostaJson_({
    ok: false,
    erro: 'METODO_NAO_PERMITIDO: Apenas health check é permitido via GET. Utilize HTTP POST.'
  });
}

function doPost(e) {
  try {
    const raw = e && e.postData && e.postData.contents ? String(e.postData.contents) : '{}';
    if (tamanhoBytesUtf8_(raw) > ODYSSEY_CONFIG.MAX_PAYLOAD_BYTES) {
      return respostaJson_({ ok: false, erro: 'VALIDACAO: Payload excede o limite permitido (' + ODYSSEY_CONFIG.MAX_PAYLOAD_BYTES + ' bytes UTF-8).' });
    }
    const body = JSON.parse(raw);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return respostaJson_({ ok: false, erro: 'JSON_INVALIDO: Corpo da requisição deve ser um objeto JSON.' });
    }
    return processarRequisicaoApi_(body);
  } catch (err) {
    return respostaJson_({
      ok: false,
      erro: 'JSON_INVALIDO: Corpo da requisição JSON malformado.'
    });
  }
}

function respostaJson_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function processarRequisicaoApi_(req) {
  try {
    const action = req.action;
    validarObrigatorio_(action, 'action');
    const payload = (req.payload && typeof req.payload === 'object') ? req.payload : {};
    const ss = obterSpreadsheetProducao_();

    // Rota pública de diagnóstico/status de autenticação
    if (action === 'auth.status') {
      return respostaJson_({ ok: true, data: obterEstadoInicialAuth_(ss) });
    }
    if (action === 'auth.challenge' || action === 'auth.login' || action === 'auth.configurarPrimeiroAdmin') {
      return respostaJson_({
        ok: false,
        erro: 'AUTH_METODO_DESCONTINUADO: A autenticação legada foi substituída pelo login por e-mail e senha via Firebase Authentication.'
      });
    }

    // Todas as demais rotas exigem Firebase ID Token válido (RS256) + usuário autorizado em USUARIOS
    const idToken = req.id_token || payload.id_token || req.session_token || payload.session_token;
    const ctx = resolverContextoSessao_(ss, idToken, {
      registrarLogin: action === 'auth.me' && Boolean(payload && payload.registrar_login),
      origemDispositivo: payload && payload.origem_dispositivo
    });
    const data = rotearAcaoAutenticada_(ss, ctx, action, payload);
    return respostaJson_({ ok: true, data: data });
  } catch (err) {
    return respostaJson_({
      ok: false,
      erro: formatarErroPublicoApi_(err)
    });
  }
}

function rotearAcaoAutenticada_(ss, ctx, action, payload) {
  switch (action) {
    // Autenticação e perfil atual
    case 'auth.me':
      return {
        usuario: sanitizarUsuarioParaSaida_(ctx.usuario, true),
        sessao: { expira_em: ctx.sessao.expira_em }
      };
    case 'auth.logout':
      return encerrarSessao_(ss, ctx, payload.motivo);

    // Administração de Usuários e Configurações
    case 'usuarios.listar':
      return listarUsuariosSistema_(ss, ctx);
    case 'usuarios.salvar':
      return salvarUsuarioSistema_(ss, ctx, payload);
    case 'usuarios.revogarSessoes':
      return revogarSessoesUsuarioSistema_(ss, ctx, payload);
    case 'configuracoes.listar':
      return listarConfiguracoesSistema_(ss, ctx);
    case 'configuracoes.atualizar':
      return atualizarConfiguracaoSistema_(ss, ctx, payload);

    // Cadastros operacionais
    case 'fornecedores.listar':
      return listarFornecedores_(ss, ctx);
    case 'fornecedores.salvar':
      return salvarFornecedor_(ss, ctx, payload);
    case 'veiculos.listar':
      return listarVeiculos_(ss, ctx);
    case 'veiculos.salvar':
      return salvarVeiculo_(ss, ctx, payload);
    case 'pontosEmbarque.listar':
      return listarPontosEmbarque_(ss, ctx);
    case 'pontosEmbarque.salvar':
      return salvarPontoEmbarque_(ss, ctx, payload);

    // Excursões, Roteiro, Serviços, Assentos, Custos e Simulações
    case 'excursoes.listar':
      return listarExcursoes_(ss, ctx, payload);
    case 'excursoes.detalhar':
      return detalharExcursao_(ss, ctx, payload.id_excursao);
    case 'excursoes.criar':
      return criarExcursao_(ss, ctx, payload);
    case 'excursoes.atualizar':
      return atualizarExcursao_(ss, ctx, payload.id_excursao, payload);
    case 'excursoes.atualizarStatus':
      return atualizarStatusExcursao_(ss, ctx, payload.id_excursao, payload.novo_status, payload.motivo);
    case 'excursoes.cancelar':
      return cancelarExcursao_(ss, ctx, payload.id_excursao, payload);
    case 'excursoes.salvarRoteiro':
      return salvarRoteiroExcursao_(ss, ctx, payload.id_excursao, payload.itens);
    case 'excursoes.salvarServicos':
      return salvarServicosExcursao_(ss, ctx, payload.id_excursao, payload.itens);
    case 'excursoes.salvarEmbarques':
      return salvarEmbarquesExcursao_(ss, ctx, payload.id_excursao, payload.itens);
    case 'excursoes.bloquearAssento':
      return bloquearOuLiberarAssento_(ss, ctx, payload);
    case 'excursoes.salvarCusto':
      return salvarCustoExcursao_(ss, ctx, payload);
    case 'excursoes.criarSimulacao':
      return criarSimulacaoOcupacao_(ss, ctx, payload);

    // Clientes e Passageiros
    case 'clientes.listar':
      return listarClientes_(ss, ctx);
    case 'clientes.salvar':
      return salvarCliente_(ss, ctx, payload);
    case 'clientes.excluir':
      return excluirCliente_(ss, ctx, payload);
    case 'passageiros.listar':
      return listarPassageiros_(ss, ctx, payload);
    case 'passageiros.salvar':
      return salvarPassageiro_(ss, ctx, payload);

    // Reservas, Check-in, Manifesto e Lista de Espera
    case 'reservas.listar':
      return listarReservas_(ss, ctx, payload);
    case 'reservas.detalhar':
      return detalharReserva_(ss, ctx, payload.id_reserva);
    case 'reservas.criarPreReserva':
      return criarPreReserva_(ss, ctx, payload);
    case 'reservas.trocarAssento':
      return trocarAssentoPassageiro_(ss, ctx, payload.id_reserva_passageiro, payload.id_novo_assento, payload.motivo);
    case 'reservas.checkin':
      return realizarCheckinPassageiro_(ss, ctx, payload.id_reserva_passageiro, payload.realizado);
    case 'reservas.manifestoAntt':
      return gerarManifestoAntt_(ss, ctx, payload.id_excursao);
    case 'reservas.cancelar':
      return cancelarReserva_(ss, ctx, payload.id_reserva, payload);
    case 'reservas.marcarNoShow':
      return marcarNoShowReserva_(ss, ctx, payload.id_reserva, payload);
    case 'reservas.expirarVencidas':
      exigirPermissao_(ctx, 'reservas:escrever');
      return expirarPreReservasVencidas_(ss, ctx);
    case 'listaEspera.listar':
      return listarListaEspera_(ss, ctx, payload.id_excursao);
    case 'listaEspera.adicionar':
      return adicionarListaEspera_(ss, ctx, payload);
    case 'listaEspera.atualizar':
      return atualizarListaEspera_(ss, ctx, payload.id_lista_espera, payload);

    // Financeiro
    case 'financeiro.gerarParcelas':
      return gerarParcelasReserva_(ss, ctx, payload.id_reserva, payload.parcelas, payload.renegociar_abertas);
    case 'financeiro.registrarPagamento':
      return registrarPagamento_(ss, ctx, payload);
    case 'financeiro.confirmarPagamento':
      return confirmarPagamentoPendente_(ss, ctx, payload.id_pagamento, payload);
    case 'financeiro.cancelarPagamento':
      return cancelarPagamento_(ss, ctx, payload.id_pagamento, payload.motivo);
    case 'financeiro.liquidarOperadora':
      return liquidarPagamentoOperadora_(ss, ctx, payload.id_pagamento, payload.data_liquidacao_efetiva);
    case 'financeiro.alocarPagamento':
      return alocarPagamentoEmParcelas_(ss, ctx, payload.id_pagamento, payload.alocacoes);
    case 'financeiro.estornarPagamento':
      return estornarPagamento_(ss, ctx, payload);
    case 'financeiro.salvarDespesa':
      return salvarDespesa_(ss, ctx, payload);
    case 'financeiro.pagarDespesa':
      return registrarPagamentoDespesa_(ss, ctx, payload);
    case 'financeiro.painelExcursao':
      exigirPermissao_(ctx, 'financeiro:ler');
      return calcularPainelFinanceiroExcursaoLive_(ss, payload.id_excursao);
    case 'financeiro.visaoGeral':
      return obterVisaoGeralFinanceiro_(ss, ctx);
    case 'financeiro.listarLancamentos':
      return listarLancamentosFinanceiros_(ss, ctx, payload);
    case 'financeiro.salvarLancamento':
      return salvarLancamentoFinanceiro_(ss, ctx, payload);
    case 'financeiro.liquidarLancamento':
      return liquidarLancamentoFinanceiro_(ss, ctx, payload);

    // Visão Geral, Pessoa 360, Produtos, CRM, Cotações, Vendas Intermediadas e Relatórios
    case 'dashboard.resumo':
      return obterResumoDashboard_(ss, ctx);
    case 'pessoas.detalhar':
      return detalharPessoaCentral_(ss, ctx, payload.id_cliente);
    case 'pessoas.vincularPassageiro':
      return vincularOuCriarPassageiroDePessoa_(ss, ctx, payload);
    case 'produtos.listar':
      return listarProdutos_(ss, ctx);
    case 'produtos.detalhar':
      return detalharProduto_(ss, ctx, payload.id_produto);
    case 'produtos.salvar':
      return salvarProduto_(ss, ctx, payload);
    case 'produtos.salvarFornecedorTarifa':
      return salvarFornecedorTarifaProduto_(ss, ctx, payload);
    case 'crm.listarLeads':
      return listarLeadsCrm_(ss, ctx);
    case 'crm.detalharLead':
      return detalharLeadCrm_(ss, ctx, payload.id_lead);
    case 'crm.salvarLead':
      return salvarLeadCrm_(ss, ctx, payload);
    case 'crm.moverEtapa':
      return moverEtapaLeadCrm_(ss, ctx, payload);
    case 'crm.registrarInteracao':
      return registrarInteracaoCrm_(ss, ctx, payload);
    case 'crm.listarTarefas':
      return listarTarefasCrm_(ss, ctx, payload);
    case 'crm.salvarTarefa':
      return salvarTarefaCrm_(ss, ctx, payload);
    case 'cotacoes.listar':
      return listarCotacoes_(ss, ctx);
    case 'cotacoes.detalhar':
      return detalharCotacao_(ss, ctx, payload.id_cotacao);
    case 'cotacoes.salvar':
      return salvarCotacao_(ss, ctx, payload);
    case 'cotacoes.converterEmVenda':
      return converterCotacaoEmVenda_(ss, ctx, payload);
    case 'vendas.listar':
      return listarVendasIntermediadas_(ss, ctx);
    case 'vendas.detalhar':
      return detalharVendaIntermediada_(ss, ctx, payload.id_venda);
    case 'vendas.criar':
      return criarVendaIntermediada_(ss, ctx, payload);
    case 'vendas.atualizarStatus':
      return atualizarStatusVendaIntermediada_(ss, ctx, payload);
    case 'relatorios.consolidado':
      return gerarRelatorioConsolidado_(ss, ctx, payload);

    // Auditoria, Integridade, Backup/Restore e LGPD
    case 'auditoria.verificarIntegridade':
      exigirPermissao_(ctx, 'auditoria:ler');
      return verificarIntegridadeAuditoria_(ss);
    case 'sistema.reconciliar':
      exigirPermissao_(ctx, 'auditoria:ler');
      return executarReconciliacaoIntegridade_(ss);
    case 'sistema.executarBackup':
      exigirAdministrador_(ctx);
      return executarBackupDiarioDrive_(ss, ctx);
    case 'sistema.validarBackup':
      exigirAdministrador_(ctx);
      return validarBackupDrivePorId_(ss, payload.backup_file_id);
    case 'sistema.restaurarBackup':
      return restaurarBackupSeguro_(ss, ctx, payload);
    case 'sistema.recuperarOperacoesPendentes':
      exigirAdministrador_(ctx);
      return recuperarOperacoesInterrompidas_(ss, ctx);
    case 'lgpd.anonimizarTitular':
      return anonimizarTitularManual_(ss, ctx, payload.tipo_entidade, payload.id_registro, payload.motivo);
    case 'lgpd.executarManutencao':
      exigirAdministrador_(ctx);
      return {
        expurgo_obs: expurgarObservacoesSensiveisPosViagem_(ss, ctx),
        anonimizacao: anonimizarRegistrosVencidosLgpd_(ss, ctx)
      };

    default:
      throw new Error('ACAO_DESCONHECIDA: Rota inválida -> ' + action);
  }
}

/**
 * Administração de USUARIOS e CONFIGURACOES
 */
function listarUsuariosSistema_(ss, ctx) {
  exigirAdministrador_(ctx);
  return lerRegistrosAba_(ss, 'USUARIOS', false).map(function (u) {
    return sanitizarUsuarioParaSaida_(u, false);
  });
}

function salvarUsuarioSistema_(ss, ctx, payload) {
  exigirAdministrador_(ctx);
  validarObrigatorio_(payload.nome_completo, 'nome_completo');
  validarObrigatorio_(payload.email, 'email');
  validarObrigatorio_(payload.perfil, 'perfil');

  const perfisValidos = ['PROPRIETARIO_MASTER', 'ADMINISTRADOR', 'SOCIO', 'FINANCEIRO', 'OPERACIONAL', 'CONSULTA'];
  if (perfisValidos.indexOf(payload.perfil) === -1) {
    throw new Error('VALIDACAO: Perfil inválido.');
  }
  if (payload.perfil === 'PROPRIETARIO_MASTER' && (!payload.id || ctx.usuario.perfil !== 'PROPRIETARIO_MASTER' || ctx.usuario.id !== payload.id)) {
    throw new Error('SEGURANCA: O Proprietário Master não pode ser atribuído pelo cadastro comum de usuários.');
  }
  if (payload.perfil === 'ADMINISTRADOR' && !payload.id && ctx.usuario.perfil !== 'PROPRIETARIO_MASTER') {
    throw new Error('SEGURANCA: Somente o Proprietário Master pode criar Administradores.');
  }
  const statusSolicitado = payload.status || 'ATIVO';
  if (statusSolicitado !== 'ATIVO' && statusSolicitado !== 'INATIVO') {
    throw new Error('VALIDACAO: Status de usuário permitido é ATIVO ou INATIVO.');
  }

  const emailNorm = normalizarEmailUsuario_(payload.email);
  const usernameNorm = payload.username && String(payload.username).trim()
    ? normalizarUsername_(payload.username)
    : normalizarUsername_(emailNorm);

  const permissoesCustomValidadas = payload.permissoes_customizadas_json !== undefined
    ? validarPermissoesCustomizadasJson_(payload.permissoes_customizadas_json, payload.perfil)
    : undefined;

  return executarComLock_(function () {
    const usuarios = lerRegistrosAba_(ss, 'USUARIOS', false);
    const agora = agoraIso_();

    const dupEmail = usuarios.find(function (u) {
      return String(u.email || '').trim().toLowerCase() === emailNorm && u.id !== payload.id;
    });
    if (dupEmail) throw new Error('DUPLICIDADE: Já existe usuário autorizado com este e-mail.');

    const dupUsername = usuarios.find(function (u) {
      return String(u.username || '').trim().toLowerCase() === usernameNorm && u.id !== payload.id;
    });
    if (dupUsername) throw new Error('DUPLICIDADE: Já existe usuário ativo/cadastrado com este identificador.');

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'USUARIOS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Usuário inexistente.');
      if (payload.perfil === 'ADMINISTRADOR' && atual.perfil !== 'ADMINISTRADOR' && ctx.usuario.perfil !== 'PROPRIETARIO_MASTER') {
        throw new Error('SEGURANCA: Somente o Proprietário Master pode promover usuários a Administrador.');
      }

      const novoStatus = payload.status || atual.status;
      if (atual.perfil === 'PROPRIETARIO_MASTER') {
        if (ctx.usuario.perfil !== 'PROPRIETARIO_MASTER' || ctx.usuario.id !== atual.id) {
          throw new Error('SEGURANCA: Somente o próprio Proprietário Master pode alterar seus dados.');
        }
        if (payload.perfil !== 'PROPRIETARIO_MASTER' || novoStatus !== 'ATIVO') {
          throw new Error('SEGURANCA: O perfil e o status do Proprietário Master são permanentes e não podem ser alterados.');
        }
      }
      if (payload.perfil === 'PROPRIETARIO_MASTER' && (ctx.usuario.perfil !== 'PROPRIETARIO_MASTER' || ctx.usuario.id !== atual.id)) {
        throw new Error('SEGURANCA: Não é permitido promover outro usuário a Proprietário Master.');
      }
      if (atual.perfil === 'ADMINISTRADOR' && (payload.perfil !== 'ADMINISTRADOR' || novoStatus !== 'ATIVO')) {
        const outrosAdmins = usuarios.filter(function (u) {
          return u.id !== atual.id && u.perfil === 'ADMINISTRADOR' && u.status === 'ATIVO';
        });
        if (outrosAdmins.length === 0) {
          throw new Error('SEGURANCA: Não é permitido remover ou desativar o último Administrador ativo.');
        }
      }

      const emailAlterado = String(atual.email || '').trim().toLowerCase() !== emailNorm;
      const campos = {
        nome_completo: String(payload.nome_completo).trim(),
        username: usernameNorm,
        email: emailNorm,
        perfil: payload.perfil,
        permissoes_customizadas_json: permissoesCustomValidadas !== undefined
          ? permissoesCustomValidadas
          : validarPermissoesCustomizadasJson_(atual.permissoes_customizadas_json, payload.perfil),
        status: novoStatus,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      if (emailAlterado) {
        campos.firebase_uid = '';
      }

      atualizarCamposLinhaAba_(ss, 'USUARIOS', atual._linha, campos);

      if (novoStatus !== 'ATIVO' || payload.perfil !== atual.perfil || permissoesCustomValidadas !== undefined || emailAlterado) {
        revogarSessoesUsuario_(ss, atual.id, 'Alteração administrativa de e-mail, perfil, permissões ou status.');
      }

      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'USUARIOS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: { username: atual.username, email: atual.email || '', perfil: atual.perfil, status: atual.status },
        valor_novo: { username: campos.username, email: campos.email, perfil: campos.perfil, status: campos.status, email_alterado: emailAlterado },
        motivo_ou_contexto: 'Atualização administrativa de usuário autorizado.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      const out = buscarPorIdAba_(ss, 'USUARIOS', atual.id);
      return sanitizarUsuarioParaSaida_(out, false);
    }

    if (payload.perfil === 'PROPRIETARIO_MASTER') {
      throw new Error('SEGURANCA: O Proprietário Master é único e só pode ser configurado pela propriedade inicial.');
    }
    const id = novoUuid_();
    const novo = {
      id: id,
      nome_completo: String(payload.nome_completo).trim(),
      username: usernameNorm,
      email: emailNorm,
      senha_hash: '',
      senha_salt: '',
      perfil: payload.perfil,
      permissoes_customizadas_json: permissoesCustomValidadas !== undefined ? permissoesCustomValidadas : '{}',
      ultimo_login_em: '',
      status: statusSolicitado,
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: '',
      firebase_uid: '',
      sessoes_invalidas_antes_em: ''
    };
    inserirRegistroAba_(ss, 'USUARIOS', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'USUARIOS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['username', 'email', 'perfil', 'status'],
      valor_anterior: {},
      valor_novo: { username: usernameNorm, email: emailNorm, perfil: novo.perfil, status: novo.status },
      motivo_ou_contexto: 'Inclusão de e-mail autorizado na lista de acesso Firebase.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return sanitizarUsuarioParaSaida_(novo, false);
  });
}

function revogarSessoesUsuarioSistema_(ss, ctx, payload) {
  exigirAdministrador_(ctx);
  validarObrigatorio_(payload.id_usuario, 'id_usuario');

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'USUARIOS', payload.id_usuario);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) {
      throw new Error('NAO_ENCONTRADO: Usuário inexistente.');
    }
    if (atual.perfil === 'PROPRIETARIO_MASTER' && (ctx.usuario.perfil !== 'PROPRIETARIO_MASTER' || ctx.usuario.id !== atual.id)) {
      throw new Error('SEGURANCA: Administradores não podem revogar as sessões do Proprietário Master.');
    }

    const revogadas = revogarSessoesUsuario_(ss, atual.id, payload.motivo || 'Revogação administrativa de tokens Firebase.');
    const out = buscarPorIdAba_(ss, 'USUARIOS', atual.id);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'USUARIOS',
      id_registro: atual.id,
      acao: 'UPDATE',
      campos_alterados: ['sessoes_invalidas_antes_em'],
      valor_anterior: { email: atual.email || '', status: atual.status },
      valor_novo: { email: atual.email || '', sessoes_invalidas_antes_em: out.sessoes_invalidas_antes_em, sessoes_revogadas: revogadas },
      motivo_ou_contexto: payload.motivo || 'Revogação administrativa de acessos.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return {
      usuario: sanitizarUsuarioParaSaida_(out, false),
      sessoes_revogadas: revogadas
    };
  });
}

function listarConfiguracoesSistema_(ss, ctx) {
  exigirAdministrador_(ctx);
  if (typeof garantirConfiguracoesIniciais_ === 'function') {
    garantirConfiguracoesIniciais_(ss, ctx.usuario.id);
  }
  return lerRegistrosAba_(ss, 'CONFIGURACOES', true).map(function (c) {
    const x = Object.assign({}, c);
    delete x._linha;
    return x;
  });
}

function validarValorConfiguracaoSistema_(chave, valor, tipoValor) {
  const limitesNumericos = {
    sessao_duracao_horas: { min: ODYSSEY_CONFIG.SESSAO_MIN_HORAS, max: ODYSSEY_CONFIG.SESSAO_MAX_HORAS, inteiro: true },
    prazo_validade_pre_reserva_horas: { min: 1, max: 720, inteiro: true },
    percentual_sinal_padrao: { min: 0, max: 100, inteiro: true },
    retencao_dados_pessoais_dias: { min: 30, max: 36500, inteiro: true },
    expurgo_observacao_sensivel_apos_dias: { min: 1, max: 365, inteiro: true },
    janela_acesso_sensivel_antes_dias: { min: 0, max: 90, inteiro: true }
  };
  const regra = limitesNumericos[chave];
  if (regra) {
    const n = validarInteiroEstrito_(valor, 'valor(' + chave + ')', regra.min);
    if (n > regra.max) {
      throw new Error('VALIDACAO: ' + chave + ' deve estar entre ' + regra.min + ' e ' + regra.max + '.');
    }
    return String(n);
  }
  if (tipoValor === 'JSON') {
    const s = String(valor === undefined || valor === null ? '[]' : valor);
    JSON.parse(s);
    return s;
  }
  return String(valor === undefined || valor === null ? '' : valor);
}

function atualizarConfiguracaoSistema_(ss, ctx, payload) {
  exigirAdministrador_(ctx);
  validarObrigatorio_(payload.chave, 'chave');
  if (payload.valor === undefined || payload.valor === null) {
    throw new Error('VALIDACAO: Campo obrigatório ausente -> valor');
  }

  return executarComLock_(function () {
    const cfgs = lerRegistrosAba_(ss, 'CONFIGURACOES', true);
    const atual = cfgs.find(function (c) { return c.chave === payload.chave; });
    if (!atual) throw new Error('NAO_ENCONTRADO: Configuração inexistente: ' + payload.chave);

    const valorValidado = validarValorConfiguracaoSistema_(String(payload.chave), payload.valor, atual.tipo_valor);
    if (atual.tipo_valor !== 'TEXTO' && String(valorValidado).trim() === '') {
      throw new Error('VALIDACAO: Campo obrigatório ausente -> valor');
    }

    const agora = agoraIso_();
    atualizarCamposLinhaAba_(ss, 'CONFIGURACOES', atual._linha, {
      valor: valorValidado,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CONFIGURACOES',
      id_registro: atual.id,
      acao: 'UPDATE',
      campos_alterados: ['valor'],
      valor_anterior: { chave: atual.chave, valor: atual.valor },
      valor_novo: { chave: atual.chave, valor: valorValidado },
      motivo_ou_contexto: payload.motivo || 'Alteração de parâmetro do sistema.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    const out = buscarPorIdAba_(ss, 'CONFIGURACOES', atual.id);
    delete out._linha;
    return out;
  });
}
