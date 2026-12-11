/**
 * 05_AuthService.gs
 * Autenticação empresarial via Firebase Authentication (E-mail e Senha) + allowlist em USUARIOS:
 * - Validação criptográfica RS256 do ID Token Firebase contra chaves públicas JWKS oficiais (02_Utils.gs)
 * - NUNCA auto-cadastra usuários via login: exige registro prévio e ATIVO na aba USUARIOS
 * - Vinculação segura do firebase_uid no primeiro acesso e bloqueio de divergência de UID
 * - Suporte controlado de reivindicação inicial do Proprietário Master via ODYSSEY_OWNER_EMAIL quando não há admin ativo
 * - Revogação imediata via USUARIOS.sessoes_invalidas_antes_em
 * - RBAC estrito bloqueando escalonamento de privilégio ('*') em permissoes_customizadas_json
 */

const PERMISSOES_CONHECIDAS_ODYSSEY_ = (function () {
  const mapa = {};
  Object.keys(PERMISSOES_POR_PERFIL).forEach(function (perfil) {
    if (perfil === 'ADMINISTRADOR' || perfil === 'PROPRIETARIO_MASTER') return;
    PERMISSOES_POR_PERFIL[perfil].forEach(function (p) {
      mapa[p] = true;
    });
  });
  return mapa;
})();

function sanitizarUsuarioParaSaida_(usuario, incluirPermissoesCalculadas) {
  if (!usuario) return null;
  const out = {
    id: usuario.id,
    nome_completo: usuario.nome_completo,
    username: usuario.username,
    email: usuario.email || '',
    perfil: usuario.perfil,
    permissoes_customizadas_json: usuario.permissoes_customizadas_json || '{}',
    ultimo_login_em: usuario.ultimo_login_em || '',
    status: usuario.status,
    firebase_vinculado: Boolean(String(usuario.firebase_uid || '').trim()),
    sessoes_invalidas_antes_em: usuario.sessoes_invalidas_antes_em || '',
    criado_em: usuario.criado_em || '',
    atualizado_em: usuario.atualizado_em || '',
    criado_por: usuario.criado_por || '',
    atualizado_por: usuario.atualizado_por || '',
    excluido_logico: ehExcluidoLogico_(usuario.excluido_logico),
    excluido_em: usuario.excluido_em || '',
    excluido_por: usuario.excluido_por || ''
  };
  if (incluirPermissoesCalculadas) {
    out.permissoes = calcularPermissoesUsuario_(usuario);
  }
  return out;
}

function validarPermissoesCustomizadasJson_(rawValue, perfil) {
  if (rawValue === undefined || rawValue === null || String(rawValue).trim() === '') {
    return '{}';
  }
  let obj;
  try {
    obj = typeof rawValue === 'string' ? JSON.parse(rawValue) : rawValue;
  } catch (e) {
    throw new Error('VALIDACAO: permissoes_customizadas_json deve ser um JSON válido.');
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('VALIDACAO: permissoes_customizadas_json deve ser um objeto.');
  }

  const conceder = obj.conceder !== undefined ? obj.conceder : [];
  const revogar = obj.revogar !== undefined ? obj.revogar : [];
  if (!Array.isArray(conceder) || !Array.isArray(revogar)) {
    throw new Error('VALIDACAO: Campos conceder e revogar devem ser arrays.');
  }

  conceder.forEach(function (perm) {
    const p = String(perm || '').trim();
    if (!p || p === '*' || !PERMISSOES_CONHECIDAS_ODYSSEY_[p]) {
      throw new Error('SEGURANCA: Permissão customizada proibida ou desconhecida em conceder -> ' + p);
    }
    if ((perfil === 'OPERACIONAL' || perfil === 'CONSULTA') && (p.indexOf('financeiro:') === 0 || p.indexOf('auditoria:') === 0)) {
      throw new Error('SEGURANCA: Perfil ' + perfil + ' não pode receber permissão financeira ou de auditoria (' + p + ').');
    }
  });

  revogar.forEach(function (perm) {
    const p = String(perm || '').trim();
    if (!p || (p !== '*' && !PERMISSOES_CONHECIDAS_ODYSSEY_[p])) {
      throw new Error('VALIDACAO: Permissão desconhecida em revogar -> ' + p);
    }
  });

  if ((perfil === 'ADMINISTRADOR' || perfil === 'PROPRIETARIO_MASTER') && revogar.length > 0) {
    throw new Error('VALIDACAO: Não é permitido revogar permissões parciais do perfil ' + perfil + '.');
  }

  return JSON.stringify({
    conceder: conceder.map(function (p) { return String(p).trim(); }),
    revogar: revogar.map(function (p) { return String(p).trim(); })
  });
}

