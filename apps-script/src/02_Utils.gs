/**
 * 02_Utils.gs
 * Utilitários criptográficos fail-closed, conversão de tipos, datas,
 * neutralização contra formula injection, sanitização recursiva e LockService reentrante.
 */

let _odysseyLockDepth = 0;

function novoUuid_() {
  return Utilities.getUuid();
}

function agoraDateSegundos_() {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}

function agoraIso_() {
  return agoraDateSegundos_().toISOString();
}

function bytesParaHex_(bytes) {
  return bytes.map(function (b) {
    const v = b < 0 ? b + 256 : b;
    return ('0' + v.toString(16)).slice(-2);
  }).join('');
}

function sha256Hex_(texto) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(texto), Utilities.Charset.UTF_8);
  return bytesParaHex_(bytes);
}

function hmacSha256Hex_(texto, segredo) {
  if (!segredo || String(segredo).length < ODYSSEY_CONFIG.MIN_SECRET_LENGTH) {
    throw new Error('SEGURANCA_SEGREDO_AUSENTE: Segredo HMAC ausente ou inválido.');
  }
  const bytes = Utilities.computeHmacSha256Signature(String(texto), String(segredo), Utilities.Charset.UTF_8);
  return bytesParaHex_(bytes);
}

function obterSegredoObrigatorio_(propKey) {
  const props = PropertiesService.getScriptProperties();
  const segredo = props.getProperty(propKey);
  if (!segredo || String(segredo).length < ODYSSEY_CONFIG.MIN_SECRET_LENGTH) {
    throw new Error('SEGURANCA_SEGREDO_AUSENTE: Propriedade de segurança não configurada -> ' + propKey);
  }
  return String(segredo);
}

function gerarSegredoAleatorio_() {
  const entropia = Utilities.getUuid() + '|' + Date.now() + '|' + Math.random() + '|' + Utilities.getUuid();
  return sha256Hex_(entropia);
}

function utf8ParaBytesGAS_(texto) {
  const bytes = Utilities.newBlob(String(texto || ''), 'text/plain;charset=utf-8').getBytes();
  return bytes.slice();
}

function hexParaBytesGAS_(hexStr) {
  const limpo = String(hexStr || '').trim().toLowerCase();
  if (!limpo || limpo.length % 2 !== 0 || !/^[0-9a-f]+$/.test(limpo)) {
    throw new Error('SEGURANCA: Hexadecimal criptográfico inválido.');
  }
  const out = [];
  for (var i = 0; i < limpo.length; i += 2) {
    const val = parseInt(limpo.slice(i, i + 2), 16);
    out.push(val > 127 ? val - 256 : val);
  }
  return out;
}

function gerarSaltAleatorioHex_() {
  return gerarSegredoAleatorio_();
}

function compararTempoConstante_(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  const len = Math.max(sa.length, sb.length);
  let diff = sa.length ^ sb.length;
  for (var i = 0; i < len; i++) {
    const ca = i < sa.length ? sa.charCodeAt(i) : 0;
    const cb = i < sb.length ? sb.charCodeAt(i) : 0;
    diff |= (ca ^ cb);
  }
  return diff === 0;
}

/**
 * RFC 8018 PBKDF2-HMAC-SHA256 com dkLen = 32 bytes (1 bloco).
 * Utiliza exclusivamente Utilities.computeHmacSha256Signature(Byte[], Byte[]).
 */
function derivarSenhaPbkdf2Sha256_(senha, saltHex, iterations) {
  const iter = Number(iterations || ODYSSEY_CONFIG.PBKDF2_ITERATIONS || 10000);
  if (!Number.isInteger(iter) || iter < 10000) {
    throw new Error('SEGURANCA: Contagem de iterações PBKDF2 abaixo do mínimo seguro (10000).');
  }
  const passBytes = utf8ParaBytesGAS_(String(senha || ''));
  const saltBytes = hexParaBytesGAS_(saltHex);
  const blockInput = saltBytes.concat([0, 0, 0, 1]);

  let u = Utilities.computeHmacSha256Signature(blockInput, passBytes);
  const acc = [];
  for (var k = 0; k < u.length; k++) {
    acc.push(u[k] < 0 ? u[k] + 256 : u[k]);
  }

  for (var i = 1; i < iter; i++) {
    u = Utilities.computeHmacSha256Signature(u, passBytes);
    for (var j = 0; j < acc.length; j++) {
      const byteVal = u[j] < 0 ? u[j] + 256 : u[j];
      acc[j] = acc[j] ^ byteVal;
    }
  }
  return bytesParaHex_(acc);
}

