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
  fator_quantidade?: number;
  combustivel_incluso?: boolean;
}

export interface ExcursionEconomicsInput {
  custos: ExcursionCostInput[];
  passageiros_base: number;
  passageiros_cenario: number;
  passageiros_capacidade_cenario?: number;
  pessoas_custo_base?: number;
  pessoas_custo_cenario?: number;
  pagantes_cenario?: number;
  receita_cenario_centavos?: number;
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
  passageiros_capacidade_cenario: number;
  pessoas_custo_base: number;
  pessoas_custo_cenario: number;
  pagantes_cenario: number;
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
  const capacityScenario = nonNegativeInteger(input.passageiros_capacidade_cenario ?? scenario, 'passageiros_capacidade_cenario');
  if (capacityScenario > scenario) throw new Error('Passageiros que contam para capacidade nao podem exceder o total.');
  if (base > capacity) {
    throw new Error('passageiros_base nao pode exceder a capacidade da excursao.');
  }
  const baseCostPeople = nonNegativeInteger(input.pessoas_custo_base ?? base, 'pessoas_custo_base');
  const scenarioCostPeople = nonNegativeInteger(input.pessoas_custo_cenario ?? scenario, 'pessoas_custo_cenario');
  const payingPeople = nonNegativeInteger(input.pagantes_cenario ?? scenario, 'pagantes_cenario');
  const explicitRevenue = input.receita_cenario_centavos === undefined ? undefined : nonNegativeInteger(input.receita_cenario_centavos, 'receita_cenario_centavos');
  if (baseCostPeople > base || scenarioCostPeople > scenario || payingPeople > scenario) {
    throw new Error('Pessoas com custo e pagantes nao podem exceder o total de passageiros.');
  }
  const price = nonNegativeInteger(
    input.preco_passageiro_centavos,
    'preco_passageiro_centavos'
  );

  const normalizeCategory = (value?: string) =>
    Array.from((value || '').normalize('NFD'))
      .filter((character) => {
        const point = character.codePointAt(0) ?? 0;
        return point < 768 || point > 879;
      })
      .join('')
      .toUpperCase();
  const active = input.custos.filter(
    (cost) => cost.status !== 'CANCELADO' && cost.status !== 'INATIVO'
  );
  const transportIncludesFuel = active.some(
    (cost) =>
      normalizeCategory(cost.grupo_categoria) === 'TRANSPORTE' &&
      cost.combustivel_incluso === true
  );

  let fixed = 0;
  let variableUnit = 0;
  for (const cost of active) {
    if (
      transportIncludesFuel &&
      normalizeCategory(cost.categoria).includes('COMBUSTIVEL')
    ) {
      continue;
    }
    if (cost.tipo_custo === 'FIXO') {
      fixed += nonNegativeInteger(
        Number(cost.valor_centavos ?? 0),
        'valor_centavos'
      );
    } else {
      const unit = nonNegativeInteger(
        Number(cost.valor_unitario_previsto_centavos ?? cost.valor_centavos ?? 0),
        'valor_unitario_previsto_centavos'
      );
      const factor = Number(cost.fator_quantidade ?? 1);
      if (!Number.isFinite(factor) || factor < 0) {
        throw new Error('fator_quantidade deve ser um numero finito nao negativo.');
      }
      const adjustedUnit = Math.round(unit * factor);
      if (!Number.isSafeInteger(adjustedUnit)) {
        throw new Error('Custo variavel por passageiro excede o limite seguro.');
      }
      variableUnit += adjustedUnit;
    }
  }

  const baseTotal = fixed + variableUnit * baseCostPeople;
  const scenarioTotal = fixed + variableUnit * scenarioCostPeople;
  const scenarioRevenue = explicitRevenue ?? price * payingPeople;
  if (![fixed, variableUnit, baseTotal, scenarioTotal, scenarioRevenue].every(Number.isSafeInteger)) {
    throw new Error('O total calculado excede o limite seguro de centavos.');
  }
  const contribution = price - variableUnit;

  return {
    custo_fixo_centavos: fixed,
    custo_variavel_unitario_centavos: variableUnit,
    custo_total_base_centavos: baseTotal,
    custo_unitario_base_centavos: Math.ceil(baseTotal / base),
    custo_total_cenario_centavos: scenarioTotal,
    receita_cenario_centavos: scenarioRevenue,
    resultado_cenario_centavos: scenarioRevenue - scenarioTotal,
    margem_contribuicao_unitaria_centavos: contribution,
    preco_minimo_base_centavos: Math.ceil(baseTotal / base),
    ponto_equilibrio_passageiros:
      contribution > 0 ? Math.ceil(fixed / contribution) : 'INVIAVEL',
    passageiros_base: base,
    passageiros_cenario: scenario,
    passageiros_capacidade_cenario: capacityScenario,
    pessoas_custo_base: baseCostPeople,
    pessoas_custo_cenario: scenarioCostPeople,
    pagantes_cenario: payingPeople,
    capacidade: capacity,
    cenario_excede_capacidade: capacityScenario > capacity,
  };
}