function obterEstadoInicialAuth_(ss) {
  const props = PropertiesService.getScriptProperties();
  const projectId = String(
    props.getProperty(ODYSSEY_CONFIG.PROP_FIREBASE_PROJECT_ID) || ODYSSEY_CONFIG.FIREBASE_PROJECT_ID || ''
  ).trim();
  const usuarios = lerRegistrosAba_(ss, 'USUARIOS', false);
  const existeAdminAtivo = usuarios.some(function (u) {
    return !ehExcluidoLogico_(u.excluido_logico) &&
      (u.perfil === 'ADMINISTRADOR' || u.perfil === 'PROPRIETARIO_MASTER') &&
      u.status === 'ATIVO' &&
      Boolean(String(u.email || '').trim());
  });
  return {
    auth_mode: 'FIREBASE_EMAIL_PASSWORD',
    firebase_project_id: projectId,
    possui_admin_ativo: existeAdminAtivo,
    requer_configuracao_inicial: false
  };
}

function registrarNegativaLoginAuditoria_(ss, idUsuario, perfilUsuario, motivo, contextoDetalhe, origemSessaoId) {
  try {
    registrarAuditoria_(ss, {
      id_usuario: idUsuario || 'DESCONHECIDO',
      perfil_usuario: perfilUsuario || 'NAO_AUTORIZADO',
      aba_entidade: 'USUARIOS',
      id_registro: idUsuario || 'DESCONHECIDO',
      acao: 'LOGIN_NEGADO',
      campos_alterados: ['status'],
      valor_anterior: {},
      valor_novo: { motivo: motivo },
      motivo_ou_contexto: contextoDetalhe || motivo,
      origem_sessao_id: origemSessaoId || 'firebase_email'
    });
    SpreadsheetApp.flush();
  } catch (eIgnore) {}
}

function tentarProvisionarOwnerBootstrapFirebase_(ss, claims) {
  const props = PropertiesService.getScriptProperties();
  const ownerEmail = String(props.getProperty(ODYSSEY_CONFIG.PROP_OWNER_EMAIL) || '').trim().toLowerCase();
  if (!ownerEmail || ownerEmail !== claims.email) {
    return null;
  }

  return executarComLock_(function () {
    const usuarios = lerRegistrosAba_(ss, 'USUARIOS', false);
    const jaExisteAdmin = usuarios.some(function (u) {
      return !ehExcluidoLogico_(u.excluido_logico) &&
        (u.perfil === 'PROPRIETARIO_MASTER' || u.perfil === 'ADMINISTRADOR') &&
        u.status === 'ATIVO';
    });
    if (jaExisteAdmin) {
      return null;
    }

    const agoraDate = agoraDateSegundos_();
    const agoraIso = agoraDate.toISOString();
    const ownerId = novoUuid_();
    const nome = String(claims.name || 'Proprietário Master').trim() || 'Proprietário Master';
    const username = normalizarUsername_(claims.email);

    inserirRegistroAba_(ss, 'USUARIOS', {
      id: ownerId,
      nome_completo: nome,
      username: username,
      email: claims.email,
      senha_hash: '',
      senha_salt: '',
      perfil: 'PROPRIETARIO_MASTER',
      permissoes_customizadas_json: '{}',
      ultimo_login_em: agoraDate,
      status: 'ATIVO',
      criado_em: agoraIso,
      atualizado_em: agoraIso,
      criado_por: ownerId,
      atualizado_por: ownerId,
      excluido_logico: false,
      excluido_em: '',
      excluido_por: '',
      firebase_uid: claims.uid,
      sessoes_invalidas_antes_em: ''
    });

    props.setProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_CLAIMED, 'true');
    props.setProperty(ODYSSEY_CONFIG.PROP_BOOTSTRAP_DONE, 'true');
    props.deleteProperty(ODYSSEY_CONFIG.PROP_FIRST_ADMIN_SETUP_SECRET);

    registrarAuditoria_(ss, {
      id_usuario: ownerId,
      perfil_usuario: 'PROPRIETARIO_MASTER',
      aba_entidade: 'USUARIOS',
      id_registro: ownerId,
      acao: 'BOOTSTRAP',
      campos_alterados: ['email', 'firebase_uid', 'perfil', 'status'],
      valor_anterior: {},
      valor_novo: { email: claims.email, perfil: 'PROPRIETARIO_MASTER', status: 'ATIVO' },
      motivo_ou_contexto: 'Reivindicação inicial do Proprietário Master via Firebase Auth (ODYSSEY_OWNER_EMAIL).',
      origem_sessao_id: 'fb_' + sha256Hex_(claims.uid + ':' + claims.iat).slice(0, 16)
    });
    SpreadsheetApp.flush();

    return buscarPorIdAba_(ss, 'USUARIOS', ownerId);
  });
}