function gerarHashSenhaSeguro_(senha) {
  validarPoliticaSenhaForte_(senha);
  const iterations = ODYSSEY_CONFIG.PBKDF2_ITERATIONS || 10000;
  const saltHex = gerarSaltAleatorioHex_();
  const dkHex = derivarSenhaPbkdf2Sha256_(senha, saltHex, iterations);
  return {
    senha_salt: saltHex,
    senha_hash: 'pbkdf2_sha256$' + iterations + '$' + dkHex
  };
}

function verificarHashSenhaSeguro_(senha, hashArmazenado, saltHex) {
  const iterPadrao = ODYSSEY_CONFIG.PBKDF2_ITERATIONS || 10000;
  const partes = String(hashArmazenado || '').split('$');
  const formatoValido = partes.length === 3 &&
    partes[0] === 'pbkdf2_sha256' &&
    /^\d+$/.test(partes[1]) &&
    /^[0-9a-f]{64}$/i.test(partes[2]) &&
    /^[0-9a-f]{64}$/i.test(String(saltHex || ''));

  if (!formatoValido) {
    // Executa derivação dummy para equalizar tempo de resposta e evitar enumeração por timing
    derivarSenhaPbkdf2Sha256_(String(senha || 'x'), gerarSaltAleatorioHex_(), iterPadrao);
    return false;
  }

  const iter = Number(partes[1]);
  if (!Number.isInteger(iter) || iter < 10000 || iter > 200000) {
    derivarSenhaPbkdf2Sha256_(String(senha || 'x'), gerarSaltAleatorioHex_(), iterPadrao);
    return false;
  }

  const calculadoHex = derivarSenhaPbkdf2Sha256_(String(senha || ''), String(saltHex).toLowerCase(), iter);
  return compararTempoConstante_(calculadoHex, partes[2].toLowerCase());
}

function normalizarUsername_(usernameRaw) {
  const u = String(usernameRaw || '').trim().toLowerCase();
  if (!u || u.length < 3 || u.length > 80) {
    throw new Error('VALIDACAO: Nome de usuário deve ter entre 3 e 80 caracteres.');
  }
  if (/^[=+\-@]/.test(u) || !/^[a-z0-9][a-z0-9._@-]{2,79}$/.test(u)) {
    throw new Error('VALIDACAO: Nome de usuário inválido. Use letras minúsculas, números, ".", "_" ou "-".');
  }
  return u;
}

function normalizarEmailUsuario_(emailRaw) {
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!email || email.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('VALIDACAO: Informe um e-mail válido.');
  }
  if (/^[=+\-@]/.test(email)) {
    throw new Error('VALIDACAO: E-mail inválido.');
  }
  return email;
}

function base64UrlDecodeBytes_(b64url) {
  const str = String(b64url || '').replace(/\s+/g, '');
  if (!str || !/^[A-Za-z0-9\-_]+={0,2}$/.test(str)) {
    throw new Error('JWT_INVALIDO: Segmento base64url malformado.');
  }
  const signed = Utilities.base64DecodeWebSafe(str);
  const unsigned = [];
  for (var i = 0; i < signed.length; i++) {
    unsigned.push(signed[i] < 0 ? signed[i] + 256 : signed[i]);
  }
  return unsigned;
}

function base64UrlDecodeUtf8_(b64url) {
  const unsigned = base64UrlDecodeBytes_(b64url);
  const signed = unsigned.map(function (b) { return b > 127 ? b - 256 : b; });
  return Utilities.newBlob(signed).getDataAsString('UTF-8');
}

