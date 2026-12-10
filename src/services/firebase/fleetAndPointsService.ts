import { appendAuditRecord, requireAuthenticatedActor } from './auditHelper';
import {
  cleanText,
  generateId,
  maskDocument,
  normalizeEmail,
} from './helpers';
import {
  OdysseyServiceError,
  checkPermissionOnUser,
  type OdysseyStore,
} from './storeAdapter';
import type {
  FornecedorRegistro,
  PontoEmbarqueRegistro,
  SalvarFornecedorPayload,
  SalvarPontoEmbarquePayload,
  SalvarVeiculoPayload,
  VeiculoRegistro,
} from '../../types/odyssey';

interface FornecedorDoc {
  id: string;
  razao_social_ou_nome: string;
  nome_fantasia?: string;
  tipo_pessoa: 'PJ' | 'PF';
  documento_mascarado?: string;
  categoria?: string;
  telefone_principal?: string;
  email?: string;
  cidade_uf?: string;
  observacoes?: string;
  status: 'ATIVO' | 'INATIVO' | 'BLOQUEADO';
  createdAt?: string;
  updatedAt?: string;
}

interface FornecedorSensivelDoc {
  id: string;
  id_fornecedor: string;
  documento_numero?: string;
  dados_bancarios_pix?: string;
  updatedAt?: string;
}

