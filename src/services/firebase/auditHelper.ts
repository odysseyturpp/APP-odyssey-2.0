import { resolveEffectivePermissions } from '../../lib/odyssey/users';
import { MASTER_OWNER_EMAIL, cleanText, generateId, normalizeEmail, sha256Hex } from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyAuthContext,
  type OdysseyStore,
  type OdysseyStoreTransaction,
} from './storeAdapter';
import type { AuthUsuario, PerfilUsuario, PermissaoSistema } from '../../types/odyssey';

export interface AuditActor {
  id: string;
  uid: string;
  email: string;
}

export async function requireAuthenticatedActor(
  store: OdysseyStore,
  requiredPermission?: PermissaoSistema
): Promise<{ auth: OdysseyAuthContext; user: AuthUsuario; actor: AuditActor }> {
  const auth = await store.getAuthContext();
  if (!auth || !auth.uid || !auth.email) {
    throw new OdysseyServiceError(
      'AUTH_NAO_AUTENTICADO',
      'Usuário não autenticado no Firebase Authentication.'
    );
  }
  if (!auth.emailVerified) {
    throw new OdysseyServiceError(
      'AUTH_EMAIL_NAO_VERIFICADO',
      'Seu e-mail ainda não foi verificado no Firebase Authentication.'
    );
  }
  let user = auth.usuario ?? null;
  if (!user) {
    const emailNorm = normalizeEmail(auth.email);
    const idx = await store.getDoc<{ id_usuario?: string }>(
      'auth_uid_index',
      auth.uid
    );
    let userDoc: Record<string, unknown> | null = idx?.id_usuario
      ? await store.getDoc<Record<string, unknown>>('usuarios', idx.id_usuario)
      : null;
    if (!userDoc) {
      const byEmail = await store.listDocs<Record<string, unknown>>('usuarios', {
        filters: [{ field: 'email', op: '==', value: emailNorm }],
        limitCount: 5,
      });
      userDoc = byEmail[0] ?? null;
    }
    if (userDoc && userDoc.ativo && normalizeEmail(userDoc.email) === emailNorm) {
      const perfil = userDoc.perfil as PerfilUsuario;
      if (perfil === 'PROPRIETARIO_MASTER' && emailNorm !== MASTER_OWNER_EMAIL) {
        throw new OdysseyServiceError(
          'MASTER_PROTEGIDO',
          'Perfil Proprietário Master restrito exclusivamente à conta oficial.'
        );
      }
      user = {
        id: String(userDoc.id),
        nome_completo: String(userDoc.nome_completo || ''),
        username: String(userDoc.username || ''),
        email: String(userDoc.email || emailNorm),
        perfil,
        permissoes: resolveEffectivePermissions(
          perfil,
          String(userDoc.permissoes_customizadas_json || '')
        ),
      };
    }
  }
  if (!user) {
    throw new OdysseyServiceError(
      'AUTH_NAO_AUTORIZADO',
      'Usuário autenticado não possui perfil ativo liberado no sistema.'
    );
  }
  if (requiredPermission && !checkPermissionOnUser(user, requiredPermission)) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      `Permissão insuficiente para esta operação (${requiredPermission}).`
    );
  }
  return {
    auth,
    user,
    actor: {
      id: user.id,
      uid: auth.uid,
      email: auth.email.toLowerCase(),
    },
  };
}

export async function appendAuditRecord(
  store: OdysseyStore,
  tx: OdysseyStoreTransaction | null,
  actor: AuditActor,
  params: {
    acao: string;
    aba_entidade: string;
    id_entidade: string;
    motivo?: string;
    dados_antes?: unknown;
    dados_depois?: unknown;
  }
): Promise<void> {
  const nowIso = store.nowIso();
  const auditId = generateId('aud');
  const serialize = (val: unknown): string => {
    if (val === undefined || val === null) return '';
    try {
      return JSON.stringify(val).slice(0, 7900);
    } catch {
      return cleanText(String(val), 7900);
    }
  };

  let hashAnterior = 'GENESIS';
  if (!tx) {
    const recent = await store.listDocs<{
      id: string;
      hash_atual?: string;
      data_hora?: string;
    }>('auditoria', { limitCount: 100 });
    recent.sort((a, b) =>
      String(b.data_hora || '').localeCompare(String(a.data_hora || ''))
    );
    if (recent[0]?.hash_atual) {
      hashAnterior = String(recent[0].hash_atual);
    }
  } else {
    // Dentro de transação, evita listDocs (não suportado após/durante tx) e encadeia via hash determinístico por timestamp
    hashAnterior = 'TX_ATOMIC';
  }

  const antesStr = serialize(params.dados_antes);
  const depoisStr = serialize(params.dados_depois);
  const canonical = [
    auditId,
    actor.id,
    actor.uid,
    actor.email,
    params.acao,
    params.aba_entidade,
    params.id_entidade,
    cleanText(params.motivo, 500),
    antesStr,
    depoisStr,
    hashAnterior,
    nowIso,
  ].join('|');

  const hashAtual = await sha256Hex(canonical);

  const payload = {
    id: auditId,
    usuario_id: actor.id,
    usuario_uid: actor.uid,
    usuario_email: actor.email,
    acao: cleanText(params.acao, 80) || 'OPERACAO',
    aba_entidade: cleanText(params.aba_entidade, 80) || 'SISTEMA',
    id_entidade: cleanText(params.id_entidade, 128) || 'GLOBAL',
    motivo: cleanText(params.motivo, 500),
    dados_antes: antesStr,
    dados_depois: depoisStr,
    hash_anterior: hashAnterior,
    hash_atual: hashAtual,
    data_hora: nowIso,
    createdAt: store.serverTimestampValue(),
  };

  if (tx) {
    await tx.setDoc('auditoria', auditId, payload);
  } else {
    await store.setDoc('auditoria', auditId, payload);
  }
}

export async function createNotification(
  store: OdysseyStore,
  params: {
    id?: string;
    tipo: string;
    titulo: string;
    mensagem?: string;
    severidade: 'INFO' | 'ALTA' | 'MEDIA' | 'BAIXA' | 'CRITICA';
    destino_rota?: string;
    id_referencia?: string;
  }
): Promise<void> {
  const id = params.id || generateId('ntf');
  await store.setDoc('notificacoes', id, {
    id,
    tipo: cleanText(params.tipo, 60),
    titulo: cleanText(params.titulo, 200),
    mensagem: cleanText(params.mensagem, 1000),
    severidade: params.severidade,
    destino_rota: cleanText(params.destino_rota, 80),
    id_referencia: cleanText(params.id_referencia, 128),
    lida: false,
    createdAt: store.serverTimestampValue(),
    updatedAt: store.serverTimestampValue(),
  });
}
