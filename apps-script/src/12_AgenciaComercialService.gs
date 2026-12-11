/**
 * 12_AgenciaComercialService.gs
 * Serviços integrados da agência Odyssey Tur:
 * - Pessoa Central 360 (reutilização única de CLIENTES como cliente, passageiro, lead e comprador)
 * - Produtos e Pacotes Turísticos + múltiplos fornecedores/tarifas
 * - CRM (Leads, Funil, Interações e Tarefas)
 * - Cotações com múltiplas opções e conversão atômica em Venda Intermediada
 * - Vendas Intermediadas (receita bruta, custo fornecedor, comissão/margem, passageiros vinculados)
 * - Financeiro Consolidado (Excursões Próprias vs Vendas Intermediadas + Contas Gerais/Caixa)
 * - Painel Executivo (Visão Geral) e Relatórios Gerenciais
 */

function lerRegistrosAbaSeguro_(ss, nomeAba) {
  if (!ss.getSheetByName(nomeAba)) return [];
  return lerRegistrosAba_(ss, nomeAba, false);
}

function limparCamposLinha_(obj) {
  if (!obj) return null;
  const copy = Object.assign({}, obj);
  delete copy._linha;
  return copy;
}

function normalizarDataIsoCurtaLocal_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]') {
    return isNaN(val.getTime()) ? '' : Utilities.formatDate(val, ODYSSEY_CONFIG.TIMEZONE, 'yyyy-MM-dd');
  }
  const s = String(val).trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : s;
}

function gerarCodigoSequencialPrefixo_(lista, campo, prefixo) {
  let maxSeq = 0;
  (lista || []).forEach(function (item) {
    const val = String(item[campo] || '');
    const m = val.match(new RegExp('^' + prefixo + '-(\\d+)$'));
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxSeq) maxSeq = n;
    }
  });
  return prefixo + '-' + String(maxSeq + 1).padStart(4, '0');
}

/**
 * ============================================================================
 * 1. PESSOA CENTRAL 360 & VÍNCULO ÚNICO COM PASSAGEIROS
 * ============================================================================
 */
function detalharPessoaCentral_(ss, ctx, idCliente) {
  exigirPermissao_(ctx, 'clientes:ler');
  validarObrigatorio_(idCliente, 'id_cliente');
  const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);

  const cli = buscarPorIdAba_(ss, 'CLIENTES', idCliente);
  if (!cli || ehExcluidoLogico_(cli.excluido_logico)) {
    throw new Error('NAO_ENCONTRADO: Pessoa não encontrada no cadastro central.');
  }
  const pessoa = filtrarClientePorPerfil_(cli, ctx);

  const passageirosAtivos = lerRegistrosAbaSeguro_(ss, 'PASSAGEIROS');
  const proprioRaw = passageirosAtivos.find(function (p) {
    return p.id_cliente_pessoa === idCliente || (!p.id_cliente_pessoa && cli.cpf_hash && p.documento_hash === cli.cpf_hash);
  }) || null;

  const dependentesRaw = passageirosAtivos.filter(function (p) {
    return p.id_cliente_responsavel_padrao === idCliente &&
      (!proprioRaw || p.id !== proprioRaw.id) &&
      p.id_cliente_pessoa !== idCliente;
  });

  const passageiroProprio = proprioRaw
    ? Object.assign(filtrarPassageiroPorPerfil_(proprioRaw, ctx, false), { papel_vinculo: 'PROPRIO' })
    : null;

  const dependentesVinculados = dependentesRaw.map(function (p) {
    return Object.assign(filtrarPassageiroPorPerfil_(p, ctx, false), { papel_vinculo: 'DEPENDENTE' });
  });

  const passageiros = (passageiroProprio ? [passageiroProprio] : []).concat(dependentesVinculados);

  const reservasTodas = lerRegistrosAbaSeguro_(ss, 'RESERVAS');
  const resPaxTodos = lerRegistrosAbaSeguro_(ss, 'RESERVA_PASSAGEIROS');
  const excursoesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'EXCURSOES'));
  const pagoLiqPorResCents = (podeFinanceiro && typeof calcularMapaPagoLiquidoPorReserva_ === 'function')
    ? calcularMapaPagoLiquidoPorReserva_(ss)
    : {};

  const reservasComoProprioMap = {};
  const reservasComDependentesMap = {};
  const depIdsSet = {};
  dependentesVinculados.forEach(function (d) { depIdsSet[d.id] = true; });

  resPaxTodos.forEach(function (rp) {
    if (rp.status === 'CANCELADO') return;
    if (passageiroProprio && rp.id_passageiro === passageiroProprio.id) {
      reservasComoProprioMap[rp.id_reserva] = true;
    } else if (depIdsSet[rp.id_passageiro]) {
      reservasComDependentesMap[rp.id_reserva] = true;
    }
  });

  const reservas = reservasTodas.filter(function (r) {
    return r.id_cliente === idCliente || Boolean(reservasComoProprioMap[r.id]);
  }).map(function (r) {
    const exc = excursoesMap[r.id_excursao] || {};
    const vals = (typeof enriquecerValoresReservaLive_ === 'function')
      ? enriquecerValoresReservaLive_(r, resPaxTodos, pagoLiqPorResCents)
      : {
          valor_total_liquido: Number(r.valor_total_liquido || 0),
          valor_liquido_recebido: Number(r.valor_liquido_recebido || 0),
          saldo_devedor: Number(r.saldo_devedor || 0)
        };
    const papel = r.id_cliente === idCliente && reservasComoProprioMap[r.id]
      ? 'COMPRADOR_E_PASSAGEIRO'
      : (r.id_cliente === idCliente ? 'COMPRADOR' : 'PASSAGEIRO');

    const itemRes = {
      id: r.id,
      codigo_reserva: r.codigo_reserva,
      id_excursao: r.id_excursao,
      excursao_titulo: exc.titulo || '',
      destino: exc.destino || '',
      data_saida: normalizarDataIsoCurtaLocal_(exc.data_saida),
      papel: papel,
      responsavel_financeiro: r.id_cliente === idCliente,
      inclui_dependentes: Boolean(reservasComDependentesMap[r.id]),
      valor_total_liquido: vals.valor_total_liquido,
      status: r.status,
      data_reserva: r.data_reserva || r.criado_em
    };
    if (podeFinanceiro) {
      itemRes.valor_liquido_recebido = vals.valor_liquido_recebido;
      itemRes.saldo_devedor = vals.saldo_devedor;
    }
    return itemRes;
  });

  const vendasTodas = lerRegistrosAbaSeguro_(ss, 'VENDAS_INTERMEDIADAS');
  const vendaPax = lerRegistrosAbaSeguro_(ss, 'VENDA_PASSAGEIROS');
  const vendasComoPaxMap = {};
  vendaPax.forEach(function (vp) {
    if (vp.id_cliente_pessoa === idCliente) vendasComoPaxMap[vp.id_venda] = vp.papel || 'PASSAGEIRO';
  });

  const vendas = vendasTodas.filter(function (v) {
    return v.id_cliente_comprador === idCliente || Boolean(vendasComoPaxMap[v.id]);
  }).map(function (v) {
    const itemVenda = {
      id: v.id,
      codigo_venda: v.codigo_venda,
      titulo_pacote: v.titulo_pacote,
      destino: v.destino,
      data_ida: normalizarDataIsoCurtaLocal_(v.data_ida),
      papel: v.id_cliente_comprador === idCliente ? (vendasComoPaxMap[v.id] || 'COMPRADOR') : (vendasComoPaxMap[v.id] || 'PASSAGEIRO'),
      valor_venda_liquido: Number(v.valor_venda_liquido || 0),
      status: v.status
    };
    if (podeFinanceiro) {
      itemVenda.valor_recebido = Number(v.valor_recebido || 0);
      itemVenda.saldo_receber_cliente = Number(v.saldo_receber_cliente || 0);
    }
    return itemVenda;
  });

  const leads = lerRegistrosAbaSeguro_(ss, 'CRM_LEADS').filter(function (l) {
    return l.id_cliente === idCliente;
  }).map(limparCamposLinha_);

  const cotacoes = lerRegistrosAbaSeguro_(ss, 'COTACOES').filter(function (c) {
    return c.id_cliente === idCliente;
  }).map(limparCamposLinha_);

  let totalGastoCents = 0;
  let saldoPendenteCents = 0;
  if (podeFinanceiro) {
    reservas.forEach(function (r) {
      if (r.responsavel_financeiro) {
        if (r.status !== 'CANCELADA' && r.status !== 'EXPIRADA') {
          totalGastoCents += Math.round(Number(r.valor_total_liquido || 0) * 100);
          saldoPendenteCents += Math.round(Number(r.saldo_devedor || 0) * 100);
        }
      }
    });
    vendas.forEach(function (v) {
      if ((v.papel === 'COMPRADOR' || v.papel === 'COMPRADOR_E_PASSAGEIRO') && v.status !== 'CANCELADA') {
        totalGastoCents += Math.round(Number(v.valor_venda_liquido || 0) * 100);
        saldoPendenteCents += Math.round(Number(v.saldo_receber_cliente || 0) * 100);
      }
    });
  }

  return {
    pessoa: pessoa,
    passageiro_proprio: passageiroProprio,
    dependentes_vinculados: dependentesVinculados,
    passageiros_vinculados: passageiros,
    reservas: reservas,
    vendas_intermediadas: vendas,
    leads: leads,
    cotacoes: cotacoes,
    resumo: {
      pode_ver_financeiro: podeFinanceiro,
      total_compras: reservas.length + vendas.length,
      total_gasto: podeFinanceiro ? deCentavos_(totalGastoCents) : null,
      saldo_pendente: podeFinanceiro ? deCentavos_(saldoPendenteCents) : null,
      total_leads: leads.length,
      total_cotacoes: cotacoes.length
    }
  };
}

function vincularOuCriarPassageiroDePessoa_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'passageiros:escrever');
  validarObrigatorio_(payload.id_cliente, 'id_cliente');

  const cli = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente);
  if (!cli || ehExcluidoLogico_(cli.excluido_logico)) {
    throw new Error('NAO_ENCONTRADO: Pessoa não encontrada no cadastro central.');
  }

  return executarComLock_(function () {
    const passageiros = lerRegistrosAba_(ss, 'PASSAGEIROS', false);
    const existente = passageiros.find(function (p) {
      return p.id_cliente_pessoa === cli.id ||
        (!p.id_cliente_pessoa && cli.cpf_hash && p.documento_hash === cli.cpf_hash);
    });
    if (existente) {
      if (!existente.id_cliente_pessoa) {
        atualizarCamposLinhaAba_(ss, 'PASSAGEIROS', existente._linha, {
          id_cliente_pessoa: cli.id,
          atualizado_em: agoraIso_(),
          atualizado_por: ctx.usuario.id
        });
        const atualizado = buscarPorIdAba_(ss, 'PASSAGEIROS', existente.id);
        return filtrarPassageiroPorPerfil_(atualizado, ctx, false);
      }
      return filtrarPassageiroPorPerfil_(existente, ctx, false);
    }

    const docTipo = String(payload.documento_tipo || (cli.cpf_numero ? 'CPF' : 'RG')).trim().toUpperCase();
    const docNumero = payload.documento_numero !== undefined
      ? String(payload.documento_numero || '').trim()
      : String(cli.cpf_numero || '').trim();

    if (!docNumero && docTipo !== 'SEM_DOCUMENTO' && docTipo !== 'CERTIDAO_NASCIMENTO') {
      throw new Error('VALIDACAO: Informe o documento (CPF, RG ou Passaporte) da pessoa ou utilize SEM_DOCUMENTO quando aplicável.');
    }

    return salvarPassageiro_(ss, ctx, {
      id_cliente_pessoa: cli.id,
      id_cliente_responsavel_padrao: payload.id_cliente_responsavel_padrao || cli.id,
      nome_completo: cli.nome_completo,
      documento_tipo: docTipo,
      documento_numero: docNumero,
      orgao_emissor: payload.orgao_emissor || '',
      data_nascimento: normalizarDataIsoCurtaLocal_(cli.data_nascimento),
      telefone_contato: cli.telefone_whatsapp || '',
      contato_emergencia_nome: payload.contato_emergencia_nome || '',
      contato_emergencia_telefone: payload.contato_emergencia_telefone || '',
      observacao_sensivel_restrita: payload.observacao_sensivel_restrita || '',
      base_legal_tratamento: cli.base_legal_tratamento || 'EXECUCAO_CONTRATO',
      finalidade_tratamento: 'Uso único do cadastro central para embarque e manifesto ANTT.',
      consentimento_marketing: Boolean(cli.consentimento_marketing)
    });
  });
}

/**
 * ============================================================================
 * 2. PRODUTOS E PACOTES TURÍSTICOS
 * ============================================================================
 */
function usuarioPodeVerFinanceiro_(ctx) {
  return Boolean(
    ctx &&
    Array.isArray(ctx.permissoes) &&
    (ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1)
  );
}

function listarProdutos_(ss, ctx) {
  exigirPermissao_(ctx, 'produtos:ler');
  const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
  const produtos = lerRegistrosAbaSeguro_(ss, 'PRODUTOS_PACOTES');
  const tarifas = lerRegistrosAbaSeguro_(ss, 'PRODUTO_FORNECEDORES');
  const fornecedoresMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));

  return produtos.map(function (p) {
    const item = limparCamposLinha_(p);
    if (!podeFinanceiro) {
      delete item.custo_referencia_fornecedor;
      delete item.margem_referencia_percentual;
    }
    const minhasTarifas = tarifas.filter(function (t) { return t.id_produto === p.id; }).map(function (t) {
      const ft = limparCamposLinha_(t);
      const forn = fornecedoresMap[t.id_fornecedor];
      ft.fornecedor_nome = forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '';
      if (!podeFinanceiro) {
        delete ft.custo_neto;
        delete ft.comissao_percentual;
      }
      return ft;
    });
    const fornPrinc = fornecedoresMap[p.id_fornecedor_principal];
    item.fornecedor_principal_nome = fornPrinc ? (fornPrinc.nome_fantasia || fornPrinc.razao_social_ou_nome) : '';
    item.tarifas_fornecedores = minhasTarifas;
    return item;
  });
}