interface VeiculoDoc {
  id: string;
  id_fornecedor?: string;
  codigo_modelo?: string;
  nome_identificacao: string;
  tipo_transporte: string;
  capacidade_legal_passageiros: number;
  qtd_assentos_fisicos_passageiros: number;
  qtd_assentos_tripulacao_cabine?: number;
  qtd_andares?: number;
  layout_mapa_json?: string;
  possui_ar_condicionado?: boolean;
  possui_sanitario?: boolean;
  possui_wifi?: boolean;
  placa?: string;
  observacoes?: string;
  status: 'ATIVO' | 'MANUTENCAO' | 'EM_MANUTENCAO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

interface PontoEmbarqueDoc {
  id: string;
  nome_ponto: string;
  cidade: string;
  uf: string;
  endereco_completo?: string;
  ponto_referencia?: string;
  link_mapa?: string;
  status: 'ATIVO' | 'INATIVO';
  createdAt?: string;
  updatedAt?: string;
}

export async function listarFornecedores(
  store: OdysseyStore
): Promise<FornecedorRegistro[]> {
  const { user } = await requireAuthenticatedActor(store, 'cadastros:ler');
  const docs = await store.listDocs<FornecedorDoc>('fornecedores', {
    limitCount: 400,
  });

  const canReadBankOrDoc =
    checkPermissionOnUser(user, 'financeiro:ler') ||
    checkPermissionOnUser(user, 'clientes:documento_completo');

  let sensiveisById = new Map<string, FornecedorSensivelDoc>();
  if (canReadBankOrDoc) {
    const sensiveis = await store.listDocs<FornecedorSensivelDoc>(
      'fornecedores_sensivel',
      { limitCount: 400 }
    );
    sensiveisById = new Map(sensiveis.map((s) => [s.id_fornecedor, s]));
  }

  return docs
    .map((d): FornecedorRegistro => {
      const sens = sensiveisById.get(d.id);
      return {
        ...d,
        ...(sens?.documento_numero ? { documento_numero: sens.documento_numero } : {}),
        ...(sens?.dados_bancarios_pix ? { dados_bancarios_pix: sens.dados_bancarios_pix } : {}),
      };
    })
    .sort((a, b) =>
      a.razao_social_ou_nome.localeCompare(b.razao_social_ou_nome, 'pt-BR')
    );
}

export async function salvarFornecedor(
  store: OdysseyStore,
  payload: SalvarFornecedorPayload
): Promise<FornecedorRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'cadastros:escrever');
  const razao = cleanText(payload.razao_social_ou_nome, 180);
  if (!razao) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe a razão social ou nome do fornecedor.'
    );
  }

  const existing = payload.id
    ? await store.getDoc<FornecedorDoc>('fornecedores', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Fornecedor não encontrado.'
    );
  }

  const id = existing?.id || generateId('forn');
  const ts = store.serverTimestampValue();
  const docNum = cleanText(payload.documento_numero, 40);
  const maskedDoc = docNum
    ? maskDocument(docNum)
    : existing?.documento_mascarado || '';

  const docData: FornecedorDoc = {
    id,
    razao_social_ou_nome: razao,
    nome_fantasia: cleanText(payload.nome_fantasia, 180),
    tipo_pessoa: payload.tipo_pessoa === 'PF' ? 'PF' : 'PJ',
    documento_mascarado: maskedDoc,
    categoria: cleanText(payload.categoria || 'GERAL', 60),
    telefone_principal: cleanText(payload.telefone_principal, 40),
    email: normalizeEmail(payload.email),
    cidade_uf: cleanText(payload.cidade_uf, 100),
    observacoes: cleanText(payload.observacoes, 1000),
    status: payload.status || existing?.status || 'ATIVO',
  };

  if (existing) {
    const { id: _ignoreId, ...patch } = docData;
    await store.updateDoc('fornecedores', id, {
      ...patch,
      updatedAt: ts,
    });
  } else {
    await store.setDoc('fornecedores', id, {
      ...docData,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  if (docNum || payload.dados_bancarios_pix !== undefined) {
    const prevSens = await store.getDoc<FornecedorSensivelDoc>(
      'fornecedores_sensivel',
      id
    );
    await store.setDoc('fornecedores_sensivel', id, {
      id,
      id_fornecedor: id,
      documento_numero: docNum || prevSens?.documento_numero || '',
      dados_bancarios_pix:
        payload.dados_bancarios_pix !== undefined
          ? cleanText(payload.dados_bancarios_pix, 300)
          : prevSens?.dados_bancarios_pix || '',
      updatedAt: ts,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'EDITAR_FORNECEDOR' : 'CRIAR_FORNECEDOR',
    aba_entidade: 'FORNECEDORES',
    id_entidade: id,
    motivo: razao,
    dados_antes: existing,
    dados_depois: docData,
  });

  return {
    ...docData,
    ...(docNum ? { documento_numero: docNum } : {}),
    ...(payload.dados_bancarios_pix
      ? { dados_bancarios_pix: cleanText(payload.dados_bancarios_pix, 300) }
      : {}),
  };
}

export async function listarVeiculos(
  store: OdysseyStore
): Promise<VeiculoRegistro[]> {
  await requireAuthenticatedActor(store, 'cadastros:ler');
  const [veiculos, fornecedores] = await Promise.all([
    store.listDocs<VeiculoDoc>('veiculos', { limitCount: 300 }),
    store.listDocs<FornecedorDoc>('fornecedores', { limitCount: 300 }),
  ]);
  const fornMap = new Map(
    fornecedores.map((f) => [
      f.id,
      f.nome_fantasia || f.razao_social_ou_nome,
    ])
  );

  return veiculos
    .map((v): VeiculoRegistro => ({
      ...v,
      fornecedor_nome: v.id_fornecedor ? fornMap.get(v.id_fornecedor) || '' : '',
    }))
    .sort((a, b) =>
      a.nome_identificacao.localeCompare(b.nome_identificacao, 'pt-BR')
    );
}

export async function salvarVeiculo(
  store: OdysseyStore,
  payload: SalvarVeiculoPayload
): Promise<VeiculoRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'cadastros:escrever');
  const nome = cleanText(payload.nome_identificacao, 160);
  if (!nome) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe o nome de identificação do veículo.'
    );
  }
  const capLegal = Math.trunc(Number(payload.capacidade_legal_passageiros));
  const qtdAssentos = Math.trunc(Number(payload.qtd_assentos_fisicos_passageiros));
  if (!Number.isInteger(capLegal) || capLegal < 1 || capLegal > 200) {
    throw new OdysseyServiceError(
      'VALIDACAO_CAPACIDADE',
      'Capacidade legal deve ser um inteiro entre 1 e 200.'
    );
  }
  if (!Number.isInteger(qtdAssentos) || qtdAssentos < 1 || qtdAssentos > 200) {
    throw new OdysseyServiceError(
      'VALIDACAO_ASSENTOS',
      'Quantidade de assentos físicos deve ser um inteiro entre 1 e 200.'
    );
  }

  const existing = payload.id
    ? await store.getDoc<VeiculoDoc>('veiculos', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError('NAO_ENCONTRADO', 'Veículo não encontrado.');
  }

  const id = existing?.id || generateId('vei');
  const ts = store.serverTimestampValue();
  const layoutStr =
    typeof payload.layout_mapa_json === 'string'
      ? cleanText(payload.layout_mapa_json, 15900)
      : Array.isArray(payload.layout_mapa_json)
        ? cleanText(JSON.stringify(payload.layout_mapa_json), 15900)
        : existing?.layout_mapa_json || '';

  const docData: VeiculoDoc = {
    id,
    id_fornecedor: cleanText(payload.id_fornecedor, 128),
    codigo_modelo: cleanText(payload.codigo_modelo, 80),
    nome_identificacao: nome,
    tipo_transporte: cleanText(payload.tipo_transporte || 'ONIBUS_EXECUTIVO', 60),
    capacidade_legal_passageiros: capLegal,
    qtd_assentos_fisicos_passageiros: qtdAssentos,
    qtd_assentos_tripulacao_cabine: Math.max(
      0,
      Math.trunc(Number(payload.qtd_assentos_tripulacao_cabine ?? 0))
    ),
    qtd_andares: Math.max(1, Math.trunc(Number(payload.qtd_andares ?? 1))),
    layout_mapa_json: layoutStr,
    possui_ar_condicionado: Boolean(payload.possui_ar_condicionado ?? true),
    possui_sanitario: Boolean(payload.possui_sanitario ?? true),
    possui_wifi: Boolean(payload.possui_wifi ?? false),
    status: payload.status || existing?.status || 'ATIVO',
  };

  if (existing) {
    const { id: _ignoreId, ...patch } = docData;
    await store.updateDoc('veiculos', id, { ...patch, updatedAt: ts });
  } else {
    await store.setDoc('veiculos', id, {
      ...docData,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'EDITAR_VEICULO' : 'CRIAR_VEICULO',
    aba_entidade: 'VEICULOS',
    id_entidade: id,
    motivo: nome,
    dados_antes: existing,
    dados_depois: docData,
  });

  return docData as VeiculoRegistro;
}

