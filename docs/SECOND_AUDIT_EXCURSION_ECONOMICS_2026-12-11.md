# Segunda auditoria — núcleo de excursões e economia

**Data:** 11/12/2026  
**Branch:** `rebuild/core-foundation`  
**Base:** `main` em `1c0a323dac95561008fe5747cfb6bb5b2100bd00`  
**Objetivo:** revisão independente após a primeira aprovação do CI.  
**Escopo:** serviço de excursões, motor econômico, painel, custos, despesas vinculadas, testes e riscos de segurança relacionados.

## 1. Correções aplicadas nesta revisão

- O serviço rejeita valores unitários previstos inválidos, tipos de custo inválidos e valores realizados negativos; não transforma valor realizado negativo em zero.
- A edição de custo verifica se o documento realmente pertence à excursão informada, evitando sobrescrita cruzada.
- A criação e edição de excursões rejeitam capacidade, meta mínima e base planejada fracionárias, nulas, fora do intervalo ou acima da capacidade legal.
- O motor econômico também rejeita base econômica superior à capacidade.
- O serviço financeiro valida que a excursão vinculada à despesa existe e que o custo planejado pertence à mesma excursão.
- Despesas com pagamento registrado não podem ser reatribuídas a outra excursão ou custo planejado, preservando o histórico de pagamentos.
- Foram adicionados testes de regressão para meta acima da capacidade, custo realizado negativo, custo editado em excursão diferente e despesa vinculada a custo de outra excursão.

### Correções adicionais após a segunda auditoria
- A criação e edição de excursão agora limitam a capacidade, a base planejada e a meta mínima ao menor valor entre capacidade legal e assentos físicos do veículo.
- A troca de veículo após a criação é bloqueada explicitamente nesta versão para não deixar reservas e mapa de assentos vinculados ao veículo anterior. A troca assistida com migração do mapa continua pendente.
- A edição de despesa passou a validar o total pago e gravar despesa + auditoria na mesma transação, evitando reduzir obrigação abaixo do que já foi pago e evitando persistência parcial da auditoria.
- Pagamentos de reservas e despesas usam identificadores determinísticos derivados da chave de idempotência e verificam a duplicidade dentro da transação. Reutilizar uma chave com dados diferentes é rejeitado.
- Testes de regressão cobrem limite físico, bloqueio de troca insegura de veículo, redução de obrigação abaixo do valor pago e reutilização conflitante de chave de idempotência.

## 2. Pontos ainda não concluídos — bloqueiam declarar o módulo pronto para produção

### P0 — Autorização exclusiva dos sócios — correção aplicada, CI em validação
A regra anterior permitia que qualquer membro ativo administrasse a lista de usuários. A arquitetura foi simplificada conforme a operação da agência: todos os sócios cadastrados têm acesso integral aos módulos; somente a conta proprietária administra a lista de sócios e a configuração de perfis/permissões.

**Correções aplicadas na branch:**
- `salvarUsuario` e revogação de sessões exigem a identidade da conta proprietária (`odysseyturpp@gmail.com`).
- As regras Firestore exigem `isMasterOwner()` para criar, editar ou remover usuários, perfis e permissões.
- A autorização operacional continua integral para membros cadastrados e ativos; contas inativas, não verificadas e perfis não pertencentes aos sócios são bloqueados no banco.
- Testes no emulador cobrem acesso positivo de sócio, acesso negativo de perfil operacional, administração positiva pelo proprietário e bloqueio de administração por outro sócio.
- A lista de sócios é o cadastro de autorização. A conta proprietária deve revisar os usuários legados antes da implantação para remover/inativar contas que não sejam dos sócios.

**Importante:** as regras novas ainda não foram publicadas no Firebase de produção. A validação em emulador não substitui revisão dos documentos reais de usuários nem homologação com contas reais.

**Migração de perfis legados:** novas contas não proprietárias são persistidas como `SOCIO`; somente `SOCIO` e `PROPRIETARIO_MASTER` são aceitos como membros. Contas antigas com perfil `ADMINISTRADOR`, `OPERACIONAL`, `FINANCEIRO` ou `CONSULTA` ficam bloqueadas, exceto a conta proprietária identificada pelo e-mail e UID protegido em `master_lock`, que mantém acesso para corrigir o próprio perfil. Antes de liberar o sistema, o proprietário deve revisar os usuários cadastrados e editar cada sócio legítimo para normalizar o perfil.

