import {
  calculateExcursionEconomics,
  type ExcursionCostInput,
} from '../src/lib/odyssey/excursionEconomics';

function assertEqual<T>(actual: T, expected: T, label: string): void {
  if (actual !== expected) {
    throw new Error(`${label}: esperado ${String(expected)}, recebido ${String(actual)}`);
  }
}

function assertThrows(fn: () => unknown, label: string): void {
  let thrown = false;
  try {
    fn();
  } catch {
    thrown = true;
  }
  if (!thrown) throw new Error(`${label}: deveria rejeitar entrada invalida`);
}

const costs: ExcursionCostInput[] = [
  { tipo_custo: 'FIXO', valor_centavos: 400000 },
  { tipo_custo: 'VARIAVEL_PASSAGEIRO', valor_unitario_previsto_centavos: 10000 },
];

const base = calculateExcursionEconomics({
  custos: costs,
  passageiros_base: 20,
  passageiros_cenario: 30,
  capacidade: 40,
  preco_passageiro_centavos: 45000,
});
assertEqual(base.custo_total_base_centavos, 600000, 'Orcamento na meta minima');
assertEqual(base.custo_unitario_base_centavos, 30000, 'Custo unitario na meta');
assertEqual(base.custo_total_cenario_centavos, 700000, 'Custo no cenario');
assertEqual(base.receita_cenario_centavos, 1350000, 'Receita no cenario');
assertEqual(base.resultado_cenario_centavos, 650000, 'Resultado no cenario');
assertEqual(base.ponto_equilibrio_passageiros, 12, 'Ponto de equilibrio');

const quantityFactor = calculateExcursionEconomics({
  custos: [{
    tipo_custo: 'VARIAVEL_PASSAGEIRO',
    valor_unitario_previsto_centavos: 1200,
    fator_quantidade: 2.5,
  }],
  passageiros_base: 10,
  passageiros_cenario: 10,
  capacidade: 20,
  preco_passageiro_centavos: 10000,
});
assertEqual(quantityFactor.custo_variavel_unitario_centavos, 3000, 'Aplica fator de quantidade ao custo por passageiro');

const fuel = calculateExcursionEconomics({
  custos: [
    { tipo_custo: 'FIXO', grupo_categoria: 'TRANSPORTE', combustivel_incluso: true, valor_centavos: 250000 },
    { tipo_custo: 'FIXO', categoria: 'COMBUSTÍVEL', valor_centavos: 80000 },
  ],
  passageiros_base: 20,
  passageiros_cenario: 20,
  capacidade: 40,
  preco_passageiro_centavos: 30000,
});
assertEqual(fuel.custo_fixo_centavos, 250000, 'Nao duplica combustivel incluso no transporte');

const impossible = calculateExcursionEconomics({
  custos: [{ tipo_custo: 'VARIAVEL_PASSAGEIRO', valor_unitario_previsto_centavos: 30000 }],
  passageiros_base: 10,
  passageiros_cenario: 10,
  capacidade: 40,
  preco_passageiro_centavos: 25000,
});
assertEqual(impossible.ponto_equilibrio_passageiros, 'INVIAVEL', 'Margem negativa e inviavel');
assertEqual(impossible.cenario_excede_capacidade, false, 'Cenario dentro da capacidade');

const overCapacity = calculateExcursionEconomics({
  custos: [],
  passageiros_base: 10,
  passageiros_cenario: 41,
  capacidade: 40,
  preco_passageiro_centavos: 10000,
});
assertEqual(overCapacity.cenario_excede_capacidade, true, 'Sinaliza cenario acima da capacidade');
assertThrows(
  () => calculateExcursionEconomics({
    custos: [],
    passageiros_base: 0,
    passageiros_cenario: 1,
    capacidade: 40,
    preco_passageiro_centavos: 10000,
  }),
  'Meta minima zero'
);
assertThrows(
  () => calculateExcursionEconomics({
    custos: [],
    passageiros_base: 41,
    passageiros_cenario: 30,
    capacidade: 40,
    preco_passageiro_centavos: 10000,
  }),
  'Meta minima acima da capacidade'
);

const differentiated = calculateExcursionEconomics({
  custos: [
    { tipo_custo: 'FIXO', valor_centavos: 10000 },
    { tipo_custo: 'VARIAVEL_PASSAGEIRO', valor_unitario_previsto_centavos: 1000 },
  ],
  passageiros_base: 10, passageiros_cenario: 10, pessoas_custo_base: 8,
  pessoas_custo_cenario: 8, pagantes_cenario: 7, capacidade: 20,
  preco_passageiro_centavos: 5000,
});
assertEqual(differentiated.custo_total_base_centavos, 18000, 'Custo base considera pessoas com custo');
assertEqual(differentiated.custo_total_cenario_centavos, 18000, 'Custo cenário considera pessoas com custo');
assertEqual(differentiated.receita_cenario_centavos, 35000, 'Receita considera somente pagantes');
const tariffRevenue = calculateExcursionEconomics({
  custos: [], passageiros_base: 3, passageiros_cenario: 3, pagantes_cenario: 2,
  receita_cenario_centavos: 7600, capacidade: 5, preco_passageiro_centavos: 5000,
});
assertEqual(tariffRevenue.receita_cenario_centavos, 7600, 'Receita usa valores reais das categorias tarifárias');
const lapChild = calculateExcursionEconomics({
  custos: [], passageiros_base: 10, passageiros_cenario: 11,
  passageiros_capacidade_cenario: 10, capacidade: 10, preco_passageiro_centavos: 5000,
});
assertEqual(lapChild.cenario_excede_capacidade, false, 'Criança de colo sem assento não excede capacidade quando isenta');
assertEqual(differentiated.resultado_cenario_centavos, 17000, 'Resultado desconta custos das pessoas com custo');
assertEqual(differentiated.pessoas_custo_cenario, 8, 'Quantidade de pessoas com custo');
assertEqual(differentiated.pagantes_cenario, 7, 'Quantidade de pagantes');
assertThrows(() => calculateExcursionEconomics({
  custos: [], passageiros_base: 5, passageiros_cenario: 5,
  pessoas_custo_cenario: 6, capacidade: 10, preco_passageiro_centavos: 1000,
}), 'Rejeita pessoas com custo acima do total');

console.log('Motor economico de excursao: testes concluidos com sucesso.');