function detalharProduto_(ss, ctx, idProduto) {
  exigirPermissao_(ctx, 'produtos:ler');
  validarObrigatorio_(idProduto, 'id_produto');
  const lista = listarProdutos_(ss, ctx);
  const encontrado = lista.find(function (p) { return p.id === idProduto; });
  if (!encontrado) throw new Error('NAO_ENCONTRADO: Produto/pacote não encontrado.');
  return encontrado;
}

function salvarProduto_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'produtos:escrever');
  validarObrigatorio_(payload.titulo, 'titulo');
  validarObrigatorio_(payload.destino, 'destino');

  return executarComLock_(function () {
    const agora = agoraIso_();
    const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
    const existentes = lerRegistrosAbaSeguro_(ss, 'PRODUTOS_PACOTES');
    const precoVenda = roundMoeda_(Number(payload.preco_referencia_venda || 0));

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'PRODUTOS_PACOTES', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) {
        throw new Error('NAO_ENCONTRADO: Produto não encontrado.');
      }
      const custoForn = podeFinanceiro && payload.custo_referencia_fornecedor !== undefined
        ? roundMoeda_(Number(payload.custo_referencia_fornecedor || 0))
        : roundMoeda_(Number(atual.custo_referencia_fornecedor || 0));
      const margem = precoVenda > 0 ? roundMoeda_((precoVenda - custoForn) / precoVenda) : 0;
      const campos = {
        titulo: String(payload.titulo).trim(),
        categoria: payload.categoria || atual.categoria || 'PACOTE_NACIONAL',
        destino: String(payload.destino).trim(),
        uf_destino: payload.uf_destino !== undefined ? String(payload.uf_destino).toUpperCase() : atual.uf_destino,
        pais_destino: payload.pais_destino !== undefined ? payload.pais_destino : atual.pais_destino,
        duracao_dias: validarInteiroEstrito_(payload.duracao_dias !== undefined ? payload.duracao_dias : (atual.duracao_dias || 1), 'duracao_dias', 1),
        duracao_noites: validarInteiroEstrito_(payload.duracao_noites !== undefined ? payload.duracao_noites : (atual.duracao_noites || 0), 'duracao_noites', 0),
        regime_hospedagem: payload.regime_hospedagem !== undefined ? payload.regime_hospedagem : atual.regime_hospedagem,
        descricao_resumida: payload.descricao_resumida !== undefined ? payload.descricao_resumida : atual.descricao_resumida,
        inclusos_texto: payload.inclusos_texto !== undefined ? payload.inclusos_texto : atual.inclusos_texto,
        nao_inclusos_texto: payload.nao_inclusos_texto !== undefined ? payload.nao_inclusos_texto : atual.nao_inclusos_texto,
        texto_divulgacao_whatsapp: payload.texto_divulgacao_whatsapp !== undefined ? payload.texto_divulgacao_whatsapp : atual.texto_divulgacao_whatsapp,
        preco_referencia_venda: precoVenda,
        custo_referencia_fornecedor: custoForn,
        margem_referencia_percentual: margem,
        id_fornecedor_principal: payload.id_fornecedor_principal !== undefined ? payload.id_fornecedor_principal : atual.id_fornecedor_principal,
        status: payload.status || atual.status || 'ATIVO',
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'PRODUTOS_PACOTES', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'PRODUTOS_PACOTES',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: Object.keys(campos),
        valor_anterior: { titulo: atual.titulo, preco_referencia_venda: atual.preco_referencia_venda },
        valor_novo: { titulo: campos.titulo, preco_referencia_venda: campos.preco_referencia_venda },
        motivo_ou_contexto: 'Atualização de produto/pacote turístico.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      return detalharProduto_(ss, ctx, atual.id);
    }

    const custoFornNovo = podeFinanceiro ? roundMoeda_(Number(payload.custo_referencia_fornecedor || 0)) : 0;
    const margemNova = precoVenda > 0 ? roundMoeda_((precoVenda - custoFornNovo) / precoVenda) : 0;

    const id = novoUuid_();
    const codigo = payload.codigo_produto && String(payload.codigo_produto).trim()
      ? String(payload.codigo_produto).trim().toUpperCase()
      : gerarCodigoSequencialPrefixo_(existentes, 'codigo_produto', 'PRD');

    const novo = {
      id: id,
      codigo_produto: codigo,
      titulo: String(payload.titulo).trim(),
      categoria: payload.categoria || 'PACOTE_NACIONAL',
      destino: String(payload.destino).trim(),
      uf_destino: payload.uf_destino ? String(payload.uf_destino).toUpperCase() : '',
      pais_destino: payload.pais_destino || 'Brasil',
      duracao_dias: validarInteiroEstrito_(payload.duracao_dias || 1, 'duracao_dias', 1),
      duracao_noites: validarInteiroEstrito_(payload.duracao_noites || 0, 'duracao_noites', 0),
      regime_hospedagem: payload.regime_hospedagem || 'SOMENTE_CAFE',
      descricao_resumida: payload.descricao_resumida || '',
      inclusos_texto: payload.inclusos_texto || '',
      nao_inclusos_texto: payload.nao_inclusos_texto || '',
      texto_divulgacao_whatsapp: payload.texto_divulgacao_whatsapp || '',
      preco_referencia_venda: precoVenda,
      custo_referencia_fornecedor: custoFornNovo,
      margem_referencia_percentual: margemNova,
      id_fornecedor_principal: payload.id_fornecedor_principal || '',
      status: payload.status || 'ATIVO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: ''
    };
    inserirRegistroAba_(ss, 'PRODUTOS_PACOTES', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'PRODUTOS_PACOTES',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['codigo_produto', 'titulo', 'destino'],
      valor_anterior: {},
      valor_novo: { codigo_produto: codigo, titulo: novo.titulo },
      motivo_ou_contexto: 'Cadastro de novo produto/pacote turístico.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return detalharProduto_(ss, ctx, id);
  });
}

function salvarFornecedorTarifaProduto_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'produtos:escrever');
  validarObrigatorio_(payload.id_produto, 'id_produto');
  validarObrigatorio_(payload.id_fornecedor, 'id_fornecedor');
  validarObrigatorio_(payload.titulo_tarifa, 'titulo_tarifa');

  return executarComLock_(function () {
    const agora = agoraIso_();
    const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
    const preco = roundMoeda_(Number(payload.preco_sugerido || 0));

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'PRODUTO_FORNECEDORES', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Tarifa inexistente.');
      const custo = podeFinanceiro && payload.custo_neto !== undefined
        ? roundMoeda_(Number(payload.custo_neto || 0))
        : roundMoeda_(Number(atual.custo_neto || 0));
      const comissaoPct = preco > 0 ? roundMoeda_((preco - custo) / preco) : roundMoeda_(Number(atual.comissao_percentual || 0));
      const campos = {
        id_fornecedor: payload.id_fornecedor,
        titulo_tarifa: String(payload.titulo_tarifa).trim(),
        custo_neto: custo,
        preco_sugerido: preco,
        comissao_percentual: comissaoPct,
        prazo_confirmacao: payload.prazo_confirmacao !== undefined ? payload.prazo_confirmacao : atual.prazo_confirmacao,
        condicoes_pagamento: payload.condicoes_pagamento !== undefined ? payload.condicoes_pagamento : atual.condicoes_pagamento,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        eh_principal: Boolean(payload.eh_principal),
        status: payload.status || atual.status || 'ATIVO',
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'PRODUTO_FORNECEDORES', atual._linha, campos);
      SpreadsheetApp.flush();
      return detalharProduto_(ss, ctx, payload.id_produto);
    }

    const custoNovo = podeFinanceiro ? roundMoeda_(Number(payload.custo_neto || 0)) : 0;
    const comissaoPctNovo = preco > 0 ? roundMoeda_((preco - custoNovo) / preco) : (podeFinanceiro ? roundMoeda_(Number(payload.comissao_percentual || 0)) : 0);

    const novo = {
      id: novoUuid_(),
      id_produto: payload.id_produto,
      id_fornecedor: payload.id_fornecedor,
      titulo_tarifa: String(payload.titulo_tarifa).trim(),
      custo_neto: custoNovo,
      preco_sugerido: preco,
      comissao_percentual: comissaoPctNovo,
      prazo_confirmacao: payload.prazo_confirmacao || '',
      condicoes_pagamento: payload.condicoes_pagamento || '',
      observacoes: payload.observacoes || '',
      eh_principal: Boolean(payload.eh_principal),
      status: payload.status || 'ATIVO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false
    };
    inserirRegistroAba_(ss, 'PRODUTO_FORNECEDORES', novo);
    SpreadsheetApp.flush();
    return detalharProduto_(ss, ctx, payload.id_produto);
  });
}

/**
 * ============================================================================
 * 3. CRM (LEADS, FUNIL, INTERAÇÕES E TAREFAS)
 * ============================================================================
 */
function listarLeadsCrm_(ss, ctx) {
  exigirPermissao_(ctx, 'crm:ler');
  const leads = lerRegistrosAbaSeguro_(ss, 'CRM_LEADS');
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));
  const produtosMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'PRODUTOS_PACOTES'));
  const excursoesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'EXCURSOES'));
  const interacoes = lerRegistrosAbaSeguro_(ss, 'CRM_INTERACOES');
  const tarefas = lerRegistrosAbaSeguro_(ss, 'CRM_TAREFAS');

  return leads.map(function (l) {
    const out = limparCamposLinha_(l);
    const cli = clientesMap[l.id_cliente];
    const prod = produtosMap[l.id_produto];
    const exc = excursoesMap[l.id_excursao];
    out.cliente_nome = cli ? cli.nome_completo : l.nome_contato;
    out.produto_titulo = prod ? prod.titulo : '';
    out.excursao_titulo = exc ? exc.titulo : '';
    out.qtd_interacoes = interacoes.filter(function (i) { return i.id_lead === l.id; }).length;
    out.qtd_tarefas_pendentes = tarefas.filter(function (t) { return t.id_lead === l.id && !ehExcluidoLogico_(t.concluida); }).length;
    return out;
  });
}

function detalharLeadCrm_(ss, ctx, idLead) {
  exigirPermissao_(ctx, 'crm:ler');
  validarObrigatorio_(idLead, 'id_lead');
  const lista = listarLeadsCrm_(ss, ctx);
  const lead = lista.find(function (l) { return l.id === idLead; });
  if (!lead) throw new Error('NAO_ENCONTRADO: Oportunidade CRM não encontrada.');

  const interacoes = lerRegistrosAbaSeguro_(ss, 'CRM_INTERACOES')
    .filter(function (i) { return i.id_lead === idLead; })
    .map(limparCamposLinha_);
  const tarefas = lerRegistrosAbaSeguro_(ss, 'CRM_TAREFAS')
    .filter(function (t) { return t.id_lead === idLead; })
    .map(limparCamposLinha_);
  const cotacoes = lerRegistrosAbaSeguro_(ss, 'COTACOES')
    .filter(function (c) { return c.id_lead === idLead; })
    .map(limparCamposLinha_);

  return {
    lead: lead,
    interacoes: interacoes,
    tarefas: tarefas,
    cotacoes: cotacoes
  };
}

function salvarLeadCrm_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'crm:escrever');
  validarObrigatorio_(payload.titulo_oportunidade, 'titulo_oportunidade');

  return executarComLock_(function () {
    const agora = agoraIso_();
    let idCliente = payload.id_cliente || '';
    let nomeContato = String(payload.nome_contato || '').trim();
    let telefone = String(payload.telefone_whatsapp || '').trim();
    let email = String(payload.email || '').trim().toLowerCase();

    if (idCliente) {
      const cli = buscarPorIdAba_(ss, 'CLIENTES', idCliente);
      if (!cli || ehExcluidoLogico_(cli.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Pessoa selecionada não encontrada no cadastro central.');
      }
      if (!nomeContato) nomeContato = cli.nome_completo;
      if (!telefone) telefone = cli.telefone_whatsapp;
      if (!email) email = cli.email || '';
    } else if (nomeContato && telefone) {
      const novoCli = salvarCliente_(ss, ctx, {
        nome_completo: nomeContato,
        telefone_whatsapp: telefone,
        email: email,
        origem_contato: payload.origem_lead || 'WHATSAPP',
        base_legal_tratamento: 'LEGITIMO_INTERESSE',
        finalidade_tratamento: 'Atendimento comercial e orçamento de viagem Odyssey Tur.'
      });
      idCliente = novoCli.id;
    } else {
      throw new Error('VALIDACAO: Selecione uma pessoa do cadastro ou informe nome e WhatsApp do contato.');
    }

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Lead não encontrado.');
      const campos = {
        id_cliente: idCliente,
        nome_contato: nomeContato,
        telefone_whatsapp: telefone,
        email: email,
        titulo_oportunidade: String(payload.titulo_oportunidade).trim(),
        tipo_interesse: payload.tipo_interesse !== undefined ? payload.tipo_interesse : atual.tipo_interesse,
        id_produto: payload.id_produto !== undefined ? payload.id_produto : atual.id_produto,
        id_excursao: payload.id_excursao !== undefined ? payload.id_excursao : atual.id_excursao,
        destino_interesse: payload.destino_interesse !== undefined ? payload.destino_interesse : atual.destino_interesse,
        data_prevista_viagem: payload.data_prevista_viagem !== undefined ? payload.data_prevista_viagem : atual.data_prevista_viagem,
        qtd_adultos: validarInteiroEstrito_(payload.qtd_adultos !== undefined ? payload.qtd_adultos : (atual.qtd_adultos || 1), 'qtd_adultos', 0),
        qtd_criancas: validarInteiroEstrito_(payload.qtd_criancas !== undefined ? payload.qtd_criancas : (atual.qtd_criancas || 0), 'qtd_criancas', 0),
        valor_estimado: roundMoeda_(Number(payload.valor_estimado !== undefined ? payload.valor_estimado : atual.valor_estimado)),
        origem_lead: payload.origem_lead || atual.origem_lead,
        etapa_funil: payload.etapa_funil || atual.etapa_funil,
        prioridade: payload.prioridade || atual.prioridade,
        responsavel_id: payload.responsavel_id || atual.responsavel_id || ctx.usuario.id,
        proximo_followup_em: payload.proximo_followup_em !== undefined ? payload.proximo_followup_em : atual.proximo_followup_em,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        motivo_perda: payload.motivo_perda !== undefined ? payload.motivo_perda : atual.motivo_perda,
        status: payload.status || atual.status || 'ATIVO',
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      };
      atualizarCamposLinhaAba_(ss, 'CRM_LEADS', atual._linha, campos);
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'CRM_LEADS',
        id_registro: atual.id,
        acao: 'UPDATE',
        campos_alterados: ['etapa_funil', 'valor_estimado', 'titulo_oportunidade'],
        valor_anterior: { etapa_funil: atual.etapa_funil },
        valor_novo: { etapa_funil: campos.etapa_funil },
        motivo_ou_contexto: 'Atualização de oportunidade no CRM.',
        origem_sessao_id: ctx.sessao.id
      });
      SpreadsheetApp.flush();
      return detalharLeadCrm_(ss, ctx, atual.id);
    }

    const existentes = lerRegistrosAbaSeguro_(ss, 'CRM_LEADS');
    const id = novoUuid_();
    const codigo = gerarCodigoSequencialPrefixo_(existentes, 'codigo_oportunidade', 'CRM');
    const novo = {
      id: id,
      codigo_oportunidade: codigo,
      id_cliente: idCliente,
      nome_contato: nomeContato,
      telefone_whatsapp: telefone,
      email: email,
      titulo_oportunidade: String(payload.titulo_oportunidade).trim(),
      tipo_interesse: payload.tipo_interesse || 'PACOTE',
      id_produto: payload.id_produto || '',
      id_excursao: payload.id_excursao || '',
      destino_interesse: payload.destino_interesse || '',
      data_prevista_viagem: payload.data_prevista_viagem || '',
      qtd_adultos: validarInteiroEstrito_(payload.qtd_adultos !== undefined ? payload.qtd_adultos : 2, 'qtd_adultos', 0),
      qtd_criancas: validarInteiroEstrito_(payload.qtd_criancas || 0, 'qtd_criancas', 0),
      valor_estimado: roundMoeda_(Number(payload.valor_estimado || 0)),
      origem_lead: payload.origem_lead || 'WHATSAPP',
      etapa_funil: payload.etapa_funil || 'NOVO_CONTATO',
      prioridade: payload.prioridade || 'MEDIA',
      responsavel_id: payload.responsavel_id || ctx.usuario.id,
      proximo_followup_em: payload.proximo_followup_em || '',
      observacoes: payload.observacoes || '',
      motivo_perda: '',
      status: 'ATIVO',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false
    };
    inserirRegistroAba_(ss, 'CRM_LEADS', novo);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CRM_LEADS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['codigo_oportunidade', 'titulo_oportunidade', 'etapa_funil'],
      valor_anterior: {},
      valor_novo: { codigo_oportunidade: codigo, etapa_funil: novo.etapa_funil },
      motivo_ou_contexto: 'Abertura de oportunidade no CRM.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return detalharLeadCrm_(ss, ctx, id);
  });
}