/**
 * Autentica e resolve o contexto do usuário exclusivamente via claims verificadas do Firebase ID Token.
 * - Exige e-mail pré-cadastrado na aba USUARIOS (nunca auto-cadastra desconhecidos)
 * - Vincula firebase_uid no primeiro acesso e impede divergência posterior
 * - Aplica revogação imediata por USUARIOS.sessoes_invalidas_antes_em
 */
function autenticarUsuarioFirebasePorClaims_(ss, claims, opcoes) {
  const opts = opcoes || {};
  if (!claims || !claims.uid || !claims.email) {
    throw new Error('JWT_INVALIDO: Claims Firebase obrigatórias ausentes.');
  }
  const emailNorm = normalizarEmailUsuario_(claims.email);
  const uid = String(claims.uid).trim();
  const sessaoId = 'fb_' + sha256Hex_(uid + ':' + String(claims.iat || 0)).slice(0, 16);

  const usuarios = lerRegistrosAba_(ss, 'USUARIOS', false);
  let usuario = usuarios.find(function (u) {
    return !ehExcluidoLogico_(u.excluido_logico) && String(u.firebase_uid || '').trim() === uid;
  });

  if (!usuario) {
    const porEmail = usuarios.find(function (u) {
      return !ehExcluidoLogico_(u.excluido_logico) && String(u.email || '').trim().toLowerCase() === emailNorm;
    });
    if (porEmail) {
      const uidExistente = String(porEmail.firebase_uid || '').trim();
      if (uidExistente && uidExistente !== uid) {
        registrarNegativaLoginAuditoria_(
          ss,
          porEmail.id,
          porEmail.perfil,
          'Firebase UID divergente para o e-mail autorizado',
          'Tentativa de acesso com conta cujo UID difere do vínculo registrado.',
          sessaoId
        );
        throw new Error('AUTH_NAO_AUTORIZADO: Identidade Firebase divergente para o usuário autorizado. Contate o administrador.');
      }
      usuario = porEmail;
    } else {
      const ownerProvisionado = tentarProvisionarOwnerBootstrapFirebase_(ss, claims);
      if (ownerProvisionado) {
        usuario = ownerProvisionado;
      }
    }
  }

  if (!usuario) {
    registrarNegativaLoginAuditoria_(
      ss,
      'DESCONHECIDO',
      'NAO_AUTORIZADO',
      'E-mail não autorizado: ' + emailNorm,
      'Tentativa de acesso bloqueada porque o e-mail não está cadastrado na aba USUARIOS.',
      sessaoId
    );
    throw new Error('AUTH_NAO_AUTORIZADO: O e-mail (' + emailNorm + ') não está autorizado a acessar o Odyssey Tur.');
  }

  if (usuario.status !== 'ATIVO') {
    registrarNegativaLoginAuditoria_(
      ss,
      usuario.id,
      usuario.perfil,
      'Usuário inativo',
      'Tentativa de acesso bloqueada em conta desativada.',
      sessaoId
    );
    throw new Error('USUARIO_INATIVO: Sua conta está desativada. Contate o administrador.');
  }

  const invalidoAntes = parseDataSeguro_(usuario.sessoes_invalidas_antes_em);
  if (invalidoAntes) {
    const iatMs = Number(claims.iat || 0) * 1000;
    if (iatMs <= invalidoAntes.getTime()) {
      throw new Error('SESSAO_INVALIDA: Acesso revogado administrativamente. Entre novamente com seu e-mail e senha.');
    }
  }

  const agora = agoraDateSegundos_();
  const precisaVincularUid = !String(usuario.firebase_uid || '').trim();
  const ultLogin = parseDataSeguro_(usuario.ultimo_login_em);
  const precisaAtualizarLogin = !ultLogin || (agora.getTime() - ultLogin.getTime()) >= 300000;
  const registrarEventoLogin = Boolean(opts.registrarLogin);

  if (precisaVincularUid || precisaAtualizarLogin || registrarEventoLogin) {
    usuario = executarComLock_(function () {
      const atual = buscarPorIdAba_(ss, 'USUARIOS', usuario.id);
      if (!atual || ehExcluidoLogico_(atual.excluido_logico) || atual.status !== 'ATIVO') {
        throw new Error('USUARIO_INATIVO: Usuário desativado.');
      }
      const uidAtual = String(atual.firebase_uid || '').trim();
      if (uidAtual && uidAtual !== uid) {
        throw new Error('AUTH_NAO_AUTORIZADO: Identidade Firebase divergente para o usuário autorizado.');
      }

      const camposUpdate = {};
      if (!uidAtual) {
        camposUpdate.firebase_uid = uid;
      }
      if (!uidAtual || precisaAtualizarLogin || registrarEventoLogin) {
        camposUpdate.ultimo_login_em = agora;
        camposUpdate.atualizado_em = agora;
      }
      if (Object.keys(camposUpdate).length > 0) {
        atualizarCamposLinhaAba_(ss, 'USUARIOS', atual._linha, camposUpdate);
      }

      if (registrarEventoLogin) {
        registrarAuditoria_(ss, {
          id_usuario: atual.id,
          perfil_usuario: atual.perfil,
          aba_entidade: 'USUARIOS',
          id_registro: atual.id,
          acao: 'LOGIN',
          campos_alterados: !uidAtual ? ['firebase_uid', 'ultimo_login_em'] : ['ultimo_login_em'],
          valor_anterior: { firebase_uid_vinculado: Boolean(uidAtual) },
          valor_novo: { firebase_uid_vinculado: true, email: emailNorm, provedor: 'password' },
          motivo_ou_contexto: 'Autenticação por e-mail e senha validada via Firebase Authentication.',
          origem_sessao_id: sessaoId
        });
      }
      SpreadsheetApp.flush();
      return buscarPorIdAba_(ss, 'USUARIOS', atual.id);
    });
  }

  return {
    sessao: {
      id: sessaoId,
      token_hash: opts.tokenHash || sha256Hex_(uid + ':' + String(claims.iat || 0)),
      expira_em: new Date(Number(claims.exp) * 1000).toISOString()
    },
    usuario: usuario,
    permissoes: calcularPermissoesUsuario_(usuario)
  };
}

