/**
 * 03_Bootstrap.gs
 * Criação idempotente e recuperável da planilha privada no Google Drive,
 * estrutura das 35 abas, proteções efetivas (warningOnly=false) e bootstrap seguro do 1º Administrador.
 */

function inicializarBancoOdysseyTur(adminEmailOverride) {
  return executarComLock_(function () {
    const props = PropertiesService.getScriptProperties();
    const estadoAtual = props.getProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_STATE) || '';
    const existenteId = String(props.getProperty(ODYSSEY_CONFIG.PROP_SPREADSHEET_ID) || '').trim();

    // HOMOLOGACAO: falha fechada. Nunca criar ou localizar automaticamente uma planilha.
    if (!existenteId) {
      throw new Error('HOMOLOGACAO_BLOQUEADA: Configure ODYSSEY_SPREADSHEET_ID com o ID da planilha OdysseyTur_DB_HOMOLOGACAO antes de inicializar.');
    }
    if (existenteId !== ODYSSEY_CONFIG.ID_PLANILHA_HOMOLOGACAO_ESPERADO) {
      throw new Error(
        'HOMOLOGACAO_BLOQUEADA: O ID configurado (' + existenteId + ') não corresponde à planilha de homologação autorizada (' +
        ODYSSEY_CONFIG.ID_PLANILHA_HOMOLOGACAO_ESPERADO + '). Nenhuma alteração foi realizada.'
      );
    }

    let arquivoDestino;
    try {
      arquivoDestino = DriveApp.getFileById(existenteId);
    } catch (e) {
      throw new Error('HOMOLOGACAO_BLOQUEADA: Não foi possível acessar o arquivo indicado por ODYSSEY_SPREADSHEET_ID. Nenhuma planilha alternativa foi criada.');
    }
    if (arquivoDestino.isTrashed() || arquivoDestino.getMimeType() !== MimeType.GOOGLE_SHEETS) {
      throw new Error('HOMOLOGACAO_BLOQUEADA: O ID configurado não aponta para uma planilha Google válida e ativa.');
    }
    if (arquivoDestino.getName() !== ODYSSEY_CONFIG.NOME_PLANILHA) {
      throw new Error('HOMOLOGACAO_BLOQUEADA: A planilha configurada deve se chamar exatamente "' + ODYSSEY_CONFIG.NOME_PLANILHA + '". Nenhuma alteração foi realizada.');
    }

    const ss = validarPlanilhaPorId_(existenteId);
    if (!ss || ss.getName() !== ODYSSEY_CONFIG.NOME_PLANILHA) {
      throw new Error('HOMOLOGACAO_BLOQUEADA: A planilha não está acessível pela conta executora ou possui nome divergente. Nenhuma planilha alternativa foi criada.');
    }

    // Inspeção completa antes de decidir JA_EXISTENTE vs criação/reparo idempotente
    const diagnostico = inspecionarEstruturaPlanilha_(ss);
    const pastasDiag = verificarEstadoPastasDrive_(props);
    const configsOk = verificarConfiguracoesIniciaisPresentes_(ss);
    const versaoSalva = props.getProperty(ODYSSEY_CONFIG.PROP_SCHEMA_VERSION) || '';
    const sheetIdsSalvos = props.getProperty(ODYSSEY_CONFIG.PROP_SHEET_IDS) || '';
    const bootstrapConcluido = props.getProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE) === 'true' && estadoAtual === 'COMPLETED';

    const estruturaIntegra = diagnostico.estruturaCompleta &&
      pastasDiag.inteiro &&
      configsOk &&
      versaoSalva === ODYSSEY_CONFIG.SCHEMA_VERSION &&
      Boolean(sheetIdsSalvos);

    if (bootstrapConcluido && estruturaIntegra) {
      inicializarSegredos_(props);
      sincronizarCheckpointAuditoriaSeNecessario_(ss, props);

      registrarAuditoria_(ss, {
        id_usuario: 'BOOTSTRAP_SISTEMA',
        perfil_usuario: 'SISTEMA',
        aba_entidade: 'CONFIGURACOES',
        id_registro: 'VALIDACAO_ESTRUTURA',
        acao: 'BOOTSTRAP',
        campos_alterados: ['estrutura_planilha'],
        valor_anterior: { status: 'JA_EXISTENTE' },
        valor_novo: {
          status: 'JA_EXISTENTE',
          total_abas: SCHEMA_ABAS.length,
          versao_schema: ODYSSEY_CONFIG.SCHEMA_VERSION,
          pastas_validadas: true
        },
        motivo_ou_contexto: 'Validação idempotente confirmou integridade das 35 abas, cabeçalhos, configurações e pastas do Drive.',
        origem_sessao_id: ''
      });
      SpreadsheetApp.flush();

      Logger.log('Planilha já inicializada e íntegra (35 abas validadas): ' + existenteId);
      return {
        status: 'JA_EXISTENTE',
        spreadsheetId: existenteId,
        nome: ss.getName(),
        url: ss.getUrl(),
        folderId: pastasDiag.folderId,
        subpastas: pastasDiag.subpastas,
        abasValidadas: SCHEMA_ABAS.length,
        divergenciasEncontradas: [],
        correcoesAplicadas: []
      };
    }

    // Marca início do processo para permitir recuperação explícita em falha parcial
    props.setProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_STATE, 'IN_PROGRESS');

    const pastaRaiz = obterOuCriarPastaPrivadaPorIdOuNome_(props, ODYSSEY_CONFIG.PROP_FOLDER_ID, ODYSSEY_CONFIG.NOME_PASTA_RAIZ);
    const subpastas = garantirSubpastasPrivadas_(props, pastaRaiz);
    inicializarSegredos_(props);

    const correcoesAplicadas = [];
    if (!pastasDiag.inteiro) {
      correcoesAplicadas.push('Pastas do Drive verificadas/garantidas em ' + ODYSSEY_CONFIG.NOME_PASTA_RAIZ);
    }

    if (diagnostico.usuariosLegadoDetectado) {
      const migLeg = migrarAbaUsuariosLegada_(ss);
      correcoesAplicadas.push('Aba USUARIOS legada migrada sem perda (' + migLeg.total_registros + ' registros)');
    }

    const resultadoEstrutura = criarEstruturaCompleta_(ss, true, {
      repararCabecalhos: true,
      retornarDetalhes: true
    });
    const sheetIds = resultadoEstrutura.sheetIds;
    if (resultadoEstrutura.correcoesAplicadas.length > 0) {
      Array.prototype.push.apply(correcoesAplicadas, resultadoEstrutura.correcoesAplicadas);
    }

    validarEstruturaPlanilha_(ss);

    let adminInfo = null;
    let cfgInfo = { inseridas: 0, chavesInseridas: [] };
    if (adminEmailOverride !== undefined && adminEmailOverride !== null) {
      adminInfo = executarBootstrapPrimeiroAdmin_(ss, props, adminEmailOverride);
    } else {
      cfgInfo = garantirConfiguracoesIniciais_(ss, 'BOOTSTRAP_ESTRUTURA');
      if (cfgInfo.inseridas > 0) {
        correcoesAplicadas.push('Configurações padrão ausentes inseridas: ' + cfgInfo.chavesInseridas.join(', '));
      }
      const usuariosExistentes = lerRegistrosAba_(ss, 'USUARIOS', false);
      const adminAtivo = usuariosExistentes.find(function (u) {
        return (u.perfil === 'PROPRIETARIO_MASTER' || u.perfil === 'ADMINISTRADOR') && u.status === 'ATIVO';
      });
      if (adminAtivo) {
        adminInfo = { id: adminAtivo.id, username: adminAtivo.username || '', email: adminAtivo.email || '' };
        if (adminAtivo.email || adminAtivo.firebase_uid || (adminAtivo.senha_hash && adminAtivo.senha_salt)) {
          props.setProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_CLAIMED, 'true');
        }
      }
    }

    sincronizarCheckpointAuditoriaSeNecessario_(ss, props);

    const statusFinal = diagnostico.abasExistentes.length === 0
      ? 'CRIADA'
      : ((diagnostico.divergenciasResumo.length > 0 || !pastasDiag.inteiro || cfgInfo.inseridas > 0) ? 'CORRIGIDA' : 'RECONECTADA');

    if (adminEmailOverride === undefined || adminEmailOverride === null) {
      registrarAuditoria_(ss, {
        id_usuario: adminInfo ? adminInfo.id : 'BOOTSTRAP_SISTEMA',
        perfil_usuario: adminInfo ? 'ADMINISTRADOR' : 'SISTEMA',
        aba_entidade: 'CONFIGURACOES',
        id_registro: 'BOOTSTRAP_ESTRUTURA',
        acao: 'BOOTSTRAP',
        campos_alterados: ['estrutura_planilha', 'configuracoes', 'pastas_drive'],
        valor_anterior: {
          status_anterior: estadoAtual || 'NAO_INICIALIZADO',
          abas_ausentes: diagnostico.abasAusentes,
          divergencias: diagnostico.divergenciasResumo.slice(0, 20)
        },
        valor_novo: {
          status: statusFinal,
          total_abas: SCHEMA_ABAS.length,
          versao_schema: ODYSSEY_CONFIG.SCHEMA_VERSION,
          correcoes_aplicadas: correcoesAplicadas.slice(0, 20),
          aguardando_primeiro_admin_ui: !adminInfo
        },
        motivo_ou_contexto: statusFinal === 'CRIADA'
          ? 'Inicialização completa das 35 abas, pastas e configurações na planilha de homologação.'
          : 'Validação e correção idempotente de estrutura na planilha de homologação sem perda de dados.',
        origem_sessao_id: ''
      });
    }

    props.setProperty(ODYSSEY_CONFIG.PROP_SPREADSHEET_ID, ss.getId());
    props.setProperty(ODYSSEY_CONFIG.PROP_FOLDER_ID, pastaRaiz.getId());
    props.setProperty(ODYSSEY_CONFIG.PROP_SUBFOLDERS_JSON, JSON.stringify(subpastas));
    props.setProperty(ODYSSEY_CONFIG.PROP_SHEET_IDS, JSON.stringify(sheetIds));
    props.setProperty(ODYSSEY_CONFIG.PROP_SCHEMA_VERSION, ODYSSEY_CONFIG.SCHEMA_VERSION);
    props.setProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE, 'true');
    props.setProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_STATE, 'COMPLETED');
    SpreadsheetApp.flush();

    Logger.log('Banco Odyssey Tur [' + statusFinal + ']: ' + ss.getId());

    return {
      status: statusFinal,
      spreadsheetId: ss.getId(),
      nome: ss.getName(),
      url: ss.getUrl(),
      folderId: pastaRaiz.getId(),
      subpastas: subpastas,
      sheetIds: sheetIds,
      admin: adminInfo,
      abasValidadas: SCHEMA_ABAS.length,
      divergenciasEncontradas: diagnostico.divergenciasResumo,
      correcoesAplicadas: correcoesAplicadas
    };
  });
}