function moverEtapaLeadCrm_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'crm:escrever');
  validarObrigatorio_(payload.id_lead, 'id_lead');
  validarObrigatorio_(payload.etapa_funil, 'etapa_funil');

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id_lead);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Lead não encontrado.');
    const agora = agoraIso_();
    const campos = {
      etapa_funil: payload.etapa_funil,
      motivo_perda: payload.motivo_perda !== undefined ? payload.motivo_perda : atual.motivo_perda,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    };
    atualizarCamposLinhaAba_(ss, 'CRM_LEADS', atual._linha, campos);
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'CRM_LEADS',
      id_registro: atual.id,
      acao: 'UPDATE',
      campos_alterados: ['etapa_funil'],
      valor_anterior: { etapa_funil: atual.etapa_funil },
      valor_novo: { etapa_funil: payload.etapa_funil },
      motivo_ou_contexto: 'Movimentação de etapa no funil Kanban CRM.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return detalharLeadCrm_(ss, ctx, atual.id);
  });
}

function registrarInteracaoCrm_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'crm:escrever');
  validarObrigatorio_(payload.id_lead, 'id_lead');
  validarObrigatorio_(payload.resumo, 'resumo');

  return executarComLock_(function () {
    const lead = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id_lead);
    if (!lead || ehExcluidoLogico_(lead.excluido_logico)) throw new Error('NAO_ENCONTRADO: Lead não encontrado.');
    const agora = agoraIso_();
    const novo = {
      id: novoUuid_(),
      id_lead: lead.id,
      id_cliente: lead.id_cliente || '',
      tipo_interacao: payload.tipo_interacao || 'WHATSAPP',
      resumo: String(payload.resumo).trim(),
      data_hora: agora,
      autor_id: ctx.usuario.id,
      criado_em: agora,
      excluido_logico: false
    };
    inserirRegistroAba_(ss, 'CRM_INTERACOES', novo);
    atualizarCamposLinhaAba_(ss, 'CRM_LEADS', lead._linha, { atualizado_em: agora, atualizado_por: ctx.usuario.id });
    SpreadsheetApp.flush();
    return novo;
  });
}

function listarTarefasCrm_(ss, ctx, filtros) {
  exigirPermissao_(ctx, 'crm:ler');
  const f = filtros || {};
  const leadsMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CRM_LEADS'));
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));

  return lerRegistrosAbaSeguro_(ss, 'CRM_TAREFAS')
    .filter(function (t) {
      if (f.id_lead && t.id_lead !== f.id_lead) return false;
      if (f.somente_pendentes && ehExcluidoLogico_(t.concluida)) return false;
      return true;
    })
    .map(function (t) {
      const out = limparCamposLinha_(t);
      const lead = leadsMap[t.id_lead];
      const cli = clientesMap[t.id_cliente];
      out.lead_titulo = lead ? lead.titulo_oportunidade : '';
      out.cliente_nome = cli ? cli.nome_completo : '';
      return out;
    });
}

function salvarTarefaCrm_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'crm:escrever');
  if (payload.id && payload.toggle_concluida !== undefined) {
    return executarComLock_(function () {
      const atual = buscarPorIdAba_(ss, 'CRM_TAREFAS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Tarefa inexistente.');
      const agora = agoraIso_();
      const concluida = Boolean(payload.concluida);
      atualizarCamposLinhaAba_(ss, 'CRM_TAREFAS', atual._linha, {
        concluida: concluida,
        concluida_em: concluida ? agora : '',
        atualizado_em: agora
      });
      SpreadsheetApp.flush();
      return limparCamposLinha_(buscarPorIdAba_(ss, 'CRM_TAREFAS', atual.id));
    });
  }

  validarObrigatorio_(payload.titulo, 'titulo');
  return executarComLock_(function () {
    const agora = agoraIso_();
    let idCliente = payload.id_cliente || '';
    if (payload.id_lead && !idCliente) {
      const lead = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id_lead);
      if (lead) idCliente = lead.id_cliente || '';
    }
    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'CRM_TAREFAS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Tarefa inexistente.');
      const concluida = payload.concluida !== undefined ? Boolean(payload.concluida) : Boolean(atual.concluida);
      atualizarCamposLinhaAba_(ss, 'CRM_TAREFAS', atual._linha, {
        titulo: String(payload.titulo).trim(),
        descricao: payload.descricao !== undefined ? payload.descricao : atual.descricao,
        data_vencimento: payload.data_vencimento !== undefined ? payload.data_vencimento : atual.data_vencimento,
        prioridade: payload.prioridade || atual.prioridade,
        concluida: concluida,
        concluida_em: concluida && !atual.concluida_em ? agora : atual.concluida_em,
        atualizado_em: agora
      });
      SpreadsheetApp.flush();
      return limparCamposLinha_(buscarPorIdAba_(ss, 'CRM_TAREFAS', atual.id));
    }

    const novo = {
      id: novoUuid_(),
      id_lead: payload.id_lead || '',
      id_cliente: idCliente,
      titulo: String(payload.titulo).trim(),
      descricao: payload.descricao || '',
      data_vencimento: payload.data_vencimento || '',
      prioridade: payload.prioridade || 'MEDIA',
      responsavel_id: payload.responsavel_id || ctx.usuario.id,
      concluida: false,
      concluida_em: '',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      excluido_logico: false
    };
    inserirRegistroAba_(ss, 'CRM_TAREFAS', novo);
    SpreadsheetApp.flush();
    return novo;
  });
}

/**
 * ============================================================================
 * 4. COTAÇÕES E CONVERSÃO EM VENDA INTERMEDIADA
 * ============================================================================
 */
function listarCotacoes_(ss, ctx) {
  exigirPermissao_(ctx, 'cotacoes:ler');
  const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
  const cotacoes = lerRegistrosAbaSeguro_(ss, 'COTACOES');
  const opcoes = lerRegistrosAbaSeguro_(ss, 'COTACAO_OPCOES');
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));
  const fornecedoresMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));

  return cotacoes.map(function (c) {
    const out = limparCamposLinha_(c);
    const cli = clientesMap[c.id_cliente];
    out.cliente_nome = cli ? cli.nome_completo : '';
    out.cliente_whatsapp = cli ? cli.telefone_whatsapp : '';
    out.opcoes = opcoes.filter(function (o) { return o.id_cotacao === c.id; }).map(function (o) {
      const oo = limparCamposLinha_(o);
      const forn = fornecedoresMap[o.id_fornecedor];
      oo.fornecedor_nome = forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '';
      if (!podeFinanceiro) {
        delete oo.custo_fornecedor;
        delete oo.taxa_adicional;
        delete oo.comissao_agencia;
        delete oo.margem_percentual;
      }
      return oo;
    });
    return out;
  });
}

function detalharCotacao_(ss, ctx, idCotacao) {
  exigirPermissao_(ctx, 'cotacoes:ler');
  validarObrigatorio_(idCotacao, 'id_cotacao');
  const lista = listarCotacoes_(ss, ctx);
  const enc = lista.find(function (c) { return c.id === idCotacao; });
  if (!enc) throw new Error('NAO_ENCONTRADO: Cotação não encontrada.');
  return enc;
}

function salvarCotacao_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'cotacoes:escrever');
  validarObrigatorio_(payload.id_cliente, 'id_cliente');
  validarObrigatorio_(payload.titulo, 'titulo');
  validarObrigatorio_(payload.destino, 'destino');

  return executarComLock_(function () {
    const cli = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente);
    if (!cli || ehExcluidoLogico_(cli.excluido_logico)) {
      throw new Error('FK_INEXISTENTE: Cliente informado para a cotação não encontrado.');
    }
    if (payload.id_lead) {
      const leadRef = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id_lead);
      if (!leadRef || ehExcluidoLogico_(leadRef.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Lead informado na cotação não encontrado.');
      }
    }

    const agora = agoraIso_();
    let cotacaoId = payload.id;
    let qtdPaxCotacao = 1;

    if (cotacaoId) {
      const atual = buscarPorIdAba_(ss, 'COTACOES', cotacaoId);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Cotação inexistente.');
      qtdPaxCotacao = validarInteiroEstrito_(payload.qtd_passageiros !== undefined ? payload.qtd_passageiros : (atual.qtd_passageiros || 1), 'qtd_passageiros', 1);
      atualizarCamposLinhaAba_(ss, 'COTACOES', atual._linha, {
        id_cliente: payload.id_cliente,
        id_lead: payload.id_lead !== undefined ? payload.id_lead : atual.id_lead,
        titulo: String(payload.titulo).trim(),
        destino: String(payload.destino).trim(),
        data_ida: payload.data_ida !== undefined ? payload.data_ida : atual.data_ida,
        data_volta: payload.data_volta !== undefined ? payload.data_volta : atual.data_volta,
        qtd_passageiros: qtdPaxCotacao,
        observacoes_comerciais: payload.observacoes_comerciais !== undefined ? payload.observacoes_comerciais : atual.observacoes_comerciais,
        validade_ate: payload.validade_ate !== undefined ? payload.validade_ate : atual.validade_ate,
        status: payload.status || atual.status,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      });
    } else {
      const existentes = lerRegistrosAbaSeguro_(ss, 'COTACOES');
      cotacaoId = novoUuid_();
      qtdPaxCotacao = validarInteiroEstrito_(payload.qtd_passageiros !== undefined ? payload.qtd_passageiros : 2, 'qtd_passageiros', 1);
      const codigo = gerarCodigoSequencialPrefixo_(existentes, 'codigo_cotacao', 'COT');
      inserirRegistroAba_(ss, 'COTACOES', {
        id: cotacaoId,
        codigo_cotacao: codigo,
        id_cliente: payload.id_cliente,
        id_lead: payload.id_lead || '',
        titulo: String(payload.titulo).trim(),
        destino: String(payload.destino).trim(),
        data_ida: payload.data_ida || '',
        data_volta: payload.data_volta || '',
        qtd_passageiros: qtdPaxCotacao,
        observacoes_comerciais: payload.observacoes_comerciais || '',
        validade_ate: payload.validade_ate || '',
        id_opcao_escolhida: '',
        id_venda_convertida: '',
        status: payload.status || 'ENVIADA',
        criado_em: agora,
        atualizado_em: agora,
        criado_por: ctx.usuario.id,
        atualizado_por: ctx.usuario.id,
        excluido_logico: false
      });

      if (payload.id_lead) {
        const lead = buscarPorIdAba_(ss, 'CRM_LEADS', payload.id_lead);
        if (lead && (lead.etapa_funil === 'NOVO_CONTATO' || lead.etapa_funil === 'ATENDIMENTO')) {
          atualizarCamposLinhaAba_(ss, 'CRM_LEADS', lead._linha, {
            etapa_funil: 'COTACAO_ENVIADA',
            atualizado_em: agora,
            atualizado_por: ctx.usuario.id
          });
        }
      }
    }

    if (Array.isArray(payload.opcoes)) {
      const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
      const opcoesAntigas = lerRegistrosAbaSeguro_(ss, 'COTACAO_OPCOES').filter(function (o) {
        return o.id_cotacao === cotacaoId;
      });
      const opcoesAntigasPorId = mapearPorId_(opcoesAntigas);
      const produtosPorId = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'PRODUTOS_PACOTES'));
      const fornecedoresPorId = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));
      const tarifasProd = lerRegistrosAbaSeguro_(ss, 'PRODUTO_FORNECEDORES');

      // Validação prévia antes de desativar opções existentes
      payload.opcoes.forEach(function (op) {
        if (!op || !op.titulo_opcao) return;
        if (op.id_produto && !produtosPorId[op.id_produto]) {
          throw new Error('FK_INEXISTENTE: Produto informado na opção da cotação não encontrado (' + op.id_produto + ').');
        }
        if (op.id_fornecedor && !fornecedoresPorId[op.id_fornecedor]) {
          throw new Error('FK_INEXISTENTE: Fornecedor informado na opção da cotação não encontrado (' + op.id_fornecedor + ').');
        }
        if (Number(op.valor_venda_total || 0) < 0) {
          throw new Error('VALIDACAO: valor_venda_total da opção não pode ser negativo.');
        }
      });

      opcoesAntigas.forEach(function (oa) {
        atualizarCamposLinhaAba_(ss, 'COTACAO_OPCOES', oa._linha, { excluido_logico: true, atualizado_em: agora });
      });

      payload.opcoes.forEach(function (op, idx) {
        if (!op || !op.titulo_opcao) return;
        const antiga = op.id ? opcoesAntigasPorId[op.id] : null;
        const prodRef = op.id_produto ? produtosPorId[op.id_produto] : null;
        const tarifaRef = op.id_produto
          ? tarifasProd.find(function (t) {
              return t.id_produto === op.id_produto && (!op.id_fornecedor || t.id_fornecedor === op.id_fornecedor);
            })
          : null;
        const custoProdutoBase = tarifaRef
          ? roundMoeda_(Number(tarifaRef.custo_neto || 0) * qtdPaxCotacao)
          : (prodRef ? roundMoeda_(Number(prodRef.custo_referencia_fornecedor || 0) * qtdPaxCotacao) : 0);

        const custo = podeFinanceiro && op.custo_fornecedor !== undefined
          ? roundMoeda_(Math.max(0, Number(op.custo_fornecedor || 0)))
          : (antiga ? roundMoeda_(Number(antiga.custo_fornecedor || 0)) : custoProdutoBase);
        const taxa = podeFinanceiro && op.taxa_adicional !== undefined
          ? roundMoeda_(Math.max(0, Number(op.taxa_adicional || 0)))
          : (antiga ? roundMoeda_(Number(antiga.taxa_adicional || 0)) : 0);
        const venda = roundMoeda_(Number(op.valor_venda_total || 0));
        const comissao = roundMoeda_(venda - custo - taxa);
        const margemPct = venda > 0 ? roundMoeda_(comissao / venda) : 0;

        inserirRegistroAba_(ss, 'COTACAO_OPCOES', {
          id: novoUuid_(),
          id_cotacao: cotacaoId,
          ordem: idx + 1,
          titulo_opcao: String(op.titulo_opcao).trim(),
          id_produto: op.id_produto || '',
          id_fornecedor: op.id_fornecedor || '',
          hospedagem_nome: op.hospedagem_nome || '',
          regime_hospedagem: op.regime_hospedagem || '',
          transporte_descricao: op.transporte_descricao || '',
          custo_fornecedor: custo,
          taxa_adicional: taxa,
          valor_venda_total: venda,
          comissao_agencia: comissao,
          margem_percentual: margemPct,
          observacoes: op.observacoes || '',
          selecionada: Boolean(op.selecionada),
          criado_em: agora,
          atualizado_em: agora,
          excluido_logico: false
        });
      });
    }

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'COTACOES',
      id_registro: cotacaoId,
      acao: payload.id ? 'UPDATE' : 'CREATE',
      campos_alterados: ['titulo', 'destino', 'status'],
      valor_anterior: {},
      valor_novo: { titulo: payload.titulo, destino: payload.destino },
      motivo_ou_contexto: 'Salvamento de cotação comercial.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return detalharCotacao_(ss, ctx, cotacaoId);
  });
}