function bytesUnsignedParaBigInt_(bytes) {
  let val = 0n;
  for (var i = 0; i < bytes.length; i++) {
    val = (val << 8n) | BigInt(bytes[i] & 0xff);
  }
  return val;
}

function bigIntParaBytesUnsigned_(val, len) {
  const out = new Array(len);
  let cur = val;
  for (var i = len - 1; i >= 0; i--) {
    out[i] = Number(cur & 0xffn);
    cur = cur >> 8n;
  }
  return out;
}

function modPowBigInt_(base, exponent, modulus) {
  if (modulus <= 1n) return 0n;
  let result = 1n;
  let b = base % modulus;
  let e = exponent;
  while (e > 0n) {
    if ((e & 1n) === 1n) {
      result = (result * b) % modulus;
    }
    e = e >> 1n;
    b = (b * b) % modulus;
  }
  return result;
}

function parseCacheControlMaxAge_(headers) {
  if (!headers || typeof headers !== 'object') return 3600;
  let cc = '';
  Object.keys(headers).forEach(function (k) {
    if (String(k).toLowerCase() === 'cache-control') {
      cc = String(headers[k] || '');
    }
  });
  const m = /max-age\s*=\s*(\d+)/i.exec(cc);
  if (!m) return 3600;
  const parsed = Number(m[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return 300;
  return Math.max(60, Math.min(21600, Math.floor(parsed)));
}

function obterChavesPublicasFirebase_(forceRefresh) {
  const cache = CacheService.getScriptCache();
  const cacheKey = ODYSSEY_CONFIG.FIREBASE_JWKS_CACHE_KEY || 'firebase_securetoken_jwks_v1';
  const cooldownKey = ODYSSEY_CONFIG.FIREBASE_JWKS_REFRESH_COOLDOWN_KEY || 'firebase_jwks_refresh_cooldown_v1';

  if (!forceRefresh) {
    const cachedRaw = cache.get(cacheKey);
    if (cachedRaw) {
      try {
        const parsedCached = JSON.parse(cachedRaw);
        if (parsedCached && Array.isArray(parsedCached.keys) && parsedCached.keys.length > 0) {
          return parsedCached.keys;
        }
      } catch (eIgnore) {}
    }
  } else if (cache.get(cooldownKey)) {
    const cachedRaw = cache.get(cacheKey);
    if (cachedRaw) {
      try {
        const parsedCached = JSON.parse(cachedRaw);
        if (parsedCached && Array.isArray(parsedCached.keys)) {
          return parsedCached.keys;
        }
      } catch (eIgnore) {}
    }
  }

  const url = ODYSSEY_CONFIG.FIREBASE_JWKS_URL || 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
  const resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  if (!resp || resp.getResponseCode() !== 200) {
    throw new Error('AUTH_JWKS_INDISPONIVEL: Não foi possível obter chaves públicas do Firebase.');
  }
  const body = JSON.parse(resp.getContentText() || '{}');
  if (!body || !Array.isArray(body.keys) || body.keys.length === 0) {
    throw new Error('AUTH_JWKS_INVALIDO: Conjunto de chaves públicas Firebase inválido.');
  }
  const ttl = parseCacheControlMaxAge_(resp.getHeaders ? resp.getHeaders() : {});
  cache.put(cacheKey, JSON.stringify({ keys: body.keys }), ttl);
  if (forceRefresh) {
    cache.put(cooldownKey, '1', 30);
  }
  return body.keys;
}

function verificarAssinaturaRs256Jwk_(signingInput, sigBytes, jwk) {
  if (!jwk || jwk.kty !== 'RSA' || (jwk.alg && jwk.alg !== 'RS256') || !jwk.n || !jwk.e) {
    return false;
  }
  const nBytes = base64UrlDecodeBytes_(jwk.n);
  const eBytes = base64UrlDecodeBytes_(jwk.e);
  const modulusLen = nBytes.length;
  if (modulusLen < 256 || !Array.isArray(sigBytes) || sigBytes.length !== modulusLen) {
    return false;
  }

  const n = bytesUnsignedParaBigInt_(nBytes);
  const e = bytesUnsignedParaBigInt_(eBytes);
  const s = bytesUnsignedParaBigInt_(sigBytes);
  if (n <= 0n || e < 3n || s <= 0n || s >= n) {
    return false;
  }

  const m = modPowBigInt_(s, e, n);
  const em = bigIntParaBytesUnsigned_(m, modulusLen);

  const signedDigest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(signingInput), Utilities.Charset.UTF_8);
  const digest = [];
  for (var d = 0; d < signedDigest.length; d++) {
    digest.push(signedDigest[d] < 0 ? signedDigest[d] + 256 : signedDigest[d]);
  }
  // DER DigestInfo prefix para SHA-256 (RFC 8017 Section 9.2)
  const digestInfoPrefix = [0x30, 0x31, 0x30, 0x0d, 0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01, 0x05, 0x00, 0x04, 0x20];
  const tLen = digestInfoPrefix.length + digest.length;
  const psLen = modulusLen - tLen - 3;
  if (psLen < 8) {
    return false;
  }

  const expected = [0x00, 0x01];
  for (var p = 0; p < psLen; p++) expected.push(0xff);
  expected.push(0x00);
  for (var a = 0; a < digestInfoPrefix.length; a++) expected.push(digestInfoPrefix[a]);
  for (var b = 0; b < digest.length; b++) expected.push(digest[b]);

  let diff = em.length ^ expected.length;
  for (var i = 0; i < expected.length; i++) {
    diff |= ((em[i] || 0) ^ expected[i]);
  }
  return diff === 0;
}

function validarClaimsFirebaseToken_(payload, projectIdEsperado, agoraSegundos) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('JWT_INVALIDO: Payload do token Firebase inválido.');
  }
  const projectId = String(projectIdEsperado || ODYSSEY_CONFIG.FIREBASE_PROJECT_ID || '').trim();
  const nowSec = agoraSegundos !== undefined ? Number(agoraSegundos) : Math.floor(Date.now() / 1000);
  const skew = Number(ODYSSEY_CONFIG.FIREBASE_CLOCK_SKEW_SEGUNDOS || 60);
  const issEsperado = 'https://securetoken.google.com/' + projectId;

  if (!projectId) {
    throw new Error('SEGURANCA_SEGREDO_AUSENTE: Projeto Firebase não configurado no backend.');
  }
  if (String(payload.aud || '') !== projectId) {
    throw new Error('JWT_AUD_INVALIDO: Audience do token Firebase não corresponde ao projeto.');
  }
  if (String(payload.iss || '') !== issEsperado) {
    throw new Error('JWT_ISS_INVALIDO: Emissor do token Firebase inválido.');
  }
  const exp = Number(payload.exp);
  if (!Number.isFinite(exp) || exp <= (nowSec - skew)) {
    throw new Error('SESSAO_EXPIRADA: Token Firebase expirado. Renove a sessão.');
  }
  const iat = Number(payload.iat);
  if (!Number.isFinite(iat) || iat > (nowSec + skew)) {
    throw new Error('JWT_IAT_INVALIDO: Data de emissão do token Firebase inválida.');
  }
  if (payload.auth_time !== undefined) {
    const authTime = Number(payload.auth_time);
    if (!Number.isFinite(authTime) || authTime > (nowSec + skew)) {
      throw new Error('JWT_AUTH_TIME_INVALIDO: Timestamp de autenticação inválido.');
    }
  }
  const sub = String(payload.sub || '').trim();
  if (!sub || sub.length > 128) {
    throw new Error('JWT_SUB_INVALIDO: Identificador Firebase (uid) ausente.');
  }
  if (payload.email_verified !== true) {
    throw new Error('AUTH_EMAIL_NAO_VERIFICADO: Seu e-mail precisa estar verificado no Firebase Authentication.');
  }
  const emailNorm = normalizarEmailUsuario_(payload.email);
  const provider = payload.firebase && payload.firebase.sign_in_provider;
  if (provider !== 'password') {
    throw new Error('AUTH_PROVEDOR_INVALIDO: Apenas login por e-mail e senha (Firebase Auth) é permitido.');
  }

  return {
    uid: sub,
    email: emailNorm,
    email_verified: true,
    name: String(payload.name || '').trim(),
    iat: iat,
    exp: exp,
    auth_time: payload.auth_time !== undefined ? Number(payload.auth_time) : iat,
    sign_in_provider: 'password'
  };
}