function garantirCompartilhamentoPrivadoDrive_(itemDrive) {
  if (!itemDrive) return;
  if (typeof itemDrive.getSharingAccess === 'function' && typeof itemDrive.getSharingPermission === 'function') {
    const acc = itemDrive.getSharingAccess();
    const perm = itemDrive.getSharingPermission();
    if (acc === DriveApp.Access.PRIVATE && perm === DriveApp.Permission.NONE) {
      return;
    }
  }
  itemDrive.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
}

function validarPlanilhaPorId_(fileId) {
  const arq = DriveApp.getFileById(fileId);
  if (arq.isTrashed()) {
    throw new Error('HOMOLOGACAO_BLOQUEADA: A planilha indicada por ODYSSEY_SPREADSHEET_ID está na lixeira.');
  }
  if (arq.getMimeType() !== MimeType.GOOGLE_SHEETS) {
    throw new Error('HOMOLOGACAO_BLOQUEADA: O arquivo indicado não é uma planilha Google válida.');
  }
  const owner = arq.getOwner();
  const me = Session.getEffectiveUser().getEmail();
  if (owner && me && owner.getEmail() && owner.getEmail().toLowerCase() !== me.toLowerCase()) {
    throw new Error('SEGURANCA: Planilha não pertence à conta efetiva executora.');
  }
  garantirCompartilhamentoPrivadoDrive_(arq);
  try {
    return SpreadsheetApp.openById(fileId);
  } catch (errOpen) {
    throw new Error(
      'HOMOLOGACAO_BLOQUEADA: Planilha inacessível no SpreadsheetApp (' +
      (errOpen && errOpen.message ? errOpen.message : String(errOpen)) +
      '). Nenhuma planilha alternativa foi criada.'
    );
  }
}

