/**
 * 06_RepoBase.gs
 * Camada de repositório centralizada sobre Google Sheets:
 * - Enforcement de unicidade (id e chaves de negócio/idempotência)
 * - Validação de chaves estrangeiras (FKs) contra registros ativos
 * - Proteção contra sobrescrita de colunas calculadas (fórmulas)
 * - Escrita em lote por segmentos contíguos para minimizar round-trips ao Sheets
 * - Neutralização automática contra formula injection em texto livre
 * - Conversão consistente de datas/horários e filtragem LGPD por perfil
 */

const REPO_META = {
  CONFIGURACOES: { unicos: ['chave'], fks: {} },
  USUARIOS: { unicos: ['username', 'email'], fks: {} },
  SESSOES: { unicos: [], fks: {} },
  FORNECEDORES: { unicos: [], fks: {} },
  VEICULOS: { unicos: [], fks: { id_fornecedor: 'FORNECEDORES' } },
  PONTOS_EMBARQUE: { unicos: [], fks: {} },
  CLIENTES: { unicos: [], fks: {} },
  PASSAGEIROS: { unicos: ['id_cliente_pessoa'], fks: { id_cliente_responsavel_padrao: 'CLIENTES', id_cliente_pessoa: 'CLIENTES' } },
  EXCURSOES: { unicos: ['codigo_excursao'], fks: { id_veiculo: 'VEICULOS' } },
  EXCURSAO_ROTEIRO: { unicos: [], fks: { id_excursao: 'EXCURSOES' } },
  EXCURSAO_SERVICOS: { unicos: [], fks: { id_excursao: 'EXCURSOES' } },
  EMBARQUES: { unicos: [], fks: { id_excursao: 'EXCURSOES', id_ponto_embarque: 'PONTOS_EMBARQUE' } },
  ASSENTOS: { unicos: [], fks: { id_excursao: 'EXCURSOES' } },
  RESERVAS: { unicos: ['codigo_reserva'], fks: { id_excursao: 'EXCURSOES', id_cliente: 'CLIENTES' } },
  RESERVA_PASSAGEIROS: {
    unicos: [],
    fks: {
      id_reserva: 'RESERVAS',
      id_excursao: 'EXCURSOES',
      id_passageiro: 'PASSAGEIROS',
      id_assento: 'ASSENTOS',
      id_embarque: 'EMBARQUES'
    }
  },
  LISTA_ESPERA: { unicos: [], fks: { id_excursao: 'EXCURSOES', id_cliente: 'CLIENTES' } },
  PARCELAS: { unicos: [], fks: { id_reserva: 'RESERVAS' } },
  PAGAMENTOS: { unicos: ['chave_idempotencia'], fks: { id_reserva: 'RESERVAS', id_cliente: 'CLIENTES' } },
  ESTORNOS_PAGAMENTOS: { unicos: ['chave_idempotencia'], fks: { id_pagamento: 'PAGAMENTOS', id_reserva: 'RESERVAS' } },
  ALOCACOES_PAGAMENTO: { unicos: [], fks: { id_pagamento: 'PAGAMENTOS', id_parcela: 'PARCELAS', id_reserva: 'RESERVAS', id_alocacao_origem: 'ALOCACOES_PAGAMENTO', id_estorno_pagamento: 'ESTORNOS_PAGAMENTOS' } },
  CUSTOS: { unicos: [], fks: { id_excursao: 'EXCURSOES', id_fornecedor: 'FORNECEDORES' } },
  DESPESAS: { unicos: [], fks: { id_excursao: 'EXCURSOES', id_fornecedor: 'FORNECEDORES', id_custo_planejado: 'CUSTOS' } },
  PAGAMENTOS_DESPESAS: { unicos: ['chave_idempotencia'], fks: { id_despesa: 'DESPESAS' } },
  SIMULACOES_OCUPACAO: { unicos: [], fks: { id_excursao: 'EXCURSOES' } },
  PRODUTOS_PACOTES: { unicos: ['codigo_produto'], fks: { id_fornecedor_principal: 'FORNECEDORES' } },
  PRODUTO_FORNECEDORES: { unicos: [], fks: { id_produto: 'PRODUTOS_PACOTES', id_fornecedor: 'FORNECEDORES' } },
  CRM_LEADS: { unicos: ['codigo_oportunidade'], fks: { id_cliente: 'CLIENTES', id_produto: 'PRODUTOS_PACOTES', id_excursao: 'EXCURSOES' } },
  CRM_INTERACOES: { unicos: [], fks: { id_lead: 'CRM_LEADS', id_cliente: 'CLIENTES' } },
  CRM_TAREFAS: { unicos: [], fks: { id_lead: 'CRM_LEADS', id_cliente: 'CLIENTES' } },
  COTACOES: { unicos: ['codigo_cotacao', 'chave_idempotencia_conversao'], fks: { id_cliente: 'CLIENTES', id_lead: 'CRM_LEADS' } },
  COTACAO_OPCOES: { unicos: [], fks: { id_cotacao: 'COTACOES', id_produto: 'PRODUTOS_PACOTES', id_fornecedor: 'FORNECEDORES' } },
  VENDAS_INTERMEDIADAS: { unicos: ['codigo_venda', 'chave_idempotencia'], fks: { id_cliente_comprador: 'CLIENTES', id_fornecedor_operadora: 'FORNECEDORES', id_produto: 'PRODUTOS_PACOTES', id_cotacao_origem: 'COTACOES', id_lead_origem: 'CRM_LEADS' } },
  VENDA_PASSAGEIROS: { unicos: [], fks: { id_venda: 'VENDAS_INTERMEDIADAS', id_cliente_pessoa: 'CLIENTES' } },
  LANCAMENTOS_FINANCEIROS: { unicos: [], fks: { id_cliente: 'CLIENTES', id_fornecedor: 'FORNECEDORES' } }
};