function _notificarEtapaConversaoCotacao_(etapa, info) {
  if (typeof globalThis !== 'undefined' && typeof globalThis.__odysseyHookConversaoCotacao === 'function') {
    globalThis.__odysseyHookConversaoCotacao(etapa, info);
  }
}

function garantirLancamentosEPassageirosVenda_(ss, ctx, vendaObj, payload, agora) {
  const paxIds = Array.isArray(payload.passageiros_ids) && payload.passageiros_ids.length > 0
    ? payload.passageiros_ids
    : [vendaObj.id_cliente_comprador];

  const paxExistentes = lerRegistrosAbaSeguro_(ss, 'VENDA_PASSAGEIROS').filter(function (px) {
    return px.id_venda === vendaObj.id;
  });
  const jaVinculados = {};
  paxExistentes.forEach(function (px) {
    if (px.id_cliente_pessoa) jaVinculados['CLI:' + px.id_cliente_pessoa] = true;
    else if (px.observacoes && String(px.observacoes).indexOf('PASSAGEIRO:') === 0) {
      jaVinculados['PAX:' + String(px.observacoes).slice(11)] = true;
    }
  });

  const vistos = {};
  paxIds.forEach(function (pid) {
    if (!pid) return;
    let pCli = buscarPorIdAba_(ss, 'CLIENTES', pid);
    let pPax = null;
    if (!pCli || ehExcluidoLogico_(pCli.excluido_logico)) {
      pCli = null;
      pPax = buscarPorIdAba_(ss, 'PASSAGEIROS', pid);
      if (!pPax || ehExcluidoLogico_(pPax.excluido_logico)) return;
      if (pPax.id_cliente_pessoa) {
        const cliResolvido = buscarPorIdAba_(ss, 'CLIENTES', pPax.id_cliente_pessoa);
        if (cliResolvido && !ehExcluidoLogico_(cliResolvido.excluido_logico)) {
          pCli = cliResolvido;
        }
      }
    }

    const dedupKey = pCli ? ('CLI:' + pCli.id) : ('PAX:' + pPax.id);
    if (vistos[dedupKey] || jaVinculados[dedupKey]) return;
    vistos[dedupKey] = true;

    inserirRegistroAba_(ss, 'VENDA_PASSAGEIROS', {
      id: novoUuid_(),
      id_venda: vendaObj.id,
      id_cliente_pessoa: pCli ? pCli.id : '',
      nome_completo: pCli ? pCli.nome_completo : pPax.nome_completo,
      documento_mascarado: pCli ? (pCli.cpf_mascarado || '') : (pPax.documento_mascarado || ''),
      papel: pCli && pCli.id === vendaObj.id_cliente_comprador ? 'COMPRADOR_E_PASSAGEIRO' : 'PASSAGEIRO',
      observacoes: pCli ? '' : ('PASSAGEIRO:' + pPax.id),
      criado_em: agora,
      excluido_logico: false
    });
  });

  const lancExistentes = lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS').filter(function (l) {
    return l.id_origem === vendaObj.id && l.status !== 'CANCELADO';
  });
  const temReceita = lancExistentes.some(function (l) {
    return l.tipo_movimento === 'RECEITA' && l.origem_tipo === 'VENDA_INTERMEDIADA';
  });
  const temRepasse = lancExistentes.some(function (l) {
    return l.tipo_movimento === 'DESPESA' && l.origem_tipo === 'REPASSE_FORNECEDOR';
  });

  const valorEntrada = roundMoeda_(Number(payload.valor_entrada_recebido || 0));
  const hojeIso = normalizarDataIsoCurtaLocal_(new Date());
  const dataVencReceb = vendaObj.data_ida ? normalizarDataIsoCurtaLocal_(vendaObj.data_ida) : hojeIso;
  const valorLiq = Number(vendaObj.valor_venda_liquido || 0);
  const custoForn = Number(vendaObj.custo_fornecedor || 0);

  if (!temReceita) {
    inserirRegistroAba_(ss, 'LANCAMENTOS_FINANCEIROS', {
      id: novoUuid_(),
      tipo_movimento: 'RECEITA',
      origem_tipo: 'VENDA_INTERMEDIADA',
      id_origem: vendaObj.id,
      id_cliente: vendaObj.id_cliente_comprador,
      id_fornecedor: '',
      categoria: 'Pacote Intermediado',
      descricao: 'Recebimento ' + vendaObj.codigo_venda + ' · ' + vendaObj.titulo_pacote,
      forma_pagamento: vendaObj.forma_recebimento_padrao || 'PIX',
      data_vencimento: dataVencReceb,
      data_competencia: hojeIso,
      data_liquidacao: valorEntrada >= valorLiq ? hojeIso : '',
      valor_previsto: valorLiq,
      valor_realizado: Math.min(valorEntrada, valorLiq),
      status: valorEntrada >= valorLiq ? 'LIQUIDADO' : (valorEntrada > 0 ? 'PARCIAL' : 'PENDENTE'),
      comprovante_referencia: '',
      observacoes: 'Gerado automaticamente na venda intermediada.',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario ? ctx.usuario.id : 'SISTEMA',
      atualizado_por: ctx.usuario ? ctx.usuario.id : 'SISTEMA',
      excluido_logico: false
    });
  }

  if (custoForn > 0 && !temRepasse) {
    inserirRegistroAba_(ss, 'LANCAMENTOS_FINANCEIROS', {
      id: novoUuid_(),
      tipo_movimento: 'DESPESA',
      origem_tipo: 'REPASSE_FORNECEDOR',
      id_origem: vendaObj.id,
      id_cliente: '',
      id_fornecedor: vendaObj.id_fornecedor_operadora || '',
      categoria: 'Repasse Operadora',
      descricao: 'Custo fornecedor ' + vendaObj.codigo_venda + ' · ' + vendaObj.titulo_pacote,
      forma_pagamento: 'TRANSFERENCIA',
      data_vencimento: dataVencReceb,
      data_competencia: hojeIso,
      data_liquidacao: '',
      valor_previsto: custoForn,
      valor_realizado: 0,
      status: 'PENDENTE',
      comprovante_referencia: '',
      observacoes: 'Repasse automático vinculado à venda ' + vendaObj.codigo_venda,
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario ? ctx.usuario.id : 'SISTEMA',
      atualizado_por: ctx.usuario ? ctx.usuario.id : 'SISTEMA',
      excluido_logico: false
    });
  }

  recalcularSaldosVendaIntermediada_(ss, vendaObj.id, agora);
}

function converterCotacaoEmVenda_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'cotacoes:escrever');
  exigirPermissao_(ctx, 'vendas:escrever');
  validarObrigatorio_(payload.id_cotacao, 'id_cotacao');
  validarObrigatorio_(payload.id_opcao, 'id_opcao');

  return executarComLock_(function () {
    const cot = buscarPorIdAba_(ss, 'COTACOES', payload.id_cotacao);
    if (!cot || ehExcluidoLogico_(cot.excluido_logico)) throw new Error('NAO_ENCONTRADO: Cotação inexistente.');
    if (cot.status === 'RECUSADA' || cot.status === 'EXPIRADA') {
      throw new Error('REGRA_NEGOCIO: Cotação no status ' + cot.status + ' não pode ser convertida.');
    }
    const cliCot = buscarPorIdAba_(ss, 'CLIENTES', cot.id_cliente);
    if (!cliCot || ehExcluidoLogico_(cliCot.excluido_logico)) {
      throw new Error('FK_INEXISTENTE: Cliente vinculado à cotação não encontrado.');
    }

    const op = buscarPorIdAba_(ss, 'COTACAO_OPCOES', payload.id_opcao);
    if (!op || op.id_cotacao !== cot.id || ehExcluidoLogico_(op.excluido_logico)) {
      throw new Error('NAO_ENCONTRADO: Opção da cotação inválida.');
    }
    if (op.id_produto) {
      const prodOp = buscarPorIdAba_(ss, 'PRODUTOS_PACOTES', op.id_produto);
      if (!prodOp || ehExcluidoLogico_(prodOp.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Produto vinculado à opção da cotação não encontrado.');
      }
    }
    const qtdPaxCot = validarInteiroEstrito_(cot.qtd_passageiros || 1, 'qtd_passageiros', 1);
    if (Array.isArray(payload.passageiros_ids) && payload.passageiros_ids.length > qtdPaxCot) {
      throw new Error('VALIDACAO: Quantidade de passageiros vinculados excede qtd_passageiros da cotação (' + qtdPaxCot + ').');
    }

    const chaveSolicitada = payload.chave_idempotencia ? String(payload.chave_idempotencia).trim() : '';
    const chaveEfetiva = chaveSolicitada || String(cot.chave_idempotencia_conversao || '').trim() || ('CONV-' + cot.id + '-' + op.id);

    if (cot.status === 'CONVERTIDA' && cot.id_venda_convertida) {
      if (chaveSolicitada &&
        cot.chave_idempotencia_conversao === chaveSolicitada &&
        cot.id_opcao_escolhida === op.id) {
        return {
          idempotente: true,
          cotacao: detalharCotacao_(ss, ctx, cot.id),
          venda: detalharVendaIntermediada_(ss, ctx, cot.id_venda_convertida)
        };
      }
      throw new Error('REGRA_NEGOCIO: Esta cotação já foi convertida em venda.');
    }

    if (cot.status === 'EM_CONVERSAO') {
      if (cot.chave_idempotencia_conversao && chaveSolicitada && cot.chave_idempotencia_conversao !== chaveSolicitada) {
        throw new Error('DUPLICIDADE: Cotação já possui conversão em andamento com outra chave de idempotência.');
      }
      if (cot.id_opcao_escolhida && cot.id_opcao_escolhida !== op.id) {
        throw new Error('REGRA_NEGOCIO: Cotação já está em conversão para outra opção (' + cot.id_opcao_escolhida + ').');
      }
    }

    const agora = agoraIso_();
    const statusAnterior = cot.status;

    if (cot.status !== 'EM_CONVERSAO') {
      atualizarCamposLinhaAba_(ss, 'COTACOES', cot._linha, {
        status: 'EM_CONVERSAO',
        id_opcao_escolhida: op.id,
        chave_idempotencia_conversao: chaveEfetiva,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      });
    }
    _notificarEtapaConversaoCotacao_('APOS_EM_CONVERSAO', { id_cotacao: cot.id, chave: chaveEfetiva });

    const venda = criarVendaIntermediada_(ss, ctx, {
      chave_idempotencia: chaveEfetiva,
      id_cliente_comprador: cot.id_cliente,
      id_fornecedor_operadora: op.id_fornecedor || payload.id_fornecedor_operadora || '',
      id_produto: op.id_produto || '',
      id_cotacao_origem: cot.id,
      id_lead_origem: cot.id_lead || '',
      titulo_pacote: cot.titulo + ' — ' + op.titulo_opcao,
      destino: cot.destino,
      data_ida: normalizarDataIsoCurtaLocal_(cot.data_ida),
      data_volta: normalizarDataIsoCurtaLocal_(cot.data_volta),
      localizador_fornecedor: payload.localizador_fornecedor || '',
      qtd_passageiros: Number(cot.qtd_passageiros || 1),
      valor_venda_bruto: Number(op.valor_venda_total || 0),
      desconto_valor: Number(payload.desconto_valor || 0),
      custo_fornecedor: roundMoeda_(Number(op.custo_fornecedor || 0) + Number(op.taxa_adicional || 0)),
      forma_recebimento_padrao: payload.forma_recebimento_padrao || 'PIX',
      passageiros_ids: payload.passageiros_ids || [cot.id_cliente],
      observacoes: payload.observacoes || cot.observacoes_comerciais || ''
    }, true);
    _notificarEtapaConversaoCotacao_('APOS_CRIAR_VENDA', { id_cotacao: cot.id, id_venda: venda.venda.id });

    if (!op.selecionada) {
      atualizarCamposLinhaAba_(ss, 'COTACAO_OPCOES', op._linha, { selecionada: true, atualizado_em: agora });
    }
    _notificarEtapaConversaoCotacao_('APOS_SELECIONAR_OPCAO', { id_cotacao: cot.id, id_opcao: op.id, id_venda: venda.venda.id });

    const cotAtual = buscarPorIdAba_(ss, 'COTACOES', cot.id);
    atualizarCamposLinhaAba_(ss, 'COTACOES', cotAtual._linha, {
      id_opcao_escolhida: op.id,
      id_venda_convertida: venda.venda.id,
      chave_idempotencia_conversao: chaveEfetiva,
      status: 'CONVERTIDA',
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });
    _notificarEtapaConversaoCotacao_('APOS_FINALIZAR_COTACAO', { id_cotacao: cot.id, id_venda: venda.venda.id });

    if (cot.id_lead) {
      const lead = buscarPorIdAba_(ss, 'CRM_LEADS', cot.id_lead);
      if (lead && !ehExcluidoLogico_(lead.excluido_logico) && lead.etapa_funil !== 'FECHADO_GANHO') {
        atualizarCamposLinhaAba_(ss, 'CRM_LEADS', lead._linha, {
          etapa_funil: 'FECHADO_GANHO',
          valor_estimado: venda.venda.valor_venda_liquido,
          atualizado_em: agora,
          atualizado_por: ctx.usuario.id
        });
      }
    }
    _notificarEtapaConversaoCotacao_('APOS_MOVER_LEAD', { id_cotacao: cot.id, id_lead: cot.id_lead || '' });

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'COTACOES',
      id_registro: cot.id,
      acao: 'UPDATE',
      campos_alterados: ['status', 'id_opcao_escolhida', 'id_venda_convertida', 'chave_idempotencia_conversao'],
      valor_anterior: { status: statusAnterior, id_venda_convertida: cot.id_venda_convertida || '' },
      valor_novo: {
        status: 'CONVERTIDA',
        id_opcao_escolhida: op.id,
        id_venda_convertida: venda.venda.id,
        chave_idempotencia_conversao: chaveEfetiva
      },
      motivo_ou_contexto: 'Conversão de cotação comercial em venda intermediada.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return {
      idempotente: Boolean(venda.idempotente && statusAnterior === 'CONVERTIDA'),
      cotacao: detalharCotacao_(ss, ctx, cot.id),
      venda: detalharVendaIntermediada_(ss, ctx, venda.venda.id)
    };
  });
}

