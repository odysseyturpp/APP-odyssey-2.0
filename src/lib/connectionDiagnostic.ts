import { firebaseConfig } from './firebase';
import { odysseyClient, OdysseyServiceError, type OdysseyClient } from '../services/odysseyClient';
import type { FirebaseHealthEnvelope } from '../types/odyssey';

export type ConnectionDiagnosticCategory =
  | 'conectado'
  | 'configuracao_ausente'
  | 'falha_rede'
  | 'erro_auth'
  | 'erro_firestore'
  | 'erro_backend';

export interface ConnectionDiagnosticViewModel {
  ok: boolean;
  category: ConnectionDiagnosticCategory;
  badgeLabel: string;
  message: string;
  projectId: string;
  databaseId: string;
  health?: FirebaseHealthEnvelope;
}

const CATEGORY_LABELS: Record<ConnectionDiagnosticCategory, string> = {
  conectado: 'Conexão confirmada',
  configuracao_ausente: 'Configuração ausente',
  falha_rede: 'Falha de rede',
  erro_auth: 'Autenticação pendente',
  erro_firestore: 'Erro no Cloud Firestore',
  erro_backend: 'Erro na validação',
};

function hasValidatedHealthPayload(
  health: FirebaseHealthEnvelope | undefined
): health is FirebaseHealthEnvelope {
  return Boolean(
    health &&
      health.ok === true &&
      typeof health.servico === 'string' &&
      health.servico.trim().length > 0 &&
      typeof health.versao === 'string' &&
      health.versao.trim().length > 0 &&
      typeof health.timestamp === 'string' &&
      health.timestamp.trim().length > 0
  );
}

export function getDiagnosticBadgeLabel(
  category: ConnectionDiagnosticCategory
): string {
  return CATEGORY_LABELS[category];
}

export function buildDiagnosticFromConfigOrError(
  error: unknown
): ConnectionDiagnosticViewModel {
  const projectId = firebaseConfig.projectId || '';
  const databaseId = firebaseConfig.firestoreDatabaseId || '';

  if (!projectId || !firebaseConfig.apiKey) {
    return {
      ok: false,
      category: 'configuracao_ausente',
      badgeLabel: CATEGORY_LABELS.configuracao_ausente,
      message:
        'Configuração do Firebase ausente em firebase-applet-config.json.',
      projectId,
      databaseId,
    };
  }

  if (error instanceof OdysseyServiceError) {
    const category: ConnectionDiagnosticCategory =
      error.code.startsWith('AUTH_')
        ? 'erro_auth'
        : error.code === 'FIREBASE_NAO_DISPONIVEL'
          ? 'erro_firestore'
          : 'erro_backend';
    return {
      ok: false,
      category,
      badgeLabel: CATEGORY_LABELS[category],
      message: error.message,
      projectId,
      databaseId,
    };
  }

  return {
    ok: false,
    category: 'falha_rede',
    badgeLabel: CATEGORY_LABELS.falha_rede,
    message:
      error instanceof Error
        ? error.message
        : 'Não foi possível verificar a conexão com o Firebase.',
    projectId,
    databaseId,
  };
}

export async function executeConnectionDiagnostic(
  client: Pick<OdysseyClient, 'diagnoseConnection'> = odysseyClient
): Promise<ConnectionDiagnosticViewModel> {
  const projectId = firebaseConfig.projectId || '';
  const databaseId = firebaseConfig.firestoreDatabaseId || '';

  if (!projectId || !firebaseConfig.apiKey) {
    return buildDiagnosticFromConfigOrError(null);
  }

  try {
    const result = await client.diagnoseConnection();
    const healthValid = result.ok && hasValidatedHealthPayload(result.health);
    if (healthValid) {
      return {
        ok: true,
        category: 'conectado',
        badgeLabel: CATEGORY_LABELS.conectado,
        message: result.message,
        projectId,
        databaseId,
        health: result.health,
      };
    }

    const mappedCategory: ConnectionDiagnosticCategory =
      result.category === 'AUTH'
        ? 'erro_auth'
        : result.category === 'FIRESTORE'
          ? 'erro_firestore'
          : result.category === 'CONFIG'
            ? 'configuracao_ausente'
            : 'falha_rede';

    return {
      ok: false,
      category: mappedCategory,
      badgeLabel: CATEGORY_LABELS[mappedCategory],
      message: result.message,
      projectId,
      databaseId,
    };
  } catch (err) {
    return buildDiagnosticFromConfigOrError(err);
  }
}