function ehExcluidoLogico_(val) {
  return val === true || val === 'TRUE' || val === 'true';
}

function lerRegistrosAba_(ss, nomeAba, incluirExcluidos) {
  const schema = obterSchemaAba_(nomeAba);
  const sh = ss.getSheetByName(nomeAba);
  const lastRow = sh.getLastRow();
  if (lastRow < 2) return [];

  const numCols = schema.cabecalhos.length;
  const matriz = sh.getRange(2, 1, lastRow - 1, numCols).getValues();
  const registros = [];

  for (var i = 0; i < matriz.length; i++) {
    const row = matriz[i];
    if (!row[0]) continue;
    const obj = { _linha: i + 2 };
    for (var c = 0; c < numCols; c++) {
      obj[schema.cabecalhos[c]] = row[c];
    }
    if (!incluirExcluidos && ehExcluidoLogico_(obj.excluido_logico)) {
      continue;
    }
    registros.push(obj);
  }
  return registros;
}

function lerRegistrosMultiAbas_(ss, nomesAbas, incluirExcluidos) {
  const resultado = {};
  nomesAbas.forEach(function (nome) {
    resultado[nome] = lerRegistrosAba_(ss, nome, Boolean(incluirExcluidos));
  });
  return resultado;
}

function buscarPorIdAba_(ss, nomeAba, id) {
  if (!id) return null;
  const lista = lerRegistrosAba_(ss, nomeAba, true);
  for (var i = 0; i < lista.length; i++) {
    if (lista[i].id === id) return lista[i];
  }
  return null;
}

function validarIntegridadeRegistroRepo_(ss, nomeAba, dados, ignorarId) {
  const meta = REPO_META[nomeAba];
  if (!meta) return;

  if (meta.fks) {
    Object.keys(meta.fks).forEach(function (campoFk) {
      const valFk = dados[campoFk];
      if (valFk === undefined || valFk === null || valFk === '') return;
      const abaAlvo = meta.fks[campoFk];
      const alvo = buscarPorIdAba_(ss, abaAlvo, valFk);
      if (!alvo || ehExcluidoLogico_(alvo.excluido_logico)) {
        throw new Error('FK_INEXISTENTE: Referência inválida em ' + nomeAba + '.' + campoFk + ' -> ' + abaAlvo + '(' + valFk + ')');
      }
    });
  }

  const todos = lerRegistrosAba_(ss, nomeAba, true);
  if (!ignorarId && dados.id) {
    const dupId = todos.find(function (r) { return r.id === dados.id; });
    if (dupId) {
      throw new Error('DUPLICIDADE: ID duplicado em ' + nomeAba + ' -> ' + dados.id);
    }
  }

  if (meta.unicos && meta.unicos.length > 0) {
    const existentes = todos.filter(function (r) { return !ehExcluidoLogico_(r.excluido_logico); });
    meta.unicos.forEach(function (campoUnico) {
      const val = dados[campoUnico];
      if (val === undefined || val === null || String(val).trim() === '') return;
      const norm = String(val).trim().toLowerCase();
      const dup = existentes.find(function (r) {
        return r.id !== ignorarId && String(r[campoUnico] || '').trim().toLowerCase() === norm;
      });
      if (dup) {
        throw new Error('DUPLICIDADE: Chave única "' + campoUnico + '" já existe em ' + nomeAba + '.');
      }
    });
  }
}

function prepararValorCelulaRepo_(schema, colNum, val) {
  if (val === undefined || val === null) return '';
  const fmt = schema.formatos && schema.formatos[colNum];
  if (fmt === 'DATETIME' || fmt === 'DATE') {
    return paraValorDataPlanilha_(val, fmt);
  }
  if (typeof val === 'string') {
    return neutralizarFormulaSheets_(val);
  }
  return val;
}