function inspecionarEstruturaPlanilha_(ss) {
  const abasExistentes = [];
  const abasAusentes = [];
  const cabecalhosAusentes = [];
  const cabecalhosDivergentes = [];
  const colunasInsuficientes = [];
  const divergenciasResumo = [];
  let usuariosLegadoDetectado = false;

  SCHEMA_ABAS.forEach(function (schema) {
    const sh = ss.getSheetByName(schema.nome);
    if (!sh) {
      abasAusentes.push(schema.nome);
      divergenciasResumo.push('ABA_AUSENTE:' + schema.nome);
      return;
    }
    abasExistentes.push(schema.nome);

    const numCols = schema.cabecalhos.length;
    const maxCols = sh.getMaxColumns();
    if (maxCols < numCols) {
      colunasInsuficientes.push({ aba: schema.nome, atual: maxCols, esperado: numCols });
      divergenciasResumo.push('COLUNAS_INSUFICIENTES:' + schema.nome + '(' + maxCols + '/' + numCols + ')');
    }

    const colsLer = Math.min(maxCols, numCols);
    const headers = colsLer > 0 ? sh.getRange(1, 1, 1, colsLer).getValues()[0] : [];

    if (schema.nome === 'USUARIOS' && headers.length >= 4 &&
      String(headers[2] || '').trim() === 'email' &&
      String(headers[3] || '').trim() === 'google_sub') {
      usuariosLegadoDetectado = true;
      divergenciasResumo.push('SCHEMA_LEGADO:USUARIOS');
      return;
    }

    for (var c = 0; c < numCols; c++) {
      const encontrado = c < headers.length && headers[c] !== undefined && headers[c] !== null
        ? String(headers[c])
        : '';
      const esperado = schema.cabecalhos[c];
      if (encontrado !== esperado) {
        if (encontrado.trim() === '') {
          cabecalhosAusentes.push({ aba: schema.nome, coluna: c + 1, esperado: esperado });
          divergenciasResumo.push('CABECALHO_AUSENTE:' + schema.nome + ':col' + (c + 1) + '(' + esperado + ')');
        } else {
          cabecalhosDivergentes.push({ aba: schema.nome, coluna: c + 1, esperado: esperado, encontrado: encontrado });
          divergenciasResumo.push('CABECALHO_DIVERGENTE:' + schema.nome + ':col' + (c + 1) + '(esperado=' + esperado + ',encontrado=' + encontrado + ')');
        }
      }
    }
  });

  const estruturaCompleta = abasAusentes.length === 0 &&
    cabecalhosAusentes.length === 0 &&
    cabecalhosDivergentes.length === 0 &&
    colunasInsuficientes.length === 0 &&
    !usuariosLegadoDetectado;

  return {
    estruturaCompleta: estruturaCompleta,
    abasExistentes: abasExistentes,
    abasAusentes: abasAusentes,
    cabecalhosAusentes: cabecalhosAusentes,
    cabecalhosDivergentes: cabecalhosDivergentes,
    colunasInsuficientes: colunasInsuficientes,
    usuariosLegadoDetectado: usuariosLegadoDetectado,
    divergenciasResumo: divergenciasResumo
  };
}

function verificarEstadoPastasDrive_(props) {
  const folderId = props.getProperty(ODYSSEY_CONFIG.PROP_FOLDER_ID);
  if (!folderId) return { inteiro: false, folderId: '', subpastas: {} };
  let pastaRaiz;
  try {
    pastaRaiz = DriveApp.getFolderById(folderId);
    if (!pastaRaiz || pastaRaiz.isTrashed()) return { inteiro: false, folderId: '', subpastas: {} };
  } catch (e) {
    return { inteiro: false, folderId: '', subpastas: {} };
  }

  let subsSalvas = {};
  try {
    subsSalvas = JSON.parse(props.getProperty(ODYSSEY_CONFIG.PROP_SUBFOLDERS_JSON) || '{}');
  } catch (e) {
    return { inteiro: false, folderId: pastaRaiz.getId(), subpastas: {} };
  }

  const subpastas = {};
  for (var i = 0; i < ODYSSEY_CONFIG.SUBPASTAS.length; i++) {
    const nomeSub = ODYSSEY_CONFIG.SUBPASTAS[i];
    const subId = subsSalvas[nomeSub];
    if (!subId) return { inteiro: false, folderId: pastaRaiz.getId(), subpastas: {} };
    try {
      const sub = DriveApp.getFolderById(subId);
      if (!sub || sub.isTrashed()) return { inteiro: false, folderId: pastaRaiz.getId(), subpastas: {} };
      subpastas[nomeSub] = sub.getId();
    } catch (e) {
      return { inteiro: false, folderId: pastaRaiz.getId(), subpastas: {} };
    }
  }

  return { inteiro: true, folderId: pastaRaiz.getId(), subpastas: subpastas };
}