export async function listarPontosEmbarque(
  store: OdysseyStore
): Promise<PontoEmbarqueRegistro[]> {
  await requireAuthenticatedActor(store, 'cadastros:ler');
  const docs = await store.listDocs<PontoEmbarqueDoc>('pontos_embarque', {
    limitCount: 300,
  });
  return (docs as unknown as PontoEmbarqueRegistro[]).sort((a, b) =>
    a.nome_ponto.localeCompare(b.nome_ponto, 'pt-BR')
  );
}

export async function salvarPontoEmbarque(
  store: OdysseyStore,
  payload: SalvarPontoEmbarquePayload
): Promise<PontoEmbarqueRegistro> {
  const { actor } = await requireAuthenticatedActor(store, 'cadastros:escrever');
  const nome = cleanText(payload.nome_ponto, 160);
  const cidade = cleanText(payload.cidade, 100);
  const uf = cleanText(payload.uf, 10).toUpperCase();
  if (!nome || !cidade || !uf) {
    throw new OdysseyServiceError(
      'VALIDACAO_OBRIGATORIA',
      'Informe nome do ponto, cidade e UF.'
    );
  }

  const existing = payload.id
    ? await store.getDoc<PontoEmbarqueDoc>('pontos_embarque', payload.id)
    : null;
  if (payload.id && !existing) {
    throw new OdysseyServiceError(
      'NAO_ENCONTRADO',
      'Ponto de embarque não encontrado.'
    );
  }

  const id = existing?.id || generateId('pte');
  const ts = store.serverTimestampValue();
  const docData: PontoEmbarqueDoc = {
    id,
    nome_ponto: nome,
    cidade,
    uf,
    endereco_completo: cleanText(payload.endereco_completo, 300),
    ponto_referencia: cleanText(payload.ponto_referencia, 200),
    link_mapa: cleanText(payload.link_mapa, 500),
    status: payload.status || existing?.status || 'ATIVO',
  };

  if (existing) {
    const { id: _ignoreId, ...patch } = docData;
    await store.updateDoc('pontos_embarque', id, { ...patch, updatedAt: ts });
  } else {
    await store.setDoc('pontos_embarque', id, {
      ...docData,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  await appendAuditRecord(store, null, actor, {
    acao: existing ? 'EDITAR_PONTO_EMBARQUE' : 'CRIAR_PONTO_EMBARQUE',
    aba_entidade: 'PONTOS_EMBARQUE',
    id_entidade: id,
    motivo: `${nome} (${cidade}/${uf})`,
    dados_antes: existing,
    dados_depois: docData,
  });

  return docData as PontoEmbarqueRegistro;
}