/**
 * Resolve e valida o ID Token Firebase (RS256 + JWKS) contra a aba USUARIOS.
 */
function resolverContextoSessao_(ss, idToken, opcoes) {
  validarObrigatorio_(idToken, 'id_token');
  const claims = verificarFirebaseIdToken_(idToken, opcoes);
  return autenticarUsuarioFirebasePorClaims_(ss, claims, Object.assign({
    tokenHash: sha256Hex_(idToken)
  }, opcoes || {}));
}

function encerrarSessao_(ss, ctx, motivo) {
  return executarComLock_(function () {
    registrarAuditoria_(ss, {
      id_usuario: ctx.usuario.id,
      perfil_usuario: ctx.usuario.perfil,
      aba_entidade: 'USUARIOS',
      id_registro: ctx.usuario.id,
      acao: 'LOGOUT',
      campos_alterados: ['status'],
      valor_anterior: { status: ctx.usuario.status },
      valor_novo: { logout_solicitado: true },
      motivo_ou_contexto: motivo || 'Logout voluntário do usuário (Firebase Auth).',
      origem_sessao_id: ctx.sessao.id
    });
    SpreadsheetApp.flush();
    return { ok: true };
  });
}

function revogarSessoesUsuario_(ss, idUsuario, motivo, dataCorteOverride) {
  const corte = dataCorteOverride || agoraDateSegundos_();
  let revogacoes = 0;

  const usuario = buscarPorIdAba_(ss, 'USUARIOS', idUsuario);
  if (usuario && !ehExcluidoLogico_(usuario.excluido_logico)) {
    atualizarCamposLinhaAba_(ss, 'USUARIOS', usuario._linha, {
      sessoes_invalidas_antes_em: corte,
      atualizado_em: corte
    });
    revogacoes++;
  }

  // Revoga também eventuais linhas legadas ativas em SESSOES por consistência
  const shSessoes = ss.getSheetByName('SESSOES');
  if (shSessoes) {
    const sessoes = lerRegistrosAba_(ss, 'SESSOES', true);
    const motivoLimpo = neutralizarFormulaSheets_(motivo || 'Revogação administrativa');
    sessoes.forEach(function (s) {
      if (s.id_usuario === idUsuario && s.status === 'ATIVA') {
        shSessoes.getRange(s._linha, 10, 1, 3).setValues([[corte, motivoLimpo, 'REVOGADA']]);
        revogacoes++;
      }
    });
  }

  return revogacoes;
}