function inserirRegistroAba_(ss, nomeAba, registroObj) {
  const schema = obterSchemaAba_(nomeAba);
  validarObrigatorio_(registroObj.id, nomeAba + '.id');
  validarIntegridadeRegistroRepo_(ss, nomeAba, registroObj, null);

  const sh = ss.getSheetByName(nomeAba);
  const linhaDestino = sh.getLastRow() + 1;
  const numCols = schema.cabecalhos.length;

  const valores = schema.cabecalhos.map(function (colNome, idx) {
    const colNum = idx + 1;
    if (schema.formulas && schema.formulas[colNum]) {
      return '';
    }
    return prepararValorCelulaRepo_(schema, colNum, registroObj[colNome]);
  });

  sh.getRange(linhaDestino, 1, 1, numCols).setValues([valores]);
  aplicarFormulasLinha_(ss, nomeAba, linhaDestino);
  return linhaDestino;
}

function atualizarCamposLinhaAba_(ss, nomeAba, linha, mapaColunaValor) {
  const schema = obterSchemaAba_(nomeAba);
  const sh = ss.getSheetByName(nomeAba);
  const idAtual = sh.getRange(linha, 1).getValue();

  const colsAtualizadas = [];
  Object.keys(mapaColunaValor).forEach(function (campo) {
    const idx = schema.cabecalhos.indexOf(campo);
    if (idx === -1) {
      throw new Error('Campo inexistente em ' + nomeAba + ': ' + campo);
    }
    const colNum = idx + 1;
    if (schema.formulas && schema.formulas[colNum]) {
      throw new Error('CAMPO_CALCULADO: Proibido sobrescrever coluna calculada ' + nomeAba + '.' + campo);
    }
    colsAtualizadas.push({
      colNum: colNum,
      valFinal: prepararValorCelulaRepo_(schema, colNum, mapaColunaValor[campo])
    });
  });

  validarIntegridadeRegistroRepo_(ss, nomeAba, mapaColunaValor, idAtual);

  if (colsAtualizadas.length > 0) {
    colsAtualizadas.sort(function (a, b) { return a.colNum - b.colNum; });
    // Agrupa colunas contíguas para reduzir round-trips ao Google Sheets sem tocar em fórmulas
    let startCol = colsAtualizadas[0].colNum;
    let buf = [colsAtualizadas[0].valFinal];

    for (var i = 1; i < colsAtualizadas.length; i++) {
      const item = colsAtualizadas[i];
      if (item.colNum === startCol + buf.length) {
        buf.push(item.valFinal);
      } else {
        sh.getRange(linha, startCol, 1, buf.length).setValues([buf]);
        startCol = item.colNum;
        buf = [item.valFinal];
      }
    }
    sh.getRange(linha, startCol, 1, buf.length).setValues([buf]);
  }

  aplicarFormulasLinha_(ss, nomeAba, linha);
}

function obterConfiguracaoValor_(ss, chave, padrao) {
  const cfgs = lerRegistrosAba_(ss, 'CONFIGURACOES', true);
  const item = cfgs.find(function (c) { return c.chave === chave && c.status === 'ATIVO'; });
  return item ? item.valor : padrao;
}

function obterConfiguracaoNumero_(ss, chave, padrao) {
  const v = Number(obterConfiguracaoValor_(ss, chave, padrao));
  return Number.isFinite(v) ? v : padrao;
}

/**
 * Filtragem LGPD na camada de resposta conforme perfil do usuário autenticado.
 */
function filtrarClientePorPerfil_(cli, ctx) {
  const podeDocCompleto = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('clientes:documento_completo') !== -1;
  const copia = Object.assign({}, cli);
  delete copia._linha;
  delete copia.cpf_hash;
  if (!podeDocCompleto) {
    copia.cpf_numero = copia.cpf_mascarado;
    copia.telefone_whatsapp = mascararTelefone_(copia.telefone_whatsapp);
  }
  return copia;
}

function filtrarPassageiroPorPerfil_(pax, ctx, dentroJanelaAtivaViagem) {
  const podeDocCompleto = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('passageiros:documento_completo') !== -1;
  const podeSensivel = (ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('passageiros:sensivel') !== -1) &&
    (ctx.usuario.perfil === 'PROPRIETARIO_MASTER' || ctx.usuario.perfil === 'ADMINISTRADOR' || ctx.usuario.perfil === 'SOCIO' || dentroJanelaAtivaViagem === true);

  const copia = Object.assign({}, pax);
  delete copia._linha;
  delete copia.documento_hash;

  if (!podeDocCompleto) {
    copia.documento_numero = copia.documento_mascarado;
    copia.telefone_contato = mascararTelefone_(copia.telefone_contato);
    copia.contato_emergencia_telefone = mascararTelefone_(copia.contato_emergencia_telefone);
  }
  if (!podeSensivel) {
    copia.observacao_sensivel_restrita = copia.possui_observacao_embarque
      ? '[RESTRITO: disponível apenas próximo ao embarque para perfis autorizados]'
      : '';
  }
  return copia;
}

function filtrarFornecedorPorPerfil_(forn, ctx) {
  const podeDadosBancarios = ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf('financeiro:despesas') !== -1;
  const copia = Object.assign({}, forn);
  delete copia._linha;
  delete copia.documento_hash;
  if (!podeDadosBancarios) {
    copia.dados_bancarios_pix = '[RESTRITO_FINANCEIRO]';
    copia.documento_numero = copia.documento_mascarado;
  }
  return copia;
}