function sincronizarCheckpointAuditoriaSeNecessario_(ss, props) {
  const seqAtual = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ);
  const hmacAtual = props.getProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC);
  if (seqAtual && hmacAtual) return;

  const shAud = ss.getSheetByName('AUDITORIA');
  if (!shAud) return;
  const lastRow = shAud.getLastRow();
  if (lastRow < 2) {
    if (!seqAtual) props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ, '0');
    if (!hmacAtual) props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC, 'GENESIS');
    return;
  }
  const ultima = shAud.getRange(lastRow, 1, 1, 15).getValues()[0];
  if (ultima[1] && ultima[14]) {
    props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_SEQ, String(Number(ultima[1])));
    props.setProperty(ODYSSEY_CONFIG.PROP_AUDIT_LAST_HMAC, String(ultima[14]));
  }
}

function criarEstruturaCompleta_(ss, preservarColunasExtras, opcoes) {
  const opts = opcoes || {};
  const repararCabecalhos = Boolean(opts.repararCabecalhos);

  ss.setSpreadsheetLocale(ODYSSEY_CONFIG.LOCALE);
  ss.setSpreadsheetTimeZone(ODYSSEY_CONFIG.TIMEZONE);

  const abaPadrao = ss.getSheets()[0];
  const sheetIds = {};
  const correcoesAplicadas = [];
  const emailExecutor = (Session.getEffectiveUser().getEmail() || '').trim();

  SCHEMA_ABAS.forEach(function (schema) {
    let sheet = ss.getSheetByName(schema.nome);
    const abaJaExistia = Boolean(sheet);
    if (!sheet) {
      sheet = ss.insertSheet(schema.nome);
      correcoesAplicadas.push('Aba criada: ' + schema.nome);
    }
    sheetIds[schema.nome] = sheet.getSheetId();

    const numCols = schema.cabecalhos.length;
    if (sheet.getMaxColumns() < numCols) {
      sheet.insertColumnsAfter(sheet.getMaxColumns(), numCols - sheet.getMaxColumns());
      correcoesAplicadas.push('Colunas expandidas em ' + schema.nome + ' para ' + numCols);
    } else if (!preservarColunasExtras && sheet.getMaxColumns() > numCols) {
      sheet.deleteColumns(numCols + 1, sheet.getMaxColumns() - numCols);
    }

    const existingHeaders = sheet.getRange(1, 1, 1, numCols).getValues()[0];
    const possuiCabecalhoExistente = existingHeaders.some(function (cell) {
      return String(cell === undefined || cell === null ? '' : cell).trim() !== '';
    });

    if (preservarColunasExtras && possuiCabecalhoExistente) {
      for (var c = 0; c < numCols; c++) {
        const atualCab = existingHeaders[c] === undefined || existingHeaders[c] === null ? '' : String(existingHeaders[c]);
        if (atualCab !== schema.cabecalhos[c]) {
          if (!repararCabecalhos) {
            throw new Error(
              'SCHEMA_INCOMPATIVEL: Cabeçalho divergente em ' + schema.nome + ' col ' + (c + 1) +
              ' (esperado="' + schema.cabecalhos[c] + '", encontrado="' + existingHeaders[c] + '").'
            );
          }
          // Repara somente a célula divergente do cabeçalho na linha 1 sem tocar nos dados (linhas 2+)
          sheet.getRange(1, c + 1).setValue(schema.cabecalhos[c]);
          correcoesAplicadas.push(
            'Cabeçalho corrigido em ' + schema.nome + ' col ' + (c + 1) +
            ' ("' + atualCab + '" -> "' + schema.cabecalhos[c] + '")'
          );
        }
      }
    }

    const headerRange = sheet.getRange(1, 1, 1, numCols);
    if (!possuiCabecalhoExistente) {
      headerRange.setValues([schema.cabecalhos]);
      if (abaJaExistia) {
        correcoesAplicadas.push('Cabeçalhos restaurados na aba existente: ' + schema.nome);
      }
    }
    headerRange
      .setFontWeight('bold')
      .setBackground('#0F172A')
      .setFontColor('#F8FAFC')
      .setHorizontalAlignment('center')
      .setVerticalAlignment('middle');
    sheet.setRowHeight(1, 30);
    sheet.setFrozenRows(1);

    if (!sheet.getFilter()) {
      headerRange.createFilter();
    }

    const maxLinhasFmt = Math.min(sheet.getMaxRows() - 1, 500);
    if (schema.formatos && maxLinhasFmt > 0) {
      Object.keys(schema.formatos).forEach(function (colKey) {
        const col = Number(colKey);
        const tipo = schema.formatos[col];
        const rng = sheet.getRange(2, col, maxLinhasFmt, 1);
        if (tipo === 'CURRENCY') rng.setNumberFormat('R$ #,##0.00');
        else if (tipo === 'INT') rng.setNumberFormat('#,##0');
        else if (tipo === 'DECIMAL') rng.setNumberFormat('#,##0.00');
        else if (tipo === 'PERCENT') rng.setNumberFormat('0.00%');
        else if (tipo === 'DATE') rng.setNumberFormat('yyyy-mm-dd');
        else if (tipo === 'TIME') rng.setNumberFormat('hh:mm');
        else if (tipo === 'DATETIME') rng.setNumberFormat('yyyy-mm-dd"T"hh:mm:ss');
      });
    }

    if (schema.validacoes && maxLinhasFmt > 0) {
      Object.keys(schema.validacoes).forEach(function (colKey) {
        const col = Number(colKey);
        const cfg = schema.validacoes[col];
        const rng = sheet.getRange(2, col, maxLinhasFmt, 1);
        let builder = SpreadsheetApp.newDataValidation();

        if (cfg.lista) {
          builder = builder.requireValueInList(cfg.lista, true).setAllowInvalid(!cfg.estrita);
        } else if (cfg.booleano) {
          builder = builder.requireCheckbox().setAllowInvalid(false);
        } else if (cfg.inteiroMin !== undefined) {
          builder = builder.requireNumberGreaterThanOrEqualTo(cfg.inteiroMin).setAllowInvalid(false);
        }
        rng.setDataValidation(builder.build());
      });
    }

    // Proteções efetivas (warningOnly = false) na AUDITORIA e colunas calculadas
    if (schema.nome === 'AUDITORIA') {
      aplicarProtecaoEfetiva_(
        sheet.protect().setDescription('Trilha de Auditoria gerenciada exclusivamente pelo backend.'),
        emailExecutor
      );
    } else if (schema.formulas && maxLinhasFmt > 0) {
      Object.keys(schema.formulas).forEach(function (colKey) {
        aplicarProtecaoEfetiva_(
          sheet.getRange(2, Number(colKey), maxLinhasFmt, 1).protect().setDescription('Coluna calculada automaticamente.'),
          emailExecutor
        );
      });
    }

    sheet.autoResizeColumns(1, Math.min(numCols, 12));
  });

  if (abaPadrao && !sheetIds[abaPadrao.getName()] && abaPadrao.getLastRow() === 0 && abaPadrao.getLastColumn() === 0) {
    ss.deleteSheet(abaPadrao);
  }

  ['SESSOES', 'AUDITORIA'].forEach(function (nome) {
    const sh = ss.getSheetByName(nome);
    if (sh) sh.setTabColor('#991B1B');
  });

  SpreadsheetApp.flush();
  if (opts.retornarDetalhes) {
    return {
      sheetIds: sheetIds,
      correcoesAplicadas: correcoesAplicadas
    };
  }
  return sheetIds;
}