function recuperarConversoesCotacaoInterrompidas_(ss, ctxOpcional) {
  const agora = agoraIso_();
  const usuarioId = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.id : 'SISTEMA';
  const perfilUsuario = ctxOpcional && ctxOpcional.usuario ? ctxOpcional.usuario.perfil : 'SISTEMA';
  const sessaoId = ctxOpcional && ctxOpcional.sessao ? ctxOpcional.sessao.id : '';

  const cotacoesPresas = lerRegistrosAbaSeguro_(ss, 'COTACOES').filter(function (c) {
    return c.status === 'EM_CONVERSAO';
  });
  if (cotacoesPresas.length === 0) {
    return { total_recuperadas: 0, ids_cotacoes_recuperadas: [] };
  }

  const vendas = lerRegistrosAbaSeguro_(ss, 'VENDAS_INTERMEDIADAS');
  const opcoes = lerRegistrosAbaSeguro_(ss, 'COTACAO_OPCOES');
  const idsRecuperadas = [];

  cotacoesPresas.forEach(function (cot) {
    const vendaExistente = vendas.find(function (v) {
      return (cot.id_venda_convertida && v.id === cot.id_venda_convertida) ||
        v.id_cotacao_origem === cot.id ||
        (cot.chave_idempotencia_conversao && v.chave_idempotencia === cot.chave_idempotencia_conversao);
    });

    if (vendaExistente) {
      const ctxCompat = ctxOpcional || { usuario: { id: usuarioId, perfil: perfilUsuario }, sessao: { id: sessaoId } };
      garantirLancamentosEPassageirosVenda_(ss, ctxCompat, vendaExistente, {
        passageiros_ids: [cot.id_cliente]
      }, agora);

      if (cot.id_opcao_escolhida) {
        const op = opcoes.find(function (o) { return o.id === cot.id_opcao_escolhida; });
        if (op && !op.selecionada) {
          atualizarCamposLinhaAba_(ss, 'COTACAO_OPCOES', op._linha, { selecionada: true, atualizado_em: agora });
        }
      }

      atualizarCamposLinhaAba_(ss, 'COTACOES', cot._linha, {
        id_venda_convertida: vendaExistente.id,
        status: 'CONVERTIDA',
        atualizado_em: agora,
        atualizado_por: usuarioId
      });

      if (cot.id_lead) {
        const lead = buscarPorIdAba_(ss, 'CRM_LEADS', cot.id_lead);
        if (lead && !ehExcluidoLogico_(lead.excluido_logico) && lead.etapa_funil !== 'FECHADO_GANHO') {
          atualizarCamposLinhaAba_(ss, 'CRM_LEADS', lead._linha, {
            etapa_funil: 'FECHADO_GANHO',
            valor_estimado: vendaExistente.valor_venda_liquido,
            atualizado_em: agora,
            atualizado_por: usuarioId
          });
        }
      }

      registrarAuditoria_(ss, {
        id_usuario: usuarioId,
        perfil_usuario: perfilUsuario,
        aba_entidade: 'COTACOES',
        id_registro: cot.id,
        acao: 'RECONCILIACAO',
        campos_alterados: ['status', 'id_venda_convertida'],
        valor_anterior: { status: 'EM_CONVERSAO' },
        valor_novo: { status: 'CONVERTIDA', id_venda_convertida: vendaExistente.id, acao_recuperacao: 'FINALIZADA' },
        motivo_ou_contexto: 'Recuperação automática de conversão de cotação interrompida após criação da venda.',
        origem_sessao_id: sessaoId
      });
    } else {
      atualizarCamposLinhaAba_(ss, 'COTACOES', cot._linha, {
        status: 'APROVADA',
        id_opcao_escolhida: '',
        chave_idempotencia_conversao: '',
        atualizado_em: agora,
        atualizado_por: usuarioId
      });

      registrarAuditoria_(ss, {
        id_usuario: usuarioId,
        perfil_usuario: perfilUsuario,
        aba_entidade: 'COTACOES',
        id_registro: cot.id,
        acao: 'RECONCILIACAO',
        campos_alterados: ['status', 'id_opcao_escolhida', 'chave_idempotencia_conversao'],
        valor_anterior: { status: 'EM_CONVERSAO', chave_idempotencia_conversao: cot.chave_idempotencia_conversao || '' },
        valor_novo: { status: 'APROVADA', acao_recuperacao: 'REVERTIDA' },
        motivo_ou_contexto: 'Reversão automática de cotação presa em EM_CONVERSAO sem venda criada.',
        origem_sessao_id: sessaoId
      });
    }

    idsRecuperadas.push(cot.id);
  });

  return {
    total_recuperadas: idsRecuperadas.length,
    ids_cotacoes_recuperadas: idsRecuperadas
  };
}

/**
 * ============================================================================
 * 5. VENDAS INTERMEDIADAS & CONCILIAÇÃO COM FORNECEDORES
 * ============================================================================
 */
function recalcularSaldosVendaIntermediada_(ss, idVenda, agora) {
  const venda = buscarPorIdAba_(ss, 'VENDAS_INTERMEDIADAS', idVenda);
  if (!venda || ehExcluidoLogico_(venda.excluido_logico)) return null;

  const lancamentos = lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS').filter(function (l) {
    return l.id_origem === idVenda && l.status !== 'CANCELADO';
  });

  let recebidoCents = 0;
  let pagoFornCents = 0;
  lancamentos.forEach(function (l) {
    const valCents = Math.round(Number(l.valor_realizado || 0) * 100);
    if (l.tipo_movimento === 'RECEITA') recebidoCents += valCents;
    if (l.tipo_movimento === 'DESPESA' && l.origem_tipo === 'REPASSE_FORNECEDOR') pagoFornCents += valCents;
  });

  const vendaLiqCents = Math.round(Number(venda.valor_venda_liquido || 0) * 100);
  const custoFornCents = Math.round(Number(venda.custo_fornecedor || 0) * 100);
  const saldoReceberCents = Math.max(0, vendaLiqCents - recebidoCents);
  const saldoPagarCents = Math.max(0, custoFornCents - pagoFornCents);

  let novoStatus = venda.status;
  if (venda.status !== 'CANCELADA' && venda.status !== 'CONCLUIDA' && venda.status !== 'EMBARCADA') {
    if (saldoReceberCents === 0 && vendaLiqCents > 0) novoStatus = 'QUITADA';
    else if (recebidoCents > 0) novoStatus = 'EM_PAGAMENTO';
    else if (venda.status === 'QUITADA' || venda.status === 'EM_PAGAMENTO') novoStatus = 'CONFIRMADA';
  }

  atualizarCamposLinhaAba_(ss, 'VENDAS_INTERMEDIADAS', venda._linha, {
    valor_recebido: deCentavos_(recebidoCents),
    saldo_receber_cliente: deCentavos_(saldoReceberCents),
    valor_pago_fornecedor: deCentavos_(pagoFornCents),
    saldo_pagar_fornecedor: deCentavos_(saldoPagarCents),
    status: novoStatus,
    atualizado_em: agora || agoraIso_()
  });

  return limparCamposLinha_(buscarPorIdAba_(ss, 'VENDAS_INTERMEDIADAS', idVenda));
}

function listarVendasIntermediadas_(ss, ctx) {
  exigirPermissao_(ctx, 'vendas:ler');
  const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
  const vendas = lerRegistrosAbaSeguro_(ss, 'VENDAS_INTERMEDIADAS');
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));
  const fornecedoresMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));
  const paxLista = lerRegistrosAbaSeguro_(ss, 'VENDA_PASSAGEIROS');

  return vendas.map(function (v) {
    const out = limparCamposLinha_(v);
    const cli = clientesMap[v.id_cliente_comprador];
    const forn = fornecedoresMap[v.id_fornecedor_operadora];
    out.comprador_nome = cli ? cli.nome_completo : '';
    out.comprador_whatsapp = cli ? cli.telefone_whatsapp : '';
    out.fornecedor_nome = forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '';
    out.passageiros = paxLista.filter(function (px) { return px.id_venda === v.id; }).map(limparCamposLinha_);
    if (!podeFinanceiro) {
      delete out.custo_fornecedor;
      delete out.comissao_agencia_valor;
      delete out.margem_percentual;
      delete out.valor_pago_fornecedor;
      delete out.saldo_pagar_fornecedor;
      delete out.valor_recebido;
      delete out.saldo_receber_cliente;
    }
    return out;
  });
}

function detalharVendaIntermediada_(ss, ctx, idVenda) {
  exigirPermissao_(ctx, 'vendas:ler');
  validarObrigatorio_(idVenda, 'id_venda');
  const podeFinanceiro = usuarioPodeVerFinanceiro_(ctx);
  const lista = listarVendasIntermediadas_(ss, ctx);
  const venda = lista.find(function (v) { return v.id === idVenda; });
  if (!venda) throw new Error('NAO_ENCONTRADO: Venda intermediada não encontrada.');
  const lancamentos = podeFinanceiro
    ? lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS')
        .filter(function (l) { return l.id_origem === idVenda; })
        .map(limparCamposLinha_)
    : [];
  return {
    venda: venda,
    lancamentos: lancamentos
  };
}