function verificarFirebaseIdToken_(idToken, opcoes) {
  const opts = opcoes || {};
  const token = String(idToken || '').trim();
  if (!token || token.length > 8192) {
    throw new Error('JWT_INVALIDO: ID Token Firebase ausente ou inválido.');
  }
  const partes = token.split('.');
  if (partes.length !== 3 || !partes[0] || !partes[1] || !partes[2]) {
    throw new Error('JWT_INVALIDO: Estrutura do ID Token Firebase inválida.');
  }

  let header;
  let payload;
  try {
    header = JSON.parse(base64UrlDecodeUtf8_(partes[0]));
    payload = JSON.parse(base64UrlDecodeUtf8_(partes[1]));
  } catch (eParse) {
    throw new Error('JWT_INVALIDO: Não foi possível decodificar o ID Token Firebase.');
  }

  if (!header || header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid.trim()) {
    throw new Error('JWT_ALG_INVALIDO: Algoritmo ou identificador de chave inválido no token.');
  }

  const kid = header.kid.trim();
  const sigBytes = base64UrlDecodeBytes_(partes[2]);
  const signingInput = partes[0] + '.' + partes[1];

  let chaves = obterChavesPublicasFirebase_(false);
  let jwk = chaves.find(function (k) { return k && k.kid === kid; });
  if (!jwk) {
    chaves = obterChavesPublicasFirebase_(true);
    jwk = chaves.find(function (k) { return k && k.kid === kid; });
  }
  if (!jwk) {
    throw new Error('JWT_CHAVE_DESCONHECIDA: Chave pública Firebase não encontrada para kid=' + kid);
  }

  if (!verificarAssinaturaRs256Jwk_(signingInput, sigBytes, jwk)) {
    throw new Error('JWT_ASSINATURA_INVALIDA: Assinatura criptográfica do ID Token Firebase inválida.');
  }

  const props = PropertiesService.getScriptProperties();
  const projectId = String(opts.projectId || props.getProperty(ODYSSEY_CONFIG.PROP_FIREBASE_PROJECT_ID) || ODYSSEY_CONFIG.FIREBASE_PROJECT_ID || '').trim();
  return validarClaimsFirebaseToken_(payload, projectId, opts.nowSec);
}