function aplicarProtecaoEfetiva_(prot, emailExecutor) {
  try {
    prot.setWarningOnly(false);
    if (prot.canDomainEdit()) prot.setDomainEdit(false);
    const atuais = prot.getEditors();
    const paraRemover = atuais.filter(function (u) {
      return !emailExecutor || String(u.getEmail() || '').toLowerCase() !== emailExecutor.toLowerCase();
    });
    if (paraRemover.length > 0) {
      prot.removeEditors(paraRemover);
    }
  } catch (e) {
    Logger.log('Aviso proteção: ' + e.message);
  }
}

function validarEstruturaPlanilha_(ss) {
  SCHEMA_ABAS.forEach(function (schema) {
    const sh = ss.getSheetByName(schema.nome);
    if (!sh) {
      throw new Error('SCHEMA_INCOMPLETO: Aba ausente -> ' + schema.nome);
    }
    const headers = sh.getRange(1, 1, 1, schema.cabecalhos.length).getValues()[0];
    for (var i = 0; i < schema.cabecalhos.length; i++) {
      if (String(headers[i]) !== schema.cabecalhos[i]) {
        throw new Error('SCHEMA_DIVERGENTE em ' + schema.nome + ' col ' + (i + 1) + ': esperado ' + schema.cabecalhos[i]);
      }
    }
  });
  return {
    ok: true,
    totalAbas: SCHEMA_ABAS.length,
    versaoSchema: ODYSSEY_CONFIG.SCHEMA_VERSION
  };
}

