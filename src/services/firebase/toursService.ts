import { fromCentavos, toCentavos } from '../../lib/odyssey/money';
import type {
  PasseioCatalogoRegistro,
  SalvarPasseioPayload,
} from '../../types/odyssey';
import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import { assertNonEmpty, cleanText, generateId } from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';

interface ServicoCatalogoDoc {
  id: string;
  titulo: string;
  categoria?: string;
  destino?: string;
  uf?: string;
  duracao_horas?: number;
  inclui_transporte?: boolean;
  id_fornecedor?: string;
  preco_venda_centavos: number;
  custo_neto_centavos?: number;
  descricao?: string;
  observacoes?: string;
  status: 'ATIVO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

function toPasseioDto(
  doc: ServicoCatalogoDoc,
  fornMap: Map<string, string>,
  canFinance: boolean
): PasseioCatalogoRegistro {
  return {
    id: doc.id,
    titulo: doc.titulo,
    categoria: doc.categoria || 'PASSEIO',
    destino: doc.destino || '',
    uf: doc.uf || '',
    duracao_horas:
      doc.duracao_horas !== undefined && doc.duracao_horas !== null
        ? Number(doc.duracao_horas)
        : undefined,
    inclui_transporte: Boolean(doc.inclui_transporte),
    id_fornecedor: doc.id_fornecedor || '',
    fornecedor_nome: doc.id_fornecedor
      ? fornMap.get(doc.id_fornecedor) || ''
      : '',
    preco_venda: fromCentavos(doc.preco_venda_centavos),
    custo_neto: canFinance ? fromCentavos(doc.custo_neto_centavos ?? 0) : undefined,
    descricao: doc.descricao || '',
    observacoes: doc.observacoes || '',
    status: doc.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
    criado_em: doc.createdAt || '',
    atualizado_em: doc.updatedAt || '',
  };
}

export async function listarPasseios(
  store: OdysseyStore
): Promise<PasseioCatalogoRegistro[]> {
  const { user } = await requireAuthenticatedActor(store);
  if (
    !checkPermissionOnUser(user, 'produtos:ler') &&
    !checkPermissionOnUser(user, 'excursoes:ler')
  ) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      'Você não possui permissão para consultar o catálogo de passeios.'
    );
  }
  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');

  const [servicos, fornecedores] = await Promise.all([
    store.listDocs<ServicoCatalogoDoc>('servicos', { limitCount: 500 }),
    store.listDocs<{
      id: string;
      razao_social_ou_nome?: string;
      nome_fantasia?: string;
    }>('fornecedores', { limitCount: 500 }),
  ]);

  const fornMap = new Map(
    fornecedores.map((f) => [
      f.id,
      f.nome_fantasia || f.razao_social_ou_nome || 'Fornecedor',
    ])
  );

  return servicos
    .map((doc) => toPasseioDto(doc, fornMap, canFinance))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
}