function validarPoliticaSenhaForte_(senha) {
  const s = typeof senha === 'string' ? senha : '';
  const minLen = ODYSSEY_CONFIG.SENHA_MIN_LENGTH || 8;
  const maxLen = ODYSSEY_CONFIG.SENHA_MAX_LENGTH || 128;
  if (s.length < minLen || s.length > maxLen) {
    throw new Error('VALIDACAO: A senha deve ter entre ' + minLen + ' e ' + maxLen + ' caracteres.');
  }
  if (!/[a-z]/.test(s) || !/[A-Z]/.test(s) || !/[0-9]/.test(s)) {
    throw new Error('VALIDACAO: A senha deve conter ao menos uma letra maiúscula, uma letra minúscula e um número.');
  }
  if (/^\s|\s$/.test(s)) {
    throw new Error('VALIDACAO: A senha não pode iniciar ou terminar com espaços.');
  }
  return s;
}

function normalizarDocumento_(doc) {
  return String(doc || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function validarCpfDigitos_(cpfRaw) {
  const dig = String(cpfRaw || '').replace(/[^0-9]/g, '');
  if (dig.length !== 11) {
    throw new Error('VALIDACAO: CPF inválido (deve conter exatamente 11 dígitos).');
  }
  if (/^(\d)\1{10}$/.test(dig)) {
    throw new Error('VALIDACAO: CPF inválido.');
  }
  let soma = 0;
  for (var i = 0; i < 9; i++) {
    soma += Number(dig.charAt(i)) * (10 - i);
  }
  let resto = soma % 11;
  const d1 = resto < 2 ? 0 : 11 - resto;
  if (d1 !== Number(dig.charAt(9))) {
    throw new Error('VALIDACAO: CPF inválido (dígito verificador incorreto).');
  }
  soma = 0;
  for (var j = 0; j < 10; j++) {
    soma += Number(dig.charAt(j)) * (11 - j);
  }
  resto = soma % 11;
  const d2 = resto < 2 ? 0 : 11 - resto;
  if (d2 !== Number(dig.charAt(10))) {
    throw new Error('VALIDACAO: CPF inválido (dígito verificador incorreto).');
  }
  return dig;
}

function validarDocumentoPassageiro_(docTipo, docNumero) {
  const tiposPermitidos = ['CPF', 'RG', 'PASSAPORTE', 'CERTIDAO_NASCIMENTO', 'SEM_DOCUMENTO'];
  const tipo = String(docTipo || '').trim().toUpperCase();
  if (tiposPermitidos.indexOf(tipo) === -1) {
    throw new Error('VALIDACAO: Tipo de documento inválido. Permitidos: ' + tiposPermitidos.join(', ') + '.');
  }
  const numeroBruto = String(docNumero || '').trim();
  const docNorm = normalizarDocumento_(numeroBruto);

  if (tipo === 'CPF') {
    validarObrigatorio_(numeroBruto, 'documento_numero');
    validarCpfDigitos_(numeroBruto);
    return { tipo: tipo, numero: numeroBruto, normalizado: docNorm };
  }
  if (tipo === 'RG' || tipo === 'PASSAPORTE') {
    validarObrigatorio_(numeroBruto, 'documento_numero');
    if (docNorm.length < 4) {
      throw new Error('VALIDACAO: Número de documento inválido para ' + tipo + '.');
    }
    return { tipo: tipo, numero: numeroBruto, normalizado: docNorm };
  }
  if (tipo === 'CERTIDAO_NASCIMENTO') {
    if (numeroBruto && docNorm.length < 3) {
      throw new Error('VALIDACAO: Número de certidão inválido.');
    }
    return { tipo: tipo, numero: numeroBruto, normalizado: docNorm };
  }
  // SEM_DOCUMENTO (ex.: menor sem CPF/documento no ato do pré-cadastro)
  return { tipo: 'SEM_DOCUMENTO', numero: '', normalizado: '' };
}

function hashDocumento_(docNormalizado) {
  const norm = String(docNormalizado || '').trim();
  if (!norm) return '';
  const pepper = obterSegredoObrigatorio_(ODYSSEY_CONFIG.PROP_DOC_PEPPER);
  return hmacSha256Hex_(norm, pepper);
}

function mascararDocumento_(docOriginal) {
  const str = String(docOriginal || '').trim();
  if (!str) return '';
  const limpo = str.replace(/[^0-9]/g, '');
  if (limpo.length === 11) {
    return '***.' + limpo.slice(3, 6) + '.' + limpo.slice(6, 9) + '-**';
  }
  if (limpo.length === 14) {
    return '**.' + limpo.slice(2, 5) + '.' + limpo.slice(5, 8) + '/****-' + limpo.slice(12, 14);
  }
  if (str.length <= 4) return '****';
  return '***' + str.slice(-4);
}

function mascararTelefone_(tel) {
  const dig = String(tel || '').replace(/[^0-9]/g, '');
  if (dig.length < 4) return '****';
  return '(**) *****-' + dig.slice(-4);
}

/**
 * Neutraliza textos iniciados por =, +, - ou @ (incluindo prefixos com espaços/controle)
 * para evitar formula injection no Google Sheets.
 */
function neutralizarFormulaSheets_(valor) {
  if (typeof valor !== 'string') return valor;
  const trimmedLeft = valor.replace(/^[\s\u0000-\u001F]+/, '');
  if (!trimmedLeft) return valor;
  const primeiro = trimmedLeft.charAt(0);
  if (primeiro === '=' || primeiro === '+' || primeiro === '-' || primeiro === '@') {
    return "'" + valor;
  }
  return valor;
}

function executarComLock_(fn) {
  if (_odysseyLockDepth > 0) {
    _odysseyLockDepth++;
    try {
      return fn();
    } finally {
      _odysseyLockDepth--;
    }
  }

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(ODYSSEY_CONFIG.LOCK_TIMEOUT_MS)) {
    throw new Error('CONCORRENCIA_TIMEOUT: Sistema ocupado, tente novamente em instantes.');
  }
  _odysseyLockDepth = 1;
  try {
    return fn();
  } finally {
    _odysseyLockDepth = 0;
    lock.releaseLock();
  }
}

function obterSpreadsheetProducao_() {
  const props = PropertiesService.getScriptProperties();
  const ssId = props.getProperty(ODYSSEY_CONFIG.PROP_SPREADSHEET_ID);
  if (!ssId) {
    throw new Error('Planilha de produção não inicializada. Execute inicializarBancoOdysseyTur().');
  }
  return SpreadsheetApp.openById(ssId);
}

function aplicarFormulasLinha_(ss, nomeAba, linha) {
  const schema = obterSchemaAba_(nomeAba);
  if (!schema.formulas) return;
  const sheet = ss.getSheetByName(nomeAba);
  Object.keys(schema.formulas).forEach(function (colKey) {
    const col = Number(colKey);
    const formula = schema.formulas[col].replace(/\{r\}/g, String(linha));
    sheet.getRange(linha, col).setFormula(formula);
  });
}

function parseDataSeguro_(valor) {
  if (!valor) return null;
  if (Object.prototype.toString.call(valor) === '[object Date]') {
    return isNaN(valor.getTime()) ? null : valor;
  }
  const d = new Date(valor);
  return isNaN(d.getTime()) ? null : d;
}

function paraValorDataPlanilha_(valor, tipoFormato) {
  if (valor === undefined || valor === null || valor === '') return '';
  if (tipoFormato === 'DATETIME') {
    const d = parseDataSeguro_(valor);
    return d || '';
  }
  if (tipoFormato === 'DATE') {
    if (Object.prototype.toString.call(valor) === '[object Date]' && !isNaN(valor.getTime())) {
      return valor;
    }
    const s = String(valor).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      const partes = s.split('-');
      return new Date(Number(partes[0]), Number(partes[1]) - 1, Number(partes[2]), 12, 0, 0);
    }
    const d2 = parseDataSeguro_(valor);
    return d2 || s;
  }
  return valor;
}

