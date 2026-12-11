/**
 * Motor puro de custos e precificacao de excursao.
 * Mantem dinheiro em centavos inteiros e nao acessa Firestore/UI.
 * O modulo pertence ao dominio de excursoes; nao substitui o financeiro.
 */

export type ExcursionCostType = 'FIXO' | 'VARIAVEL_PASSAGEIRO';

export interface ExcursionCostInput {
  tipo_custo: ExcursionCostType;
  categoria?: string;
  grupo_categoria?: string;
  status?: string;
  valor_centavos?: number;
  valor_unitario_previsto_centavos?: number;
  combustivel_incluso?: boolean;
}

export interface ExcursionEconomicsInput {
  custos: ExcursionCostInput[];
  passageiros_base: number;
  passageiros_cenario: number;
  capacidade: number;
  preco_passageiro_centavos: number;
}

export interface ExcursionEconomicsResult {
  custo_fixo_centavos: number;
  custo_variavel_unitario_centavos: number;
  custo_total_base_centavos: number;
  custo_unitario_base_centavos: number;
  custo_total_cenario_centavos: number;
  receita_cenario_centavos: number;
  resultado_cenario_centavos: number;
  margem_contribuicao_unitaria_centavos: number;
  preco_minimo_base_centavos: number;
  ponto_equilibrio_passageiros: number | 'INVIAVEL';
  passageiros_base: number;
  passageiros_cenario: number;
  capacidade: number;
  cenario_excede_capacidade: boolean;
}

function nonNegativeInteger(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${field} deve ser um inteiro nao negativo.`);
  }
  return value;
}

function positiveCount(value: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(`${field} deve ser um inteiro maior que zero.`);
  }
  return value;
}

export function calculateExcursionEconomics(
  input: ExcursionEconomicsInput
): ExcursionEconomicsResult {
  const base = positiveCount(input.passageiros_base, 'passageiros_base');
  const scenario = nonNegativeInteger(input.passageiros_cenario, 'passageiros_cenario');
  const capacity = positiveCount(input.capacidade, 'capacidade');
  const price = nonNegativeInteger(
    input.preco_passageiro_centavos,
    'preco_passageiro_centavos'
  );

  const active = input.custos.filter(
    (cost) => cost.status !== 'CANCELADO' && cost.status !== 'INATIVO'
  );
  const transportIncludesFuel = active.some(
    (cost) =>
      cost.grupo_categoria?.toUpperCase() === 'TRANSPORTE' &&
      cost.combustivel_incluso === true
  );

  let fixed = 0;
  let variableUnit = 0;
  for (const cost of active) {
    if (
      transportIncludesFuel &&
      cost.categoria?.toUpperCase().includes('COMBUSTIVEL')
    ) {
      continue;
    }
    if (cost.tipo_custo === 'FIXO') {
      fixed += nonNegativeInteger(
        Number(cost.valor_centavos ?? 0),
        'valor_centavos'
      );
    } else {
      variableUnit += nonNegativeInteger(
        Number(
          cost.valor_unitario_previsto_centavos ?? cost.valor_centavos ?? 0
        ),
        'valor_unitario_previsto_centavos'
      );
    }
  }

  const baseTotal = fixed + variableUnit * base;
  const scenarioTotal = fixed + variableUnit * scenario;
  const contribution = price - variableUnit;

  return {
    custo_fixo_centavos: fixed,
    custo_variavel_unitario_centavos: variableUnit,
    custo_total_base_centavos: baseTotal,
    custo_unitario_base_centavos: Math.ceil(baseTotal / base),
    custo_total_cenario_centavos: scenarioTotal,
    receita_cenario_centavos: price * scenario,
    resultado_cenario_centavos: price * scenario - scenarioTotal,
    margem_contribuicao_unitaria_centavos: contribution,
    preco_minimo_base_centavos: Math.ceil(baseTotal / base),
    ponto_equilibrio_passageiros:
      contribution > 0 ? Math.ceil(fixed / contribution) : 'INVIAVEL',
    passageiros_base: base,
    passageiros_cenario: scenario,
    capacidade: capacity,
    cenario_excede_capacidade: scenario > capacity,
  };
}