function calcularPermissoesUsuario_(usuario) {
  const base = (PERMISSOES_POR_PERFIL[usuario.perfil] || []).slice();
  if (usuario.perfil === 'ADMINISTRADOR' || usuario.perfil === 'PROPRIETARIO_MASTER') {
    return ['*'];
  }
  if (usuario.permissoes_customizadas_json) {
    try {
      const custom = typeof usuario.permissoes_customizadas_json === 'string'
        ? JSON.parse(usuario.permissoes_customizadas_json)
        : usuario.permissoes_customizadas_json;
      if (Array.isArray(custom.conceder)) {
        custom.conceder.forEach(function (rawPerm) {
          const p = String(rawPerm || '').trim();
          // Nunca permite escalonamento para '*' nem concessão financeira/auditoria para OPERACIONAL/CONSULTA
          if (!p || p === '*' || !PERMISSOES_CONHECIDAS_ODYSSEY_[p]) return;
          if ((usuario.perfil === 'OPERACIONAL' || usuario.perfil === 'CONSULTA') && (p.indexOf('financeiro:') === 0 || p.indexOf('auditoria:') === 0)) {
            return;
          }
          if (base.indexOf(p) === -1) base.push(p);
        });
      }
      if (Array.isArray(custom.revogar)) {
        return base.filter(function (p) { return custom.revogar.indexOf(p) === -1; });
      }
    } catch (e) {}
  }
  return base;
}

function exigirPermissao_(ctx, permissaoNecessaria) {
  if (!ctx || !ctx.usuario || !ctx.usuario.id || !ctx.usuario.perfil || !Array.isArray(ctx.permissoes)) {
    throw new Error('ACESSO_NEGADO: Usuário autenticado ou permissões inválidas.');
  }
  if (ctx.usuario.status && ctx.usuario.status !== 'ATIVO') {
    throw new Error('ACESSO_NEGADO: Usuário inativo não possui permissão de acesso.');
  }
  if (ctx.permissoes.indexOf('*') !== -1 || ctx.permissoes.indexOf(permissaoNecessaria) !== -1) {
    return true;
  }
  throw new Error('ACESSO_NEGADO: Perfil ' + ctx.usuario.perfil + ' sem permissão para ' + permissaoNecessaria);
}

function exigirAdministrador_(ctx) {
  if (!ctx || !ctx.usuario || ['ADMINISTRADOR', 'PROPRIETARIO_MASTER'].indexOf(ctx.usuario.perfil) === -1 || !ctx.permissoes || ctx.permissoes.indexOf('*') === -1) {
    throw new Error('ACESSO_NEGADO: Ação restrita ao Proprietário Master ou Administrador.');
  }
  if (ctx.usuario.status && ctx.usuario.status !== 'ATIVO') {
    throw new Error('ACESSO_NEGADO: Usuário inativo não possui permissão administrativa.');
  }
  return true;
}