function roundMoeda_(valor) {
  const n = Number(valor);
  if (!Number.isFinite(n)) return 0;
  return Number((Math.round((n + Math.sign(n) * 1e-9) * 100) / 100).toFixed(2));
}

function paraCentavos_(valor, nomeCampo, permiteZero, permiteNegativo) {
  const n = Number(valor);
  if (!Number.isFinite(n)) {
    throw new Error('VALIDACAO: Valor monetário inválido para ' + (nomeCampo || 'valor') + '.');
  }
  const escalado = n * 100;
  const cents = Math.round(escalado);
  if (Math.abs(escalado - cents) > 1e-6) {
    throw new Error('VALIDACAO: Sub-centavos não permitidos em ' + (nomeCampo || 'valor') + ' -> ' + valor);
  }
  if (!permiteNegativo) {
    if (permiteZero ? cents < 0 : cents <= 0) {
      throw new Error('VALIDACAO: Valor inválido para ' + (nomeCampo || 'valor') + ' -> ' + valor);
    }
  }
  return cents;
}

function deCentavos_(centavos) {
  const c = Math.trunc(Number(centavos) || 0);
  return Number((c / 100).toFixed(2));
}

function validarObrigatorio_(valor, nomeCampo) {
  if (valor === undefined || valor === null || String(valor).trim() === '') {
    throw new Error('VALIDACAO: Campo obrigatório ausente -> ' + nomeCampo);
  }
}

