# Resultados de testes e validações

## Resultado final comprovado

- **190 testes aprovados, 0 falhas, 0 ignorados**, em **13 suítes aprovadas**.
- Inclui **39 cenários HTTP/integrados** novos em `src/integration/administrative-lifecycle.integration.spec.ts` e **2 cenários de locks PostgreSQL** em `src/modules/labs/labs-concurrency.integration.spec.ts`.
- Build NestJS: aprovado, exit code 0.
- Tipos, incluindo arquivos de teste: aprovado, exit code 0.
- ESLint: aprovado, exit code 0.
- Prettier: aprovado, exit code 0.
- 33 exemplos JSON da documentação frontend: sintaxe validada.

Ambiente: Node 24.15.0, PostgreSQL 18 em contêiner descartável separado, sem volumes. Conexão explícita de testes via `LABGUARD_ISOLATED_TEST_URL`, nunca carregando `.env` da aplicação para escolher banco nos testes integrados. Schemas gerados exclusivamente para a execução e removidos no teardown. Firewall substituído por double nos testes HTTP de domínio; testes existentes do executor/parser continuam cobrindo composição e interpretação de comandos. Nenhum comando foi enviado ao roteador real por esta tarefa.

## Comandos executados

O PATH de Node usado nas execuções foi `/home/diow/.nvm/versions/node/v24.15.0/bin:$PATH`.

| Comando | Resultado final |
|---|---|
| `LABGUARD_ISOLATED_TEST_URL="$URL_POSTGRES_DESCARTAVEL_TEST" npm test -- --runInBand --json --outputFile=/tmp/labguard-test-results.json` | Exit 0; 190/190 testes, 13/13 suítes; tempo final reportado pelo Jest: 5,628 s |
| `npm run build` | Exit 0; nest build concluído |
| `npx tsc --noEmit -p tsconfig.spec.json` | Exit 0; nenhuma mensagem de erro |
| `npm run lint` | Exit 0; nenhuma violação |
| `npm run prettier:check` | Exit 0; todos os arquivos src formatados |
| Python `json.loads` em cada bloco ```json do FRONTEND_INTEGRATION.md | 33 exemplos válidos |

`$URL_POSTGRES_DESCARTAVEL_TEST` representa a URL fornecida na execução para o banco local descartável na porta 55439, nome `labguard_implementation_test`; a credencial descartável não é necessária no relatório. O host precisa ser localhost/127.0.0.1 e o nome do banco terminar em `_test`; os testes recusam outro destino. Cada suíte cria seu próprio schema. Sem a variável explícita, as duas suítes PostgreSQL são ignoradas; isso **não ocorreu na execução final**.

O comando `npm run migration:run` **não** foi executado com a configuração da aplicação. `DataSource.runMigrations()` foi executado pelas suítes somente no PostgreSQL descartável. Todas as seis migrações foram aplicadas em schemas novos; a suíte de ciclo administrativo insere um laboratório após as migrações antigas e antes da nova, comprovando preservação. O rollback que perderia dados é testado e recusado.

## Suítes aprovadas

| Arquivo sob src | Testes |
|---|---:|
| integration/administrative-lifecycle.integration.spec.ts | 39 |
| modules/labs/labs-concurrency.integration.spec.ts | 2 |
| modules/auth/auth.service.spec.ts | 7 |
| modules/auth/auth.controller.spec.ts | 2 |
| modules/labs/labs.controller.spec.ts | 18 |
| modules/labs/labs-reconcile.controller.spec.ts | 16 |
| modules/labs/labs.service.spec.ts | 31 |
| modules/users/users.service.spec.ts | 8 |
| modules/labs/validators/is-canonical-ipv4-cidr.validator.spec.ts | 23 |
| modules/blocks/blocks.service.spec.ts | 3 |
| modules/history/history.service.spec.ts | 3 |
| modules/firewall/firewall.service.spec.ts | 16 |
| modules/firewall/firewall-status.spec.ts | 22 |
| **Total** | **190** |

## Cobertura funcional exercitada

- Cadastro/login HTTP real, registro pendente, atividade e rejeição após exclusão.
- Criação/listagem sem bloco, com bloco, filtro de bloco/sem bloco, desassociação/reassociação com null.
- updated_by e updated_at, rejeição de autoria manipulada nos DTOs.
- Exclusão lógica de usuário/bloco/lab com autoria; referências e snapshots preservados; proibição de alterações e novos vínculos com excluídos.
- Política persistida bloqueada e bloqueio remoto impedem exclusão de lab; estado remoto desconhecido retorna 502; exclusão não executa unblock.
- Bloco com lab não excluído é protegido; desassociação permite exclusão.
- Autenticação e sessões de professor excluído: login, refresh e access token antigo recusados; sessões revogadas.
- Gestão administrativa de vínculos; professor não pode listar/gerenciar vínculos ou administrar usuários.
- Elegibilidade: admin/inativo/excluído e lab excluído recusados; criação/remoção/histórico/revinculação e cardinalidade múltipla exercitados.
- Concorrência real: dois POSTs de vínculo resultam em um 201 e um 409; somente uma linha criada.
- ADMIN sem vínculo bloqueia/libera; professor vinculado bloqueia/libera/consulta/reconcilia; sem vínculo e após remoção recebe 403 antes de SSH.
- Rota alternativa de atualização administrativa não permite professor alterar subnet e contornar autorização.
- Locks reais preservados durante operações de firewall: 409 para operações simultâneas no mesmo lab, outros labs independentes e liberação de lock após erro.
- Histórico de conectividade e auditoria mantidos após soft delete; reserva global de identidades/subnets após exclusão.

## Falhas encontradas e corrigidas durante o desenvolvimento

1. A primeira execução na sandbox foi interrompida por `listen EPERM` ao abrir portas locais do Supertest. A suíte foi reexecutada com autorização fora da sandbox; não se considerou esse resultado como aprovação.
2. A primeira execução fora da sandbox teve 33 falhas e 116 aprovações, com 2 ignorados, enquanto fixtures antigas ainda não forneciam o usuário autenticado completo e os novos contextos transacionais. As fixtures e tipos foram atualizados.
3. A primeira execução integrada teve 4 falhas e 180 aprovações, com 2 ignorados: dois asserts antigos de formato e o defeito real da relação block carregada sobrescrevendo blockId:null. Corrigido o save para persistir campos administrativos explícitos. O caso de regressão passou em banco real.
4. Verificação de tipos identificou mocks antigos sem assinaturas adequadas e fixtures incompatíveis; corrigidos sem desativar regras de tipos.
5. Lint e formatação identificaram ajustes em mocks/arquivos de teste; corrigidos. Um arquivo de validação existente recebeu somente formatação.

**Falhas finais pendentes: nenhuma nas verificações executadas.**

## Não executado e limites da evidência

- Não houve teste contra roteador SSH real, nem aplicação de políticas de produção. Testes de SSH são os automatizados com doubles/parser existentes.
- Nenhuma migração foi aplicada ao banco de desenvolvimento da aplicação, compartilhado ou produção.
- O script legado `test:e2e` aponta para `test/jest-e2e.json`, arquivo ausente no repositório; não foi usado. Os cenários HTTP ponta a ponta com PostgreSQL real foram executados pelo runner padrão, na suíte nova integrada. Não há falha desse script incluída nas contagens acima porque ele não foi executado.
- Nenhuma validação do frontend ou de LaTeX foi realizada, pois estão fora do escopo.
- DBML revisado contra entidades/migrações; não houve importação na interface web do dbdiagram.io. Predicados parciais e exclusão GiST são anotados, não convertidos em sintaxe SQL executável do DBML.