function criarVendaIntermediada_(ss, ctx, payload, permitirCustoInterno) {
  exigirPermissao_(ctx, 'vendas:escrever');
  validarObrigatorio_(payload.id_cliente_comprador, 'id_cliente_comprador');
  validarObrigatorio_(payload.titulo_pacote, 'titulo_pacote');
  validarObrigatorio_(payload.destino, 'destino');

  return executarComLock_(function () {
    const agora = agoraIso_();
    const podeFinanceiro = Boolean(permitirCustoInterno) || usuarioPodeVerFinanceiro_(ctx);
    const existentes = lerRegistrosAbaSeguro_(ss, 'VENDAS_INTERMEDIADAS');
    const chaveIdemp = payload.chave_idempotencia ? String(payload.chave_idempotencia).trim() : '';

    const cliComprador = buscarPorIdAba_(ss, 'CLIENTES', payload.id_cliente_comprador);
    if (!cliComprador || ehExcluidoLogico_(cliComprador.excluido_logico)) {
      throw new Error('FK_INEXISTENTE: Cliente comprador não encontrado.');
    }

    let prodRef = null;
    if (payload.id_produto) {
      prodRef = buscarPorIdAba_(ss, 'PRODUTOS_PACOTES', payload.id_produto);
      if (!prodRef || ehExcluidoLogico_(prodRef.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Produto/pacote informado não encontrado.');
      }
    }
    if (payload.id_fornecedor_operadora) {
      const fornRef = buscarPorIdAba_(ss, 'FORNECEDORES', payload.id_fornecedor_operadora);
      if (!fornRef || ehExcluidoLogico_(fornRef.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Fornecedor/operadora informado não encontrado.');
      }
    }

    let cotacaoOrigem = null;
    if (payload.id_cotacao_origem) {
      cotacaoOrigem = buscarPorIdAba_(ss, 'COTACOES', payload.id_cotacao_origem);
      if (!cotacaoOrigem || ehExcluidoLogico_(cotacaoOrigem.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Cotação de origem não encontrada.');
      }
      if (cotacaoOrigem.id_cliente !== payload.id_cliente_comprador) {
        throw new Error('REGRA_NEGOCIO: Cotação de origem pertence a outro cliente.');
      }
    }

    const paxInformados = Array.isArray(payload.passageiros_ids)
      ? payload.passageiros_ids.filter(function (pid) { return Boolean(String(pid || '').trim()); })
      : [];
    const qtdPaxDefault = paxInformados.length > 0 ? paxInformados.length : (cotacaoOrigem ? Number(cotacaoOrigem.qtd_passageiros || 1) : 1);
    const qtdPax = validarInteiroEstrito_(
      payload.qtd_passageiros !== undefined ? payload.qtd_passageiros : qtdPaxDefault,
      'qtd_passageiros',
      1
    );

    if (paxInformados.length > 0) {
      const vistosPaxCheck = {};
      paxInformados.forEach(function (pid) {
        const cPax = buscarPorIdAba_(ss, 'CLIENTES', pid);
        const pPax = (!cPax || ehExcluidoLogico_(cPax.excluido_logico)) ? buscarPorIdAba_(ss, 'PASSAGEIROS', pid) : null;
        if ((!cPax || ehExcluidoLogico_(cPax.excluido_logico)) && (!pPax || ehExcluidoLogico_(pPax.excluido_logico))) {
          throw new Error('NAO_ENCONTRADO: Passageiro informado na venda não encontrado (' + pid + ').');
        }
        const resolvedKey = (cPax && !ehExcluidoLogico_(cPax.excluido_logico))
          ? ('CLI:' + cPax.id)
          : (pPax.id_cliente_pessoa ? ('CLI:' + pPax.id_cliente_pessoa) : ('PAX:' + pPax.id));
        vistosPaxCheck[resolvedKey] = true;
      });
      if (Object.keys(vistosPaxCheck).length > qtdPax) {
        throw new Error('VALIDACAO: Quantidade de passageiros vinculados excede qtd_passageiros da venda (' + qtdPax + ').');
      }
    }

    const brutoCents = paraCentavos_(payload.valor_venda_bruto || 0, 'valor_venda_bruto', false, false);
    const descCents = paraCentavos_(payload.desconto_valor || 0, 'desconto_valor', true, false);
    if (descCents > brutoCents) {
      throw new Error('VALIDACAO: Desconto não pode ser maior que valor_venda_bruto.');
    }
    const liqCents = Math.max(0, brutoCents - descCents);

    let custoCalculadoBackend = 0;
    if (permitirCustoInterno) {
      custoCalculadoBackend = Number(payload.custo_fornecedor || 0);
    } else if (cotacaoOrigem) {
      const idOpCot = payload.id_opcao || cotacaoOrigem.id_opcao_escolhida;
      const opCot = idOpCot
        ? buscarPorIdAba_(ss, 'COTACAO_OPCOES', idOpCot)
        : lerRegistrosAbaSeguro_(ss, 'COTACAO_OPCOES').find(function (o) {
            return o.id_cotacao === cotacaoOrigem.id && o.selecionada;
          });
      if (opCot && opCot.id_cotacao === cotacaoOrigem.id && !ehExcluidoLogico_(opCot.excluido_logico)) {
        custoCalculadoBackend = roundMoeda_(Number(opCot.custo_fornecedor || 0) + Number(opCot.taxa_adicional || 0));
      } else if (prodRef) {
        custoCalculadoBackend = roundMoeda_(Number(prodRef.custo_referencia_fornecedor || 0) * qtdPax);
      }
    } else if (!podeFinanceiro || payload.custo_fornecedor === undefined) {
      if (prodRef) {
        const tarifaMatch = lerRegistrosAbaSeguro_(ss, 'PRODUTO_FORNECEDORES').find(function (t) {
          return t.id_produto === prodRef.id && (!payload.id_fornecedor_operadora || t.id_fornecedor === payload.id_fornecedor_operadora);
        });
        const unitCost = tarifaMatch ? Number(tarifaMatch.custo_neto || 0) : Number(prodRef.custo_referencia_fornecedor || 0);
        custoCalculadoBackend = roundMoeda_(unitCost * qtdPax);
      } else {
        custoCalculadoBackend = 0;
      }
    } else {
      custoCalculadoBackend = Number(payload.custo_fornecedor || 0);
    }

    const custoCents = paraCentavos_(custoCalculadoBackend, 'custo_fornecedor', true, false);
    const comissaoCents = liqCents - custoCents;
    const margem = liqCents > 0 ? roundMoeda_(deCentavos_(comissaoCents) / deCentavos_(liqCents)) : 0;

    const vendaDup = existentes.find(function (v) {
      return (chaveIdemp && v.chave_idempotencia === chaveIdemp) ||
        (payload.id_cotacao_origem && v.id_cotacao_origem === payload.id_cotacao_origem);
    });
    if (vendaDup) {
      const compativel = vendaDup.id_cliente_comprador === payload.id_cliente_comprador &&
        Math.round(Number(vendaDup.valor_venda_bruto || 0) * 100) === brutoCents &&
        Math.round(Number(vendaDup.desconto_valor || 0) * 100) === descCents;
      if (!compativel) {
        throw new Error('DUPLICIDADE: Já existe venda intermediada com os mesmos parâmetros de idempotência/cotação e valores divergentes.');
      }
      garantirLancamentosEPassageirosVenda_(ss, ctx, vendaDup, payload, agora);
      SpreadsheetApp.flush();
      return Object.assign(detalharVendaIntermediada_(ss, ctx, vendaDup.id), { idempotente: true });
    }

    const id = novoUuid_();
    const codigo = payload.codigo_venda || gerarCodigoSequencialPrefixo_(existentes, 'codigo_venda', 'VND');

    const novo = {
      id: id,
      codigo_venda: codigo,
      id_cliente_comprador: payload.id_cliente_comprador,
      id_fornecedor_operadora: payload.id_fornecedor_operadora || '',
      id_produto: payload.id_produto || '',
      id_cotacao_origem: payload.id_cotacao_origem || '',
      id_lead_origem: payload.id_lead_origem || '',
      titulo_pacote: String(payload.titulo_pacote).trim(),
      destino: String(payload.destino).trim(),
      data_ida: payload.data_ida || '',
      data_volta: payload.data_volta || '',
      localizador_fornecedor: payload.localizador_fornecedor || '',
      qtd_passageiros: qtdPax,
      valor_venda_bruto: deCentavos_(brutoCents),
      desconto_valor: deCentavos_(descCents),
      valor_venda_liquido: deCentavos_(liqCents),
      custo_fornecedor: deCentavos_(custoCents),
      comissao_agencia_valor: deCentavos_(comissaoCents),
      margem_percentual: margem,
      forma_recebimento_padrao: payload.forma_recebimento_padrao || 'PIX',
      valor_recebido: 0,
      saldo_receber_cliente: deCentavos_(liqCents),
      valor_pago_fornecedor: 0,
      saldo_pagar_fornecedor: deCentavos_(custoCents),
      observacoes: payload.observacoes || '',
      status: payload.status || 'CONFIRMADA',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false,
      chave_idempotencia: chaveIdemp
    };

    inserirRegistroAba_(ss, 'VENDAS_INTERMEDIADAS', novo);
    _notificarEtapaConversaoCotacao_('APOS_INSERIR_VENDA', {
      id_venda: id,
      id_cotacao: payload.id_cotacao_origem || ''
    });

    garantirLancamentosEPassageirosVenda_(ss, ctx, novo, payload, agora);

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'VENDAS_INTERMEDIADAS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['codigo_venda', 'valor_venda_liquido', 'custo_fornecedor', 'comissao_agencia_valor'],
      valor_anterior: {},
      valor_novo: {
        codigo_venda: codigo,
        valor_venda_liquido: novo.valor_venda_liquido,
        custo_fornecedor: novo.custo_fornecedor,
        comissao_agencia_valor: novo.comissao_agencia_valor
      },
      motivo_ou_contexto: 'Registro de venda intermediada de pacote/serviço.',
      origem_sessao_id: ctx.sessao.id
    });

    SpreadsheetApp.flush();
    return detalharVendaIntermediada_(ss, ctx, id);
  });
}

function atualizarStatusVendaIntermediada_(ss, ctx, payload) {
  exigirPermissao_(ctx, payload.novo_status === 'CANCELADA' ? 'vendas:cancelar' : 'vendas:escrever');
  validarObrigatorio_(payload.id_venda, 'id_venda');
  validarObrigatorio_(payload.novo_status, 'novo_status');

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'VENDAS_INTERMEDIADAS', payload.id_venda);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Venda não encontrada.');
    const agora = agoraIso_();
    atualizarCamposLinhaAba_(ss, 'VENDAS_INTERMEDIADAS', atual._linha, {
      status: payload.novo_status,
      localizador_fornecedor: payload.localizador_fornecedor !== undefined ? payload.localizador_fornecedor : atual.localizador_fornecedor,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });
    if (payload.novo_status === 'CANCELADA') {
      lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS').filter(function (l) {
        return l.id_origem === atual.id && l.status === 'PENDENTE';
      }).forEach(function (l) {
        atualizarCamposLinhaAba_(ss, 'LANCAMENTOS_FINANCEIROS', l._linha, { status: 'CANCELADO', atualizado_em: agora });
      });
    }
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'VENDAS_INTERMEDIADAS',
      id_registro: atual.id,
      acao: payload.novo_status === 'CANCELADA' ? 'CANCEL' : 'UPDATE',
      campos_alterados: ['status'],
      valor_anterior: { status: atual.status },
      valor_novo: { status: payload.novo_status },
      motivo_ou_contexto: payload.motivo || 'Atualização de status da venda intermediada.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return detalharVendaIntermediada_(ss, ctx, atual.id);
  });
}

/**
 * ============================================================================
 * 6. FINANCEIRO CONSOLIDADO & LANÇAMENTOS GERAIS
 * ============================================================================
 */
function listarLancamentosFinanceiros_(ss, ctx, filtros) {
  exigirPermissao_(ctx, 'financeiro:ler');
  const f = filtros || {};
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));
  const fornecedoresMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));

  return lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS')
    .filter(function (l) {
      if (f.tipo_movimento && l.tipo_movimento !== f.tipo_movimento) return false;
      if (f.status && l.status !== f.status) return false;
      if (f.id_origem && l.id_origem !== f.id_origem) return false;
      return true;
    })
    .map(function (l) {
      const out = limparCamposLinha_(l);
      const cli = clientesMap[l.id_cliente];
      const forn = fornecedoresMap[l.id_fornecedor];
      out.cliente_nome = cli ? cli.nome_completo : '';
      out.fornecedor_nome = forn ? (forn.nome_fantasia || forn.razao_social_ou_nome) : '';
      out.data_vencimento = normalizarDataIsoCurtaLocal_(l.data_vencimento);
      out.data_competencia = normalizarDataIsoCurtaLocal_(l.data_competencia);
      out.data_liquidacao = normalizarDataIsoCurtaLocal_(l.data_liquidacao);
      return out;
    });
}

function salvarLancamentoFinanceiro_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(payload.tipo_movimento, 'tipo_movimento');
  validarObrigatorio_(payload.descricao, 'descricao');

  return executarComLock_(function () {
    const agora = agoraIso_();
    const prevCents = paraCentavos_(payload.valor_previsto || 0, 'valor_previsto', false, false);
    const realCents = paraCentavos_(payload.valor_realizado || 0, 'valor_realizado', true, false);
    const statusCalc = payload.status || (realCents >= prevCents ? 'LIQUIDADO' : (realCents > 0 ? 'PARCIAL' : 'PENDENTE'));
    const hojeIso = normalizarDataIsoCurtaLocal_(new Date());

    if (payload.id) {
      const atual = buscarPorIdAba_(ss, 'LANCAMENTOS_FINANCEIROS', payload.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Lançamento não encontrado.');
      atualizarCamposLinhaAba_(ss, 'LANCAMENTOS_FINANCEIROS', atual._linha, {
        categoria: payload.categoria || atual.categoria,
        descricao: String(payload.descricao).trim(),
        forma_pagamento: payload.forma_pagamento || atual.forma_pagamento,
        data_vencimento: payload.data_vencimento || atual.data_vencimento,
        data_liquidacao: statusCalc === 'LIQUIDADO' ? (payload.data_liquidacao || hojeIso) : '',
        valor_previsto: deCentavos_(prevCents),
        valor_realizado: deCentavos_(realCents),
        status: statusCalc,
        observacoes: payload.observacoes !== undefined ? payload.observacoes : atual.observacoes,
        atualizado_em: agora,
        atualizado_por: ctx.usuario.id
      });
      if (atual.id_origem && (atual.origem_tipo === 'VENDA_INTERMEDIADA' || atual.origem_tipo === 'REPASSE_FORNECEDOR')) {
        recalcularSaldosVendaIntermediada_(ss, atual.id_origem, agora);
      }
      SpreadsheetApp.flush();
      return limparCamposLinha_(buscarPorIdAba_(ss, 'LANCAMENTOS_FINANCEIROS', atual.id));
    }

    const id = novoUuid_();
    const novo = {
      id: id,
      tipo_movimento: payload.tipo_movimento,
      origem_tipo: payload.origem_tipo || 'AVULSO_AGENCIA',
      id_origem: payload.id_origem || '',
      id_cliente: payload.id_cliente || '',
      id_fornecedor: payload.id_fornecedor || '',
      categoria: payload.categoria || 'Administrativo',
      descricao: String(payload.descricao).trim(),
      forma_pagamento: payload.forma_pagamento || 'PIX',
      data_vencimento: payload.data_vencimento || hojeIso,
      data_competencia: payload.data_competencia || hojeIso,
      data_liquidacao: statusCalc === 'LIQUIDADO' ? (payload.data_liquidacao || hojeIso) : '',
      valor_previsto: deCentavos_(prevCents),
      valor_realizado: deCentavos_(realCents),
      status: statusCalc,
      comprovante_referencia: payload.comprovante_referencia || '',
      observacoes: payload.observacoes || '',
      criado_em: agora,
      atualizado_em: agora,
      criado_por: ctx.usuario.id,
      atualizado_por: ctx.usuario.id,
      excluido_logico: false
    };
    inserirRegistroAba_(ss, 'LANCAMENTOS_FINANCEIROS', novo);
    if (novo.id_origem && (novo.origem_tipo === 'VENDA_INTERMEDIADA' || novo.origem_tipo === 'REPASSE_FORNECEDOR')) {
      recalcularSaldosVendaIntermediada_(ss, novo.id_origem, agora);
    }
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'LANCAMENTOS_FINANCEIROS',
      id_registro: id,
      acao: 'CREATE',
      campos_alterados: ['tipo_movimento', 'valor_previsto', 'status'],
      valor_anterior: {},
      valor_novo: { tipo_movimento: novo.tipo_movimento, valor_previsto: novo.valor_previsto, status: novo.status },
      motivo_ou_contexto: 'Lançamento financeiro registrado.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return novo;
  });
}