function migrarAbaUsuariosLegada_(ss) {
  const sh = ss.getSheetByName('USUARIOS');
  if (!sh) return { migrada: false, total_registros: 0 };

  const schemaNovo = obterSchemaAba_('USUARIOS');
  const numColsNovo = schemaNovo.cabecalhos.length;
  const maxCols = sh.getMaxColumns();
  const colsLer = Math.min(maxCols, numColsNovo);
  const cabecalhosAtuais = sh.getRange(1, 1, 1, colsLer).getValues()[0].map(function (c) {
    return String(c || '').trim();
  });

  // Detecta layout legado de 15 colunas com google_sub
  if (cabecalhosAtuais[2] !== 'email' || cabecalhosAtuais[3] !== 'google_sub') {
    return { migrada: false, total_registros: 0 };
  }

  const cabecalhosLegados = [
    'id', 'nome_completo', 'email', 'google_sub', 'perfil',
    'permissoes_customizadas_json', 'ultimo_login_em', 'status',
    'criado_em', 'atualizado_em', 'criado_por', 'atualizado_por',
    'excluido_logico', 'excluido_em', 'excluido_por'
  ];

  const lastRow = sh.getLastRow();
  const linhasAntigas = lastRow >= 2 ? sh.getRange(2, 1, lastRow - 1, cabecalhosLegados.length).getValues() : [];
  const usernamesUsados = {};
  const novasLinhas = [];

  for (var i = 0; i < linhasAntigas.length; i++) {
    const row = linhasAntigas[i];
    if (!row[0]) continue;
    const obj = {};
    for (var c = 0; c < cabecalhosLegados.length; c++) {
      obj[cabecalhosLegados[c]] = row[c];
    }
    const baseEmail = String(obj.email || '').trim().toLowerCase().replace(/^[^a-z0-9]+/, '').replace(/[^a-z0-9._@-]/g, '');
    let candidate = baseEmail.length >= 3 ? baseEmail.slice(0, 72) : ('usr_' + String(obj.id).replace(/[^a-z0-9]/gi, '').slice(0, 10).toLowerCase());
    if (!/^[a-z0-9]/.test(candidate)) {
      candidate = 'u_' + candidate;
    }
    let uniqueUsername = candidate;
    let suffix = 1;
    while (usernamesUsados[uniqueUsername]) {
      uniqueUsername = candidate.slice(0, 70) + '_' + suffix;
      suffix++;
    }
    usernamesUsados[uniqueUsername] = true;

    novasLinhas.push([
      obj.id,
      obj.nome_completo || '',
      uniqueUsername,
      obj.email || '',
      '',
      '',
      obj.perfil || 'CONSULTA',
      obj.permissoes_customizadas_json || '{}',
      obj.ultimo_login_em || '',
      obj.status || 'ATIVO',
      obj.criado_em || '',
      obj.atualizado_em || '',
      obj.criado_por || '',
      obj.atualizado_por || '',
      ehExcluidoLogico_(obj.excluido_logico),
      obj.excluido_em || '',
      obj.excluido_por || '',
      '',
      ''
    ]);
  }

  if (sh.getMaxColumns() < numColsNovo) {
    sh.insertColumnsAfter(sh.getMaxColumns(), numColsNovo - sh.getMaxColumns());
  }
  sh.getRange(1, 1, 1, numColsNovo).setValues([schemaNovo.cabecalhos]);
  if (lastRow >= 2 && sh.getLastRow() >= 2) {
    sh.getRange(2, 1, lastRow - 1, numColsNovo).clearContent();
  }
  if (novasLinhas.length > 0) {
    sh.getRange(2, 1, novasLinhas.length, numColsNovo).setValues(novasLinhas);
  }
  SpreadsheetApp.flush();
  return { migrada: true, total_registros: novasLinhas.length };
}

function migrarSchemaControlado_(ss, ctx, opcoes) {
  const props = PropertiesService.getScriptProperties();
  const versaoAnterior = props.getProperty(ODYSSEY_CONFIG.PROP_SCHEMA_VERSION) || '1.0.0';
  const opts = opcoes || {};

  return executarComLock_(function () {
    // Pré-condição: backup verificável obrigatório antes de qualquer alteração de schema/validações
    let backupInfo = null;
    if (!opts.pularBackupEmTeste) {
      backupInfo = executarBackupDiarioDrive_(ss, ctx);
    }

    const migUsuarios = migrarAbaUsuariosLegada_(ss);
    const compat = validarEstruturaPlanilha_(ss);
    const emailExecutor = (Session.getEffectiveUser().getEmail() || '').trim();

    // Atualiza regras não destrutivas de validação e proteções nas 35 abas
    SCHEMA_ABAS.forEach(function (schema) {
      const sheet = ss.getSheetByName(schema.nome);
      const maxLinhasFmt = Math.min(sheet.getMaxRows() - 1, 500);
      if (schema.validacoes && maxLinhasFmt > 0) {
        Object.keys(schema.validacoes).forEach(function (colKey) {
          const col = Number(colKey);
          const cfg = schema.validacoes[col];
          const rng = sheet.getRange(2, col, maxLinhasFmt, 1);
          let builder = SpreadsheetApp.newDataValidation();
          if (cfg.lista) {
            builder = builder.requireValueInList(cfg.lista, true).setAllowInvalid(!cfg.estrita);
          } else if (cfg.booleano) {
            builder = builder.requireCheckbox().setAllowInvalid(false);
          } else if (cfg.inteiroMin !== undefined) {
            builder = builder.requireNumberGreaterThanOrEqualTo(cfg.inteiroMin).setAllowInvalid(false);
          }
          rng.setDataValidation(builder.build());
        });
      }
      if (schema.nome === 'AUDITORIA') {
        aplicarProtecaoEfetiva_(
          sheet.protect().setDescription('Trilha de Auditoria gerenciada exclusivamente pelo backend.'),
          emailExecutor
        );
      }
    });

    props.setProperty(ODYSSEY_CONFIG.PROP_SCHEMA_VERSION, ODYSSEY_CONFIG.SCHEMA_VERSION);
    if (ctx && ctx.usuario) {
      registrarAuditoria_(ss, {
        id_usuario: ctx.usuario.id,
        perfil_usuario: ctx.usuario.perfil,
        aba_entidade: 'CONFIGURACOES',
        id_registro: 'SCHEMA_' + ODYSSEY_CONFIG.SCHEMA_VERSION,
        acao: 'UPDATE',
        campos_alterados: ['schema_version'],
        valor_anterior: { versao: versaoAnterior },
        valor_novo: { versao: ODYSSEY_CONFIG.SCHEMA_VERSION, backup_id: backupInfo ? backupInfo.backup_id : '' },
        motivo_ou_contexto: 'Migração controlada e não destrutiva de schema.',
        origem_sessao_id: ctx.sessao ? ctx.sessao.id : ''
      });
    }
    SpreadsheetApp.flush();

    return {
      ok: true,
      versao_anterior: versaoAnterior,
      versao_atual: ODYSSEY_CONFIG.SCHEMA_VERSION,
      abas_validadas: compat.totalAbas,
      usuarios_migrados: migUsuarios,
      backup_previo: backupInfo
    };
  });
}