export async function salvarPasseio(
  store: OdysseyStore,
  payload: SalvarPasseioPayload
): Promise<PasseioCatalogoRegistro> {
  const { user, actor } = await requireAuthenticatedActor(store);
  if (
    !checkPermissionOnUser(user, 'produtos:escrever') &&
    !checkPermissionOnUser(user, 'excursoes:escrever')
  ) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      'Você não possui permissão para cadastrar ou editar passeios.'
    );
  }

  const titulo = assertNonEmpty(payload.titulo, 'Título do passeio').slice(0, 180);
  const precoCent = toCentavos(payload.preco_venda);
  if (precoCent < 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_PRECO',
      'O valor de venda do passeio não pode ser negativo.'
    );
  }
  const custoCent =
    payload.custo_neto !== undefined ? toCentavos(payload.custo_neto) : 0;
  if (custoCent < 0) {
    throw new OdysseyServiceError(
      'VALIDACAO_CUSTO',
      'O custo neto do passeio não pode ser negativo.'
    );
  }

  const existing = payload.id
    ? await store.getDoc<ServicoCatalogoDoc>('servicos', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Passeio não encontrado.');
  }

  const id = existing ? existing.id : generateId('pas');
  const nowTs = store.serverTimestampValue();
  const duracaoHoras =
    payload.duracao_horas !== undefined &&
    payload.duracao_horas !== null &&
    Number.isFinite(Number(payload.duracao_horas))
      ? Math.max(0, Math.round(Number(payload.duracao_horas)))
      : existing?.duracao_horas ?? 0;

  const docData: Record<string, unknown> = {
    id,
    titulo,
    categoria: cleanText(payload.categoria || existing?.categoria || 'PASSEIO', 60),
    destino: cleanText(payload.destino ?? existing?.destino, 160),
    uf: cleanText(payload.uf ?? existing?.uf, 10).toUpperCase(),
    duracao_horas: duracaoHoras,
    inclui_transporte:
      payload.inclui_transporte ?? existing?.inclui_transporte ?? false,
    id_fornecedor: cleanText(
      payload.id_fornecedor ?? existing?.id_fornecedor,
      128
    ),
    preco_venda_centavos: precoCent,
    custo_neto_centavos:
      payload.custo_neto !== undefined
        ? custoCent
        : existing?.custo_neto_centavos ?? 0,
    descricao: cleanText(payload.descricao ?? existing?.descricao, 1000),
    observacoes: cleanText(payload.observacoes ?? existing?.observacoes, 1000),
    status: payload.status === 'INATIVO' ? 'INATIVO' : 'ATIVO',
    updatedAt: nowTs,
  };

  if (existing) {
    if (existing.createdAt) {
      docData.createdAt = existing.createdAt;
    }
    await store.setDoc('servicos', id, docData);
  } else {
    docData.createdAt = nowTs;
    await store.setDoc('servicos', id, docData);
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'ATUALIZAR_PASSEIO' : 'CRIAR_PASSEIO',
    aba_entidade: 'PASSEIOS',
    id_entidade: id,
    motivo: titulo,
    dados_depois: { id, titulo, destino: docData.destino },
  });

  const canFinance = checkPermissionOnUser(user, 'financeiro:ler');
  let fornNome = '';
  if (docData.id_fornecedor) {
    const forn = await store.getDoc<{
      razao_social_ou_nome?: string;
      nome_fantasia?: string;
    }>('fornecedores', String(docData.id_fornecedor));
    fornNome = forn?.nome_fantasia || forn?.razao_social_ou_nome || '';
  }
  const fornMap = new Map<string, string>(
    docData.id_fornecedor ? [[String(docData.id_fornecedor), fornNome]] : []
  );

  return toPasseioDto(docData as unknown as ServicoCatalogoDoc, fornMap, canFinance);
}

export async function excluirPasseio(
  store: OdysseyStore,
  id_passeio: string
): Promise<{ ok: boolean; id: string }> {
  const { user, actor } = await requireAuthenticatedActor(store);
  if (
    !checkPermissionOnUser(user, 'produtos:escrever') &&
    !checkPermissionOnUser(user, 'excursoes:escrever')
  ) {
    throw new OdysseyServiceError(
      'PERMISSAO_NEGADA',
      'Você não possui permissão para excluir passeios.'
    );
  }

  const existing = await store.getDoc<ServicoCatalogoDoc>('servicos', id_passeio);
  if (!existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Passeio não encontrado.');
  }

  const [linkedServicos, produtos] = await Promise.all([
    store.listDocs<{ id: string }>('excursao_servicos', {
      filters: [{ field: 'id_servico_catalogo', op: '==', value: id_passeio }],
      limitCount: 25,
    }),
    store.listDocs<{ id: string; passeios_inclusos?: Array<{ id: string }> }>(
      'produtos',
      { limitCount: 500 }
    ),
  ]);

  const linkedProdutos = produtos.filter(
    (p) =>
      Array.isArray(p.passeios_inclusos) &&
      p.passeios_inclusos.some((ref) => ref.id === id_passeio)
  );

  if (linkedServicos.length > 0 || linkedProdutos.length > 0) {
    throw new OdysseyServiceError(
      'REGISTRO_VINCULADO',
      `Este passeio possui vínculos ativos (${linkedServicos.length} em excursões e ${linkedProdutos.length} em pacotes) e não pode ser excluído fisicamente. Altere o status para INATIVO.`
    );
  }

  await store.deleteDoc('servicos', id_passeio);
  await appendAuditRecord(store, null, actor, {
    acao: 'EXCLUIR_PASSEIO',
    aba_entidade: 'PASSEIOS',
    id_entidade: id_passeio,
    motivo: existing.titulo,
    dados_antes: existing,
  });

  return { ok: true, id: id_passeio };
}