function liquidarLancamentoFinanceiro_(ss, ctx, payload) {
  exigirPermissao_(ctx, 'financeiro:escrever');
  validarObrigatorio_(payload.id_lancamento, 'id_lancamento');

  return executarComLock_(function () {
    const atual = buscarPorIdAba_(ss, 'LANCAMENTOS_FINANCEIROS', payload.id_lancamento);
    if (!atual || ehExcluidoLogico_(atual.excluido_logico)) throw new Error('NAO_ENCONTRADO: Lançamento inexistente.');
    const agora = agoraIso_();
    const hojeIso = normalizarDataIsoCurtaLocal_(new Date());
    const prevCents = Math.round(Number(atual.valor_previsto || 0) * 100);
    const valNovoCents = payload.valor_pago !== undefined
      ? Math.min(prevCents, Math.round(Number(atual.valor_realizado || 0) * 100) + paraCentavos_(payload.valor_pago, 'valor_pago', false, false))
      : prevCents;
    const novoStatus = valNovoCents >= prevCents ? 'LIQUIDADO' : 'PARCIAL';

    atualizarCamposLinhaAba_(ss, 'LANCAMENTOS_FINANCEIROS', atual._linha, {
      valor_realizado: deCentavos_(valNovoCents),
      status: novoStatus,
      forma_pagamento: payload.forma_pagamento || atual.forma_pagamento,
      data_liquidacao: novoStatus === 'LIQUIDADO' ? (payload.data_liquidacao || hojeIso) : atual.data_liquidacao,
      comprovante_referencia: payload.comprovante_referencia !== undefined ? payload.comprovante_referencia : atual.comprovante_referencia,
      atualizado_em: agora,
      atualizado_por: ctx.usuario.id
    });

    if (atual.id_origem && (atual.origem_tipo === 'VENDA_INTERMEDIADA' || atual.origem_tipo === 'REPASSE_FORNECEDOR')) {
      recalcularSaldosVendaIntermediada_(ss, atual.id_origem, agora);
    }

    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'LANCAMENTOS_FINANCEIROS',
      id_registro: atual.id,
      acao: 'UPDATE',
      campos_alterados: ['valor_realizado', 'status'],
      valor_anterior: { valor_realizado: atual.valor_realizado, status: atual.status },
      valor_novo: { valor_realizado: deCentavos_(valNovoCents), status: novoStatus },
      motivo_ou_contexto: 'Baixa/liquidação de título financeiro.',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return limparCamposLinha_(buscarPorIdAba_(ss, 'LANCAMENTOS_FINANCEIROS', atual.id));
  });
}

function obterVisaoGeralFinanceiro_(ss, ctx) {
  exigirPermissao_(ctx, 'financeiro:ler');
  const excursoes = lerRegistrosAbaSeguro_(ss, 'EXCURSOES');
  const clientesMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'CLIENTES'));
  const fornecedoresMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'FORNECEDORES'));

  let excReceitaContratadaCents = 0;
  let excRecebidoLiquidoCents = 0;
  let excReceberCents = 0;
  let excDespesasIncorridasCents = 0;
  let excDespesasPagasCents = 0;
  let excDespesasPendentesCents = 0;
  let excResultadoProjetadoCents = 0;

  const porExcursao = excursoes.map(function (exc) {
    const p = calcularPainelFinanceiroExcursaoLive_(ss, exc.id);
    excReceitaContratadaCents += Math.round(p.receita_contratada_confirmada * 100);
    excRecebidoLiquidoCents += Math.round(p.receita_liquida_estornos * 100);
    excReceberCents += Math.round(p.total_a_receber_clientes * 100);
    excDespesasIncorridasCents += Math.round(p.despesas_incorridas * 100);
    excDespesasPagasCents += Math.round(p.despesas_pagas * 100);
    excDespesasPendentesCents += Math.round(p.despesas_pendentes * 100);
    excResultadoProjetadoCents += Math.round(p.resultado_projetado * 100);
    return {
      id_excursao: exc.id,
      codigo_excursao: exc.codigo_excursao,
      titulo: exc.titulo,
      data_saida: normalizarDataIsoCurtaLocal_(exc.data_saida),
      status: exc.status,
      receita_contratada: p.receita_contratada_confirmada,
      recebido_liquido: p.receita_liquida_estornos,
      a_receber: p.total_a_receber_clientes,
      despesas_incorridas: p.despesas_incorridas,
      despesas_pagas: p.despesas_pagas,
      despesas_pendentes: p.despesas_pendentes,
      resultado_projetado: p.resultado_projetado
    };
  });

  const vendas = listarVendasIntermediadas_(ss, ctx).filter(function (v) { return v.status !== 'CANCELADA'; });
  let vndBrutoCents = 0;
  let vndLiquidoCents = 0;
  let vndCustoFornCents = 0;
  let vndComissaoCents = 0;
  let vndRecebidoCents = 0;
  let vndReceberCents = 0;
  let vndPagoFornCents = 0;
  let vndPagarFornCents = 0;

  vendas.forEach(function (v) {
    vndBrutoCents += Math.round(Number(v.valor_venda_bruto || 0) * 100);
    vndLiquidoCents += Math.round(Number(v.valor_venda_liquido || 0) * 100);
    vndCustoFornCents += Math.round(Number(v.custo_fornecedor || 0) * 100);
    vndComissaoCents += Math.round(Number(v.comissao_agencia_valor || 0) * 100);
    vndRecebidoCents += Math.round(Number(v.valor_recebido || 0) * 100);
    vndReceberCents += Math.round(Number(v.saldo_receber_cliente || 0) * 100);
    vndPagoFornCents += Math.round(Number(v.valor_pago_fornecedor || 0) * 100);
    vndPagarFornCents += Math.round(Number(v.saldo_pagar_fornecedor || 0) * 100);
  });

  const lancamentos = listarLancamentosFinanceiros_(ss, ctx, {});
  let avulsoRecebidoCents = 0;
  let avulsoReceberCents = 0;
  let avulsoPagoCents = 0;
  let avulsoPagarCents = 0;

  lancamentos.forEach(function (l) {
    if (l.status === 'CANCELADO') return;
    const prevCents = Math.round(Number(l.valor_previsto || 0) * 100);
    const realCents = Math.round(Number(l.valor_realizado || 0) * 100);
    const pendCents = Math.max(0, prevCents - realCents);
    if (l.origem_tipo === 'AVULSO_AGENCIA') {
      if (l.tipo_movimento === 'RECEITA') {
        avulsoRecebidoCents += realCents;
        avulsoReceberCents += pendCents;
      } else {
        avulsoPagoCents += realCents;
        avulsoPagarCents += pendCents;
      }
    }
  });

  // Parcelas e Despesas de Excursões em aberto para visão unificada de Contas a Receber / Pagar
  const reservasMap = mapearPorId_(lerRegistrosAbaSeguro_(ss, 'RESERVAS'));
  const excursoesMap = mapearPorId_(excursoes);
  const parcelas = lerRegistrosAbaSeguro_(ss, 'PARCELAS').filter(function (pc) {
    const res = reservasMap[pc.id_reserva];
    return res && res.status !== 'CANCELADA' && res.status !== 'EXPIRADA' &&
      pc.status !== 'CANCELADA' && pc.status !== 'RENEGOCIADA' && pc.status !== 'QUITADA' &&
      pc.situacao_cobranca !== 'QUITADA' && pc.situacao_cobranca !== 'CANCELADA';
  }).map(function (pc) {
    const res = reservasMap[pc.id_reserva] || {};
    const exc = excursoesMap[res.id_excursao] || {};
    const cli = clientesMap[res.id_cliente] || {};
    const valorPrev = Number(pc.valor_previsto || 0);
    const valorAloc = Number(pc.valor_pago_alocado || 0);
    const saldoParcela = pc.saldo_parcela !== '' && pc.saldo_parcela !== undefined
      ? Number(pc.saldo_parcela)
      : Math.max(0, roundMoeda_(valorPrev - valorAloc));
    return {
      id: pc.id,
      origem: 'EXCURSAO_PARCELA',
      id_reserva: pc.id_reserva,
      codigo_referencia: res.codigo_reserva || '',
      titulo: (exc.titulo || 'Excursão') + ' · Parcela ' + (pc.numero_parcela || ''),
      pessoa_nome: cli.nome_completo || '',
      data_vencimento: normalizarDataIsoCurtaLocal_(pc.data_vencimento),
      valor_previsto: valorPrev,
      valor_pago: valorAloc,
      saldo_parcela: saldoParcela,
      status: pc.situacao_cobranca || pc.status
    };
  });

  const despesasExcursao = lerRegistrosAbaSeguro_(ss, 'DESPESAS').filter(function (d) {
    return d.status !== 'CANCELADA' && d.status !== 'QUITADA' && d.situacao_pagamento !== 'QUITADA';
  }).map(function (d) {
    const exc = excursoesMap[d.id_excursao] || {};
    const forn = fornecedoresMap[d.id_fornecedor] || {};
    const valorObrig = Number(d.valor_obrigacao || 0);
    const valorPagoAcum = Number(d.valor_pago_acumulado || 0);
    const saldoAPagar = d.saldo_a_pagar !== '' && d.saldo_a_pagar !== undefined
      ? Number(d.saldo_a_pagar)
      : Math.max(0, roundMoeda_(valorObrig - valorPagoAcum));
    return {
      id: d.id,
      origem: 'EXCURSAO_DESPESA',
      id_excursao: d.id_excursao,
      titulo: (exc.titulo || 'Excursão') + ' · ' + d.descricao,
      fornecedor_nome: forn.nome_fantasia || forn.razao_social_ou_nome || d.fornecedor_avulso_nome || '',
      categoria: d.categoria,
      data_vencimento: normalizarDataIsoCurtaLocal_(d.data_vencimento),
      valor_obrigacao: valorObrig,
      valor_pago_acumulado: valorPagoAcum,
      saldo_a_pagar: saldoAPagar,
      status: d.situacao_pagamento || d.status
    };
  });

  const totalRecebidoGeral = deCentavos_(excRecebidoLiquidoCents + vndRecebidoCents + avulsoRecebidoCents);
  const totalPagoGeral = deCentavos_(excDespesasPagasCents + vndPagoFornCents + avulsoPagoCents);

  return {
    consolidado: {
      recebido_total: totalRecebidoGeral,
      a_receber_total: deCentavos_(excReceberCents + vndReceberCents + avulsoReceberCents),
      pago_total: totalPagoGeral,
      a_pagar_total: deCentavos_(excDespesasPendentesCents + vndPagarFornCents + avulsoPagarCents),
      saldo_caixa_atual: roundMoeda_(totalRecebidoGeral - totalPagoGeral),
      resultado_combinado_projetado: deCentavos_(excResultadoProjetadoCents + vndComissaoCents + avulsoRecebidoCents - avulsoPagoCents)
    },
    excursoes_proprias: {
      receita_contratada: deCentavos_(excReceitaContratadaCents),
      recebido_liquido: deCentavos_(excRecebidoLiquidoCents),
      a_receber: deCentavos_(excReceberCents),
      despesas_incorridas: deCentavos_(excDespesasIncorridasCents),
      despesas_pagas: deCentavos_(excDespesasPagasCents),
      despesas_pendentes: deCentavos_(excDespesasPendentesCents),
      resultado_projetado: deCentavos_(excResultadoProjetadoCents),
      itens: porExcursao
    },
    vendas_intermediadas: {
      valor_bruto: deCentavos_(vndBrutoCents),
      valor_liquido: deCentavos_(vndLiquidoCents),
      custo_fornecedores: deCentavos_(vndCustoFornCents),
      comissao_agencia: deCentavos_(vndComissaoCents),
      margem_media_percentual: vndLiquidoCents > 0 ? roundMoeda_((deCentavos_(vndComissaoCents) / deCentavos_(vndLiquidoCents)) * 100) : 0,
      recebido_clientes: deCentavos_(vndRecebidoCents),
      a_receber_clientes: deCentavos_(vndReceberCents),
      pago_fornecedores: deCentavos_(vndPagoFornCents),
      a_pagar_fornecedores: deCentavos_(vndPagarFornCents)
    },
    lancamentos_gerais: lancamentos,
    parcelas_excursoes_abertas: parcelas,
    despesas_excursoes_abertas: despesasExcursao
  };
}

/**
 * ============================================================================
 * 7. PAINEL EXECUTIVO (VISÃO GERAL) & RELATÓRIOS GERENCIAIS
 * ============================================================================
 */