function inicializarSegredos_(props) {
  [
    ODYSSEY_CONFIG.PROP_AUDIT_SECRET,
    ODYSSEY_CONFIG.PROP_SESSION_PEPPER,
    ODYSSEY_CONFIG.PROP_DOC_PEPPER
  ].forEach(function (key) {
    const atual = props.getProperty(key);
    if (!atual || String(atual).length < ODYSSEY_CONFIG.MIN_SECRET_LENGTH) {
      props.setProperty(key, gerarSegredoAleatorio_());
    }
  });
}

const CONFIGURACOES_PADRAO_ODYSSEY_ = [
  ['prazo_validade_pre_reserva_horas', '24', 'NUMERO', 'OPERACIONAL', 'Horas padrão de validade de pré-reservas.', true],
  ['percentual_sinal_padrao', '30', 'NUMERO', 'FINANCEIRO', 'Percentual sugerido de sinal padrão.', true],
  ['sessao_duracao_horas', '8', 'NUMERO', 'SISTEMA', 'Duração padrão da sessão autenticada.', true],
  ['retencao_dados_pessoais_dias', '1825', 'NUMERO', 'LGPD', 'Prazo padrão de retenção legal (5 anos).', true],
  ['janela_acesso_sensivel_antes_dias', '7', 'NUMERO', 'LGPD', 'Dias antes da saída para acesso operacional a restrições sensíveis.', true],
  ['expurgo_observacao_sensivel_apos_dias', '15', 'NUMERO', 'LGPD', 'Dias após conclusão da excursão para expurgo de observações sensíveis.', true],
  ['agencia_nome_fantasia', 'Odyssey Tur', 'TEXTO', 'OPERACIONAL', 'Nome fantasia exibido nos documentos e propostas da agência.', true],
  ['agencia_razao_social', 'Odyssey Tur Agência de Viagens e Turismo', 'TEXTO', 'OPERACIONAL', 'Razão social institucional da agência.', true],
  ['agencia_cnpj', '', 'TEXTO', 'OPERACIONAL', 'CNPJ oficial da agência.', true],
  ['agencia_whatsapp', '', 'TEXTO', 'OPERACIONAL', 'WhatsApp comercial da agência.', true],
  ['agencia_email', '', 'TEXTO', 'OPERACIONAL', 'E-mail institucional de atendimento.', true],
  ['agencia_cidade_uf', '', 'TEXTO', 'OPERACIONAL', 'Cidade e UF base da operação.', true],
  ['categorias_financeiras_json', '["Transporte","Hospedagem","Alimentação","Ingressos","Guia/Receptivo","Marketing","Comissão","Taxas","Administrativo"]', 'JSON', 'FINANCEIRO', 'Categorias padrão de receitas e despesas da agência.', true],
  ['formas_pagamento_json', '["PIX","CARTAO_CREDITO","CARTAO_DEBITO","BOLETO","DINHEIRO","TRANSFERENCIA"]', 'JSON', 'FINANCEIRO', 'Formas de pagamento habilitadas na agência.', true]
];

function verificarConfiguracoesIniciaisPresentes_(ss) {
  const shCfg = ss.getSheetByName('CONFIGURACOES');
  if (!shCfg) return false;
  const existentes = lerRegistrosAba_(ss, 'CONFIGURACOES', true);
  const chavesPresentes = {};
  existentes.forEach(function (c) {
    if (c && c.chave) chavesPresentes[String(c.chave).trim()] = true;
  });
  return CONFIGURACOES_PADRAO_ODYSSEY_.every(function (cfg) {
    return Boolean(chavesPresentes[cfg[0]]);
  });
}

function garantirConfiguracoesIniciais_(ss, actorId) {
  const shCfg = ss.getSheetByName('CONFIGURACOES');
  if (!shCfg) {
    throw new Error('SCHEMA_INCOMPLETO: Aba CONFIGURACOES ausente.');
  }
  const agoraDate = agoraDateSegundos_();
  const existentes = lerRegistrosAba_(ss, 'CONFIGURACOES', true);
  const chavesPresentes = {};
  existentes.forEach(function (c) {
    if (c && c.chave) chavesPresentes[String(c.chave).trim()] = true;
  });

  const novasLinhas = [];
  const chavesInseridas = [];
  CONFIGURACOES_PADRAO_ODYSSEY_.forEach(function (c) {
    if (!chavesPresentes[c[0]]) {
      novasLinhas.push([novoUuid_(), c[0], c[1], c[2], c[3], c[4], c[5], 'ATIVO', agoraDate, agoraDate, actorId || 'BOOTSTRAP_SISTEMA']);
      chavesInseridas.push(c[0]);
    }
  });

  if (novasLinhas.length > 0) {
    const startRow = Math.max(2, shCfg.getLastRow() + 1);
    shCfg.getRange(startRow, 1, novasLinhas.length, 11).setValues(novasLinhas);
  }
  return {
    inseridas: novasLinhas.length,
    chavesInseridas: chavesInseridas
  };
}