function validarNumeroPositivo_(valor, nomeCampo, permiteZero) {
  const n = Number(valor);
  if (!Number.isFinite(n) || (permiteZero ? n < 0 : n <= 0)) {
    throw new Error('VALIDACAO: Valor inválido para ' + nomeCampo + ' -> ' + valor);
  }
  return n;
}

function validarInteiroEstrito_(valor, nomeCampo, minimo) {
  const n = Number(valor);
  const minVal = minimo !== undefined ? minimo : 0;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < minVal) {
    throw new Error('VALIDACAO: Valor inteiro inválido para ' + nomeCampo + ' -> ' + valor);
  }
  return n;
}

function tamanhoBytesUtf8_(texto) {
  const str = String(texto || '');
  try {
    if (typeof Utilities !== 'undefined' && Utilities.newBlob) {
      return Utilities.newBlob(str, 'text/plain;charset=utf-8').getBytes().length;
    }
  } catch (e) {}
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return str.length;
}

function mascararTextoSensivelParaLog_(texto) {
  let s = String(texto || '');
  s = s.replace(/eyJ[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+/g, '[JWT_PROTEGIDO]');
  s = s.replace(/pbkdf2_sha256\$\d+\$[A-Fa-f0-9]+/g, '[HASH_SENHA_PROTEGIDO]');
  s = s.replace(/\b(session_token|id_token|token|nonce|pepper|secret|authorization|senha|password|senha_hash|senha_salt|nova_senha)\s*[:=]\s*["']?([^\s"',}]+)/gi, '$1=[PROTEGIDO]');
  s = s.replace(/\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b/g, '[CPF_PROTEGIDO]');
  return s;
}

function ehChaveSensivelAuditoria_(chave) {
  const k = String(chave || '').toLowerCase();
  const exatas = [
    'cpf_numero', 'documento_numero', 'telefone_whatsapp', 'telefone_contato',
    'contato_emergencia_telefone', 'observacao_sensivel_restrita',
    'dados_bancarios_pix', 'token_hash', 'nonce_hash', 'id_token', 'session_token',
    'jti_hash_origem', 'senha', 'nova_senha', 'senha_atual', 'senha_hash', 'senha_salt', 'password'
  ];
  if (exatas.indexOf(k) !== -1) return true;
  return /(token|secret|pepper|senha|password|salt|cpf|documento|telefone|celular|pix|bancari|sensivel|nonce)/.test(k) &&
    k.indexOf('mascarad') === -1 && k.indexOf('tipo_') === -1 && k.indexOf('possui_') === -1;
}

function sanitizarObjetoParaAuditoria_(valor, profundidade) {
  const nivel = profundidade || 0;
  if (valor === null || valor === undefined) return valor;
  if (nivel > 5) return '[TRUNCADO]';

  if (Object.prototype.toString.call(valor) === '[object Date]') {
    return isNaN(valor.getTime()) ? '' : valor.toISOString();
  }
  if (typeof valor !== 'object') {
    if (typeof valor === 'string' && valor.length > 400) {
      return valor.slice(0, 400) + '...';
    }
    return valor;
  }

  if (Array.isArray(valor)) {
    return valor.slice(0, 50).map(function (item) {
      return sanitizarObjetoParaAuditoria_(item, nivel + 1);
    });
  }

  const out = {};
  Object.keys(valor).forEach(function (k) {
    if (k === '_linha') return;
    if (ehChaveSensivelAuditoria_(k)) {
      out[k] = '[PROTEGIDO]';
    } else {
      out[k] = sanitizarObjetoParaAuditoria_(valor[k], nivel + 1);
    }
  });
  return out;
}