function obterResumoDashboard_(ss, ctx) {
  if (!ctx || !ctx.usuario || !ctx.usuario.id || !ctx.usuario.perfil || !Array.isArray(ctx.permissoes)) {
    throw new Error('ACESSO_NEGADO: Usuário autenticado ou permissões inválidas.');
  }
  if (ctx.usuario.status && ctx.usuario.status !== 'ATIVO') {
    throw new Error('ACESSO_NEGADO: Usuário inativo não possui permissão de acesso.');
  }

  const hoje = new Date();
  const hojeIso = normalizarDataIsoCurtaLocal_(hoje);

  const excursoes = lerRegistrosAbaSeguro_(ss, 'EXCURSOES');
  const reservas = lerRegistrosAbaSeguro_(ss, 'RESERVAS');
  const vendas = lerRegistrosAbaSeguro_(ss, 'VENDAS_INTERMEDIADAS');
  const leads = lerRegistrosAbaSeguro_(ss, 'CRM_LEADS');
  const tarefas = lerRegistrosAbaSeguro_(ss, 'CRM_TAREFAS');
  const cotacoes = lerRegistrosAbaSeguro_(ss, 'COTACOES');
  const parcelas = lerRegistrosAbaSeguro_(ss, 'PARCELAS');
  const despesas = lerRegistrosAbaSeguro_(ss, 'DESPESAS');
  const lancamentos = lerRegistrosAbaSeguro_(ss, 'LANCAMENTOS_FINANCEIROS');

  const excursoesAtivas = excursoes.filter(function (e) {
    return e.status !== 'CANCELADA' && e.status !== 'CONCLUIDA';
  });
  let totalCap = 0;
  let totalPax = 0;
  excursoesAtivas.forEach(function (e) {
    totalCap += Number(e.capacidade_legal_passageiros || 0);
    totalPax += Number(e.qtd_passageiros_totais_ativos || 0);
  });

  const reservasAtivas = reservas.filter(function (r) {
    return r.status !== 'CANCELADA' && r.status !== 'EXPIRADA';
  });
  const vendasAtivas = vendas.filter(function (v) {
    return v.status !== 'CANCELADA';
  });

  const podeFinanceiro = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:ler') !== -1;
  const podeAuditoria = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('auditoria:ler') !== -1;
  let recebidoTotal = null;
  let aReceberTotal = null;
  let aPagarTotal = null;
  let saldoProjetado = null;
  let comparativoFinanceiro = null;

  if (podeFinanceiro) {
    const fin = obterVisaoGeralFinanceiro_(ss, ctx);
    recebidoTotal = fin.consolidado.recebido_total;
    aReceberTotal = fin.consolidado.a_receber_total;
    aPagarTotal = fin.consolidado.a_pagar_total;
    saldoProjetado = fin.consolidado.resultado_combinado_projetado;
    comparativoFinanceiro = {
      excursoes_receita: fin.excursoes_proprias.receita_contratada,
      excursoes_recebido: fin.excursoes_proprias.recebido_liquido,
      excursoes_despesas: fin.excursoes_proprias.despesas_incorridas,
      excursoes_resultado: fin.excursoes_proprias.resultado_projetado,
      intermediadas_bruto: fin.vendas_intermediadas.valor_liquido,
      intermediadas_custo: fin.vendas_intermediadas.custo_fornecedores,
      intermediadas_comissao: fin.vendas_intermediadas.comissao_agencia,
      intermediadas_recebido: fin.vendas_intermediadas.recebido_clientes
    };
  }

  // Alertas operacionais reais (sem invenções)
  const alertas = [];
  const reservasPre = reservasAtivas.filter(function (r) {
    return r.status === 'PRE_RESERVA' || r.status === 'AGUARDANDO_SINAL';
  });
  if (reservasPre.length > 0) {
    alertas.push({
      id: 'pre-reservas',
      tipo: 'RESERVAS',
      severidade: 'media',
      titulo: reservasPre.length + ' pré-reserva(s) aguardando sinal/confirmação',
      destino_rota: '/vendas'
    });
  }

  const parcelasAtrasadas = parcelas.filter(function (pc) {
    return pc.situacao_cobranca === 'ATRASADA';
  });
  if (parcelasAtrasadas.length > 0 && podeFinanceiro) {
    alertas.push({
      id: 'parcelas-atrasadas',
      tipo: 'FINANCEIRO',
      severidade: 'alta',
      titulo: parcelasAtrasadas.length + ' parcela(s) de clientes em atraso',
      destino_rota: '/financeiro'
    });
  }

  const despesasAtrasadas = despesas.filter(function (d) {
    return d.status !== 'CANCELADA' && d.situacao_pagamento === 'ATRASADA';
  });
  const lancAtrasados = lancamentos.filter(function (l) {
    if (l.status === 'LIQUIDADO' || l.status === 'CANCELADO') return false;
    const venc = normalizarDataIsoCurtaLocal_(l.data_vencimento);
    return venc && venc < hojeIso;
  });
  if ((despesasAtrasadas.length > 0 || lancAtrasados.length > 0) && podeFinanceiro) {
    alertas.push({
      id: 'contas-vencidas',
      tipo: 'FINANCEIRO',
      severidade: 'alta',
      titulo: (despesasAtrasadas.length + lancAtrasados.length) + ' título(s) financeiros vencidos',
      destino_rota: '/financeiro'
    });
  }

  const tarefasPendentes = tarefas.filter(function (t) {
    return !ehExcluidoLogico_(t.concluida);
  });
  if (tarefasPendentes.length > 0) {
    alertas.push({
      id: 'tarefas-crm',
      tipo: 'CRM',
      severidade: 'media',
      titulo: tarefasPendentes.length + ' follow-up(s) pendente(s) no CRM',
      destino_rota: '/crm'
    });
  }

  const cotacoesAbertas = cotacoes.filter(function (c) {
    return c.status === 'RASCUNHO' || c.status === 'ENVIADA' || c.status === 'APROVADA';
  });
  if (cotacoesAbertas.length > 0) {
    alertas.push({
      id: 'cotacoes-abertas',
      tipo: 'COTACOES',
      severidade: 'baixa',
      titulo: cotacoesAbertas.length + ' cotação(ões) aguardando fechamento',
      destino_rota: '/cotacoes'
    });
  }

  // Atividades recentes reais a partir da trilha AUDITORIA (sem expor eventos financeiros a perfis sem financeiro:ler/auditoria:ler)
  const entidadesFinanceirasOcultas = {
    PAGAMENTOS: true,
    DESPESAS: true,
    ESTORNOS_PAGAMENTOS: true,
    ALOCACOES_PAGAMENTOS: true,
    PARCELAS: true,
    LANCAMENTOS_FINANCEIROS: true,
    CUSTOS_EXCURSAO: true,
    SIMULACOES_OCUPACAO: true
  };
  const atividades = lerRegistrosAbaSeguro_(ss, 'AUDITORIA')
    .filter(function (a) {
      if (podeFinanceiro || podeAuditoria) return true;
      return !entidadesFinanceirasOcultas[String(a.aba_entidade || '').toUpperCase()];
    })
    .slice(-10)
    .reverse()
    .map(function (a) {
      return {
        id: a.id,
        data_hora: a.data_hora,
        aba_entidade: a.aba_entidade,
        acao: a.acao,
        motivo: a.motivo_ou_contexto
      };
    });

  const leadsAtivos = leads.filter(function (l) {
    return l.etapa_funil !== 'FECHADO_GANHO' && l.etapa_funil !== 'FECHADO_PERDIDO';
  });

  return {
    kpis: {
      excursoes_ativas: excursoesAtivas.length,
      reservas_ativas: reservasAtivas.length,
      vendas_intermediadas: vendasAtivas.length,
      passageiros_ativos: totalPax,
      ocupacao_media: totalCap > 0 ? Math.round((totalPax / totalCap) * 100) : 0,
      leads_ativos: leadsAtivos.length,
      cotacoes_abertas: cotacoesAbertas.length,
      valores_recebidos: recebidoTotal,
      valores_a_receber: aReceberTotal,
      valores_a_pagar: aPagarTotal,
      resultado_projetado: saldoProjetado
    },
    comparativo_financeiro: comparativoFinanceiro,
    alertas_operacionais: alertas,
    atividades_recentes: atividades
  };
}

function gerarRelatorioConsolidado_(ss, ctx, filtros) {
  const perms = Array.isArray(ctx && ctx.permissoes) ? ctx.permissoes : [];
  const isAll = perms.indexOf('*') !== -1;
  const podeFinanceiro = isAll || perms.indexOf('financeiro:ler') !== -1;
  const podeExcursoes = isAll || podeFinanceiro || perms.indexOf('excursoes:ler') !== -1;
  const podeVendas = isAll || podeFinanceiro || perms.indexOf('vendas:ler') !== -1;
  const podeCrm = isAll || podeFinanceiro || perms.indexOf('crm:ler') !== -1 || perms.indexOf('cotacoes:ler') !== -1;
  const podeRel = isAll || podeFinanceiro || podeExcursoes || podeVendas || podeCrm ||
    perms.indexOf('reservas:ler') !== -1 || perms.indexOf('simulacoes:ler') !== -1 || perms.indexOf('auditoria:ler') !== -1;
  if (!podeRel) throw new Error('ACESSO_NEGADO: Sem permissão para gerar relatórios.');

  const f = filtros || {};
  const ini = f.data_inicio || '';
  const fim = f.data_fim || '';
  function noPeriodo(dataStr) {
    const d = normalizarDataIsoCurtaLocal_(dataStr);
    if (!d) return !ini && !fim;
    if (ini && d < ini) return false;
    if (fim && d > fim) return false;
    return true;
  }

  const excursoes = podeExcursoes
    ? lerRegistrosAbaSeguro_(ss, 'EXCURSOES').filter(function (e) { return noPeriodo(e.data_saida); })
    : [];
  const vendas = podeVendas
    ? listarVendasIntermediadas_(ss, ctx).filter(function (v) { return noPeriodo(v.data_ida || v.criado_em); })
    : [];
  const leads = podeCrm ? lerRegistrosAbaSeguro_(ss, 'CRM_LEADS') : [];
  const cotacoes = podeCrm ? lerRegistrosAbaSeguro_(ss, 'COTACOES') : [];

  const resumoExcursoes = excursoes.map(function (e) {
    const item = {
      id: e.id,
      codigo: e.codigo_excursao,
      titulo: e.titulo,
      destino: e.destino,
      data_saida: normalizarDataIsoCurtaLocal_(e.data_saida),
      ocupacao_pct: Number(e.taxa_ocupacao || 0),
      passageiros: Number(e.qtd_passageiros_totais_ativos || 0),
      capacidade: Number(e.capacidade_legal_passageiros || 0),
      status: e.status
    };
    if (podeFinanceiro) {
      const p = calcularPainelFinanceiroExcursaoLive_(ss, e.id);
      item.receita_contratada = p.receita_contratada_confirmada;
      item.despesas_incorridas = p.despesas_incorridas;
      item.resultado_projetado = p.resultado_projetado;
    }
    return item;
  });

  const porEtapaCrm = {};
  leads.forEach(function (l) {
    porEtapaCrm[l.etapa_funil] = (porEtapaCrm[l.etapa_funil] || 0) + 1;
  });

  let rankingClientes = [];
  let rankingFornecedores = [];

  if (podeFinanceiro) {
    const clientes = lerRegistrosAbaSeguro_(ss, 'CLIENTES');
    const fornecedores = lerRegistrosAbaSeguro_(ss, 'FORNECEDORES');

    const clientesTopMap = {};
    vendas.filter(function (v) { return v.status !== 'CANCELADA'; }).forEach(function (v) {
      clientesTopMap[v.id_cliente_comprador] = (clientesTopMap[v.id_cliente_comprador] || 0) + Number(v.valor_venda_liquido || 0);
    });
    lerRegistrosAbaSeguro_(ss, 'RESERVAS').filter(function (r) {
      return r.status !== 'CANCELADA' && r.status !== 'EXPIRADA' && noPeriodo(r.data_reserva || r.criado_em);
    }).forEach(function (r) {
      clientesTopMap[r.id_cliente] = (clientesTopMap[r.id_cliente] || 0) + Number(r.valor_total_liquido || 0);
    });

    const cliMap = mapearPorId_(clientes);
    rankingClientes = Object.keys(clientesTopMap).map(function (cid) {
      const c = cliMap[cid] || {};
      return {
        id_cliente: cid,
        nome: c.nome_completo || 'Cliente',
        valor_total: roundMoeda_(clientesTopMap[cid])
      };
    }).sort(function (a, b) { return b.valor_total - a.valor_total; }).slice(0, 10);

    const fornecedoresTotaisMap = {};
    vendas.filter(function (v) { return v.status !== 'CANCELADA' && v.id_fornecedor_operadora; }).forEach(function (v) {
      fornecedoresTotaisMap[v.id_fornecedor_operadora] = (fornecedoresTotaisMap[v.id_fornecedor_operadora] || 0) + Number(v.custo_fornecedor || 0);
    });
    lerRegistrosAbaSeguro_(ss, 'DESPESAS').filter(function (d) {
      return d.status !== 'CANCELADA' && d.id_fornecedor && noPeriodo(d.data_competencia || d.criado_em);
    }).forEach(function (d) {
      fornecedoresTotaisMap[d.id_fornecedor] = (fornecedoresTotaisMap[d.id_fornecedor] || 0) + Number(d.valor_obrigacao || 0);
    });
    const fornMap = mapearPorId_(fornecedores);
    rankingFornecedores = Object.keys(fornecedoresTotaisMap).map(function (fid) {
      const fn = fornMap[fid] || {};
      return {
        id_fornecedor: fid,
        nome: fn.nome_fantasia || fn.razao_social_ou_nome || 'Fornecedor',
        volume_compras: roundMoeda_(fornecedoresTotaisMap[fid])
      };
    }).sort(function (a, b) { return b.volume_compras - a.volume_compras; }).slice(0, 10);
  }

  return {
    pode_ver_financeiro: podeFinanceiro,
    periodo: { data_inicio: ini, data_fim: fim },
    excursoes: resumoExcursoes,
    vendas_intermediadas: vendas,
    funil_crm: {
      total_leads: leads.length,
      ganhos: porEtapaCrm.FECHADO_GANHO || 0,
      perdidos: porEtapaCrm.FECHADO_PERDIDO || 0,
      taxa_conversao_pct: leads.length > 0 ? Math.round(((porEtapaCrm.FECHADO_GANHO || 0) / leads.length) * 100) : 0,
      por_etapa: porEtapaCrm,
      total_cotacoes: cotacoes.length,
      cotacoes_convertidas: cotacoes.filter(function (c) { return c.status === 'CONVERTIDA'; }).length
    },
    ranking_clientes: rankingClientes,
    ranking_fornecedores: rankingFornecedores
  };
}