### P1 — Passageiros pagantes, não pagantes e categorias tarifárias
A ocupação atual contabiliza todos os passageiros ativos como `passageiros_totais_ativos`; o motor econômico usa essa quantidade para custos variáveis e as simulações usam uma tarifa única por passageiro. A reserva já contém categoria tarifária, desconto e identificação de criança de colo, mas o modelo econômico ainda não separa:
- pessoas que ocupam assento;
- pessoas que contam para a capacidade legal;
- passageiros pagantes por faixa/tarifa;
- cortesias e passageiros gratuitos;
- crianças de colo e crianças com tarifa diferenciada;
- pessoas que geram custo variável mesmo sem pagar tarifa integral.

**Ação necessária:** definir contagens distintas para capacidade, assentos, custo variável e receita; criar cenários com tarifas por categoria, descontos/cortesias e testes de arredondamento. Não presumir que todo passageiro ativo paga o mesmo valor.

### P1 — Previsto, contratado, incorrido e pago
O modelo atual tem valores previstos, realizado manual e despesas com valor real/pago, mas não formaliza de ponta a ponta um estado/valor contratado separado. Isso dificulta comparar orçamento, compromisso com fornecedor, custo efetivamente incorrido e desembolso.

**Ação necessária:** definir origem de verdade e transições para cada estágio, incluindo alterações de contrato, aditivos, cancelamentos, pagamentos parciais e conciliação; garantir que cada valor entre uma única vez no resultado econômico.

### P1 — Painel econômico incompleto
O painel exibe custo fixo previsto, custo variável por passageiro, realizado, ponto de equilíbrio e resultado projetado. Ainda deve apresentar claramente orçamento na meta mínima, orçamento na ocupação atual, custo total e unitário por base selecionável, margem de contribuição, preço mínimo de equilíbrio, preço sugerido, receita contratada/recebida e diferença entre previsto/contratado/incorrido/pago. Deve também destacar ponto de equilíbrio acima da capacidade como inviabilidade operacional, sem confundir com margem unitária negativa.

### P2 — Categorias de custos e governança de fornecedores
A UI agrupa custos em quatro grupos amplos e permite descrição/categoria textual. Para relatórios confiáveis, falta taxonomia padronizada e filtros por categorias como fretamento, combustível, pedágio, estacionamento, motorista, hospedagem/alimentação da equipe, hospedagem de passageiros, ingressos, taxas locais, água/lanches, seguro, divulgação, taxas de pagamento e outros. Validar também existência/status do fornecedor ao vincular um custo.

### P2 — Atomicidade e integridade de auditoria
A gravação de custo/despesa e o registro de auditoria são operações sequenciais. Se a segunda falhar, a primeira pode ter sido persistida embora a UI receba erro. Revisar fronteiras transacionais/outbox/idempotência e testar falha entre gravação e auditoria antes de refatorar em massa.

### P2 — Cobertura adicional de regras e limites
Ampliar testes para edição concorrente de custo, exclusão/inativação de custo já vinculado a despesa, custos fixos/variáveis com fatores extremos, overflow, meta mínima zero/acima da capacidade, capacidade legal versus assentos físicos, pagamentos parciais, estornos, cancelamento de reserva e cortesias. Verificar limite de consultas (ex.: 200 custos por excursão) e paginação para histórico maior.

## 3. Testes já executados

O CI do commit `8488c85` passou integralmente: TypeScript, build, testes de domínio, motor econômico, interface/cliente, regras Firestore estáticas e emulador. Depois desse commit foram adicionados testes positivos de administração pelo proprietário e acesso integral do perfil SOCIO no emulador; a validação final deve considerar o CI do head atual da PR, não apenas o run anterior.

Os testes automatizados usam o Firestore Emulator/in-memory store. Eles não substituem smoke tests em ambiente de homologação com autenticação real, perfis reais e dados controlados, nem autorizam implantação em produção.

## 4. Decisão de segurança

- Manter a PR isolada e em draft até resolver os bloqueios P0/P1.
- Não mesclar, publicar, alterar regras Firebase de produção ou executar migração nesta etapa.
- Preservar React/TypeScript/Vite, Firebase Auth/Firestore e Cloudflare Pages no plano gratuito.
- Manter um único serviço de domínio de excursões para operação e cálculo econômico; o financeiro continua dono do fluxo de caixa, pagamentos, despesas e conciliação.