function executarBootstrapPrimeiroAdmin_(ss, props, adminConfigOverride) {
  if (props.getProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE) === 'true') {
    throw new Error('Bootstrap já executado anteriormente.');
  }

  const agoraDate = agoraDateSegundos_();
  let adminInfo = null;
  let actorId = 'BOOTSTRAP_INICIAL';

  if (adminConfigOverride && typeof adminConfigOverride === 'object') {
    const nome = String(adminConfigOverride.nome_completo || 'Administrador Principal').trim();
    const email = normalizarEmailUsuario_(adminConfigOverride.email || (String(adminConfigOverride.username || '').indexOf('@') !== -1 ? adminConfigOverride.username : ''));
    const username = adminConfigOverride.username ? normalizarUsername_(adminConfigOverride.username) : normalizarUsername_(email);
    const perfil = adminConfigOverride.perfil === 'PROPRIETARIO_MASTER' ? 'PROPRIETARIO_MASTER' : 'ADMINISTRADOR';
    const firebaseUid = String(adminConfigOverride.firebase_uid || '').trim();
    const credenciais = adminConfigOverride.senha ? gerarHashSenhaSeguro_(adminConfigOverride.senha) : { senha_hash: '', senha_salt: '' };
    const adminId = novoUuid_();
    actorId = adminId;

    ss.getSheetByName('USUARIOS').getRange(2, 1, 1, 19).setValues([[
      adminId, nome, username, email, credenciais.senha_hash, credenciais.senha_salt,
      perfil, '{}', '', 'ATIVO', agoraDate, agoraDate, adminId, adminId, false, '', '',
      firebaseUid, ''
    ]]);
    props.setProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_CLAIMED, 'true');
    adminInfo = { id: adminId, username: username, email: email, perfil: perfil, firebase_uid: firebaseUid };
  } else if (typeof adminConfigOverride === 'string' && adminConfigOverride.trim()) {
    const emailStr = normalizarEmailUsuario_(adminConfigOverride);
    const usernameStr = normalizarUsername_(emailStr);
    const adminId = novoUuid_();
    actorId = adminId;

    ss.getSheetByName('USUARIOS').getRange(2, 1, 1, 19).setValues([[
      adminId, 'Administrador Principal', usernameStr, emailStr, '', '',
      'PROPRIETARIO_MASTER', '{}', '', 'ATIVO', agoraDate, agoraDate, adminId, adminId, false, '', '',
      '', ''
    ]]);
    props.setProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_CLAIMED, 'true');
    adminInfo = { id: adminId, username: usernameStr, email: emailStr, perfil: 'PROPRIETARIO_MASTER', firebase_uid: '' };
  }

  garantirConfiguracoesIniciais_(ss, actorId);

  registrarAuditoria_(ss, {
    id_usuario: actorId,
    perfil_usuario: 'ADMINISTRADOR',
    aba_entidade: adminInfo ? 'USUARIOS' : 'CONFIGURACOES',
    id_registro: adminInfo ? adminInfo.id : 'BOOTSTRAP_ESTRUTURA',
    acao: 'BOOTSTRAP',
    campos_alterados: adminInfo ? ['username', 'perfil', 'status'] : ['configuracoes'],
    valor_anterior: {},
    valor_novo: adminInfo
      ? { username: adminInfo.username, perfil: 'ADMINISTRADOR', status: 'ATIVO' }
      : { aguardando_primeiro_admin_ui: true },
    motivo_ou_contexto: adminInfo
      ? 'Inicialização segura do banco e primeiro administrador.'
      : 'Inicialização segura do banco aguardando cadastro inicial do primeiro administrador.',
    origem_sessao_id: ''
  });

  props.setProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE, 'true');
  SpreadsheetApp.flush();
  return adminInfo;
}

function mapearSheetIds_(ss) {
  const map = {};
  ss.getSheets().forEach(function (s) {
    map[s.getName()] = s.getSheetId();
  });
  return map;
}

function obterOuCriarPastaPrivadaPorIdOuNome_(props, propKey, nomePasta) {
  const salvoId = props.getProperty(propKey);
  if (salvoId) {
    try {
      const pasta = DriveApp.getFolderById(salvoId);
      if (!pasta.isTrashed()) {
        garantirCompartilhamentoPrivadoDrive_(pasta);
        return pasta;
      }
    } catch (e) {}
  }

  const it = DriveApp.getFoldersByName(nomePasta);
  const encontradas = [];
  while (it.hasNext()) {
    const p = it.next();
    if (!p.isTrashed()) encontradas.push(p);
  }
  if (encontradas.length > 1) {
    throw new Error('BOOTSTRAP_AMBIGUO: Múltiplas pastas "' + nomePasta + '" encontradas no Drive.');
  }
  if (encontradas.length === 1) {
    garantirCompartilhamentoPrivadoDrive_(encontradas[0]);
    return encontradas[0];
  }

  const nova = DriveApp.createFolder(nomePasta);
  garantirCompartilhamentoPrivadoDrive_(nova);
  return nova;
}

function garantirSubpastasPrivadas_(props, pastaRaiz) {
  let mapaSalvo = {};
  try {
    mapaSalvo = JSON.parse(props.getProperty(ODYSSEY_CONFIG.PROP_SUBFOLDERS_JSON) || '{}');
  } catch (e) {}

  const subpastas = {};
  ODYSSEY_CONFIG.SUBPASTAS.forEach(function (nomeSub) {
    if (mapaSalvo[nomeSub]) {
      try {
        const sub = DriveApp.getFolderById(mapaSalvo[nomeSub]);
        if (!sub.isTrashed()) {
          garantirCompartilhamentoPrivadoDrive_(sub);
          subpastas[nomeSub] = sub.getId();
          return;
        }
      } catch (e) {}
    }
    const subCriada = obterOuCriarSubpastaPrivada_(pastaRaiz, nomeSub);
    subpastas[nomeSub] = subCriada.getId();
  });
  return subpastas;
}

function obterOuCriarPastaPrivada_(nomePasta) {
  return obterOuCriarPastaPrivadaPorIdOuNome_(PropertiesService.getScriptProperties(), ODYSSEY_CONFIG.PROP_FOLDER_ID, nomePasta);
}

function obterOuCriarSubpastaPrivada_(pastaPai, nomeSub) {
  const it = pastaPai.getFoldersByName(nomeSub);
  if (it.hasNext()) {
    const s = it.next();
    garantirCompartilhamentoPrivadoDrive_(s);
    return s;
  }
  const sub = pastaPai.createFolder(nomeSub);
  garantirCompartilhamentoPrivadoDrive_(sub);
  return sub;
}
