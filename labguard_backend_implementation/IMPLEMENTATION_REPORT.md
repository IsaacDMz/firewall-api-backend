# Relatório de implementação — Lab Guard Backend

## Entrega

Implementação concluída somente no backend. Preservados NestJS por feature, TypeORM/PostgreSQL, guards de autenticação/atividade/perfil, convenções camelCase dos contratos e kebab-case dos arquivos/rotas, auditoria, histórico e integração SSH existente. Frontend, TCC e LaTeX não foram modificados.

Resultado final: **190 testes aprovados, 0 falhas, 0 ignorados, 13 suítes aprovadas**. Build, tipos, lint e formatação aprovados. Evidência e limitações estão em TEST_RESULTS.md.

## Funcionalidades implementadas

- labs.block_id opcional com criação sem bloco, associação, troca, desassociação null e filtro withoutBlock=true; resposta block pode ser null.
- Soft delete em users/blocks/labs por DeleteDateColumn, com deleted_by e updated_by referenciando users; operações administrativas não removem linhas fisicamente.
- Criações administrativas de blocos/labs, atualizações, status e exclusões registram autoria autenticada; dados legados/públicos podem manter autoria nula. No-ops preservam autoria anterior.
- Exclusão de bloco recusa labs não excluídos associados; exclusão de lab exige política liberada e observação remota segura liberada, sem remover firewall automaticamente.
- Exclusão de usuário é distinta de isActive, revoga sessões de refresh e impede acesso com JWTs antigos por reconsulta de usuário em cada requisição.
- Novo histórico muitos-para-muitos de professores/labs com assigned_at/by e removed_at/by; revincular cria nova linha; índice parcial protege duplicidade concorrente.
- Somente administradores gerenciam vínculos; elegibilidade verifica professor ativo e entidades não excluídas.
- Status, consulta remota e reconciliação exigem vínculo ativo para professores; administradores continuam operando sem vínculo. Autorização ocorre antes de SSH e de persistir status. Edição de subnet continua restrita a ADMIN.
- Auditoria administrativa preservada e expandida com eventos de vínculo e exclusão; histórico de conectividade/snapshots preservados.
- Contratos efetivos, modelagem DBML e pacote de análise externa incluídos.

## Migração

Criada `20261130120000-administrative-lifecycle-and-lab-assignments.ts`, classe `AdministrativeLifecycleAndLabAssignments20261130120000`.

Adiciona nove colunas (três por entidade administrativa), seis FKs de autoria, três índices de deleted_at, torna block_id nullable e cria lab_teacher_assignments com quatro FKs, CHECK de consistência de remoção e dois índices (um único parcial). Preserva dados e restrições anteriores. down impede rollback destrutivo quando há dados de lifecycle/vínculos ou labs sem bloco.

Migrações antigas não foram alteradas. synchronize permanece false. Migrações foram executadas somente por testes em PostgreSQL 18 descartável com schemas exclusivos; não no banco da aplicação.

## Endpoints novos

| Método | Caminho completo | Perfil | Resultado |
|---|---|---|---|
| GET | /api/lab-teacher-assignments | ADMIN | Vínculos ativos por default; filtros teacherId/labId/status, incluindo histórico |
| POST | /api/lab-teacher-assignments | ADMIN | Novo vínculo, 201 |
| DELETE | /api/lab-teacher-assignments/:id | ADMIN | Remoção lógica, 204 |
| DELETE | /api/labs/:id | ADMIN | Exclusão lógica segura, 204 |
| DELETE | /api/users/:id | ADMIN | Exclusão lógica/revogação de refresh, 204 |

## Endpoints existentes alterados

| Método | Caminho completo | Mudança |
|---|---|---|
| POST | /api/labs | Bloco opcional, autoria e transação com auditoria |
| PATCH | /api/labs/:id | blockId:null desassocia, autoria, locks e recusa excluídos |
| GET | /api/labs | block:null, filtro withoutBlock, excluídos omitidos; consulta continua ampla |
| PATCH | /api/labs/:id/status | Vínculo obrigatório para professor; autoria em mudança real; excluídos recusados |
| GET | /api/labs/:id/firewall-status | Vínculo obrigatório para professor; excluídos recusados |
| POST | /api/labs/:id/firewall-reconcile | Vínculo obrigatório para professor; excluídos recusados |
| DELETE | /api/blocks/:id | Soft delete e autoria, lock e verificação de labs associados |
| POST/PATCH | /api/blocks e /api/blocks/:id | Autoria e proteção de atualização concorrente com exclusão |
| GET | /api/blocks e /api/blocks/:id | Filtro de exclusão lógica |
| GET | /api/users | Excluídos omitidos; formato público preservado |
| PATCH | /api/users/:id/active e /api/users/:id/promote-admin | Autoria, transações e recusa excluídos |
| POST | /api/auth/login e /api/auth/refresh | Exclusão lógica impede autenticação/renovação |
| Rotas autenticadas | Guards existentes | Usuário e perfil atuais do banco; excluído não usa JWT antigo |

Não foram criados GET /labs/:id, rotas SSH, endpoint de restauração, consulta própria de vínculos de professor nem rotas alternativas de sincronização. Consulta por laboratório/professor e histórico são filtros do único GET de vínculos. FRONTEND_INTEGRATION.md especifica todos os formatos, validações, perfis, exemplos e erros.

## Decisões e integridade

- Reutilizados os locks pessimistas de LabsService. Revogação de vínculo serializa com operações mutáveis de firewall no lab; depois do commit, verificações seguintes recusam vínculo removido.
- Criação de vínculo bloqueia lab e usuário para validar atividade/perfil junto à inserção; banco é autoridade final da unicidade parcial. Duplicidade concorrente resulta em 409 controlado.
- Associação a bloco e exclusão do bloco compartilham lock no bloco; atualizações administrativas de usuários/blocos compartilham lock com exclusões para impedir ressurreição ou alteração de registro excluído por save concorrente.
- Soft delete grava colunas explicitamente por save transacional para manter autoria e auditoria juntas, usando o filtro automático de DeleteDateColumn e UpdateDateColumn do TypeORM.
- Unicidades existentes continuam globais inclusive excluídos. Não se reutilizam automaticamente username/email/nomes/subnets; isso preserva identidades e reserva de redes. Query de disponibilidade de subnet considera excluídos intencionalmente.
- subnet permanece varchar(18) da migration histórica que preserva IP de host; CHECK e exclusão GiST usam cast para cidr. Não se reverteu a modelagem real existente para alterar endereços históricos.
- Histórico de vínculos carrega referências com withDeleted e projeta somente id/username dos usuários. Não retorna hashes/sessões. Histories e auditoria preservam seus snapshots.
- Exclusão/desativação não apaga nem remove automaticamente vínculos: status do vínculo indica removed_at, e não elegibilidade atual do recurso. Recursos excluídos não podem ser usados operacionalmente; os vínculos ainda podem ser removidos administrativamente.
- ActiveUserGuard atualiza o contexto autenticado com o perfil atual do banco, preservando RolesGuard e evitando depender de papel antigo dentro do JWT.

## Problemas encontrados e corrigidos

- Relação block carregada pelo TypeORM sobrescrevia tentativa de blockId:null no save. Corrigido com persistência explícita dos campos administrativos; regressão verificada em PostgreSQL real.
- Testes antigos tinham fixtures/mocks incompatíveis com usuário completo/transações e algumas assinaturas sem tipos; atualizados, sem relaxar verificação de tipos.
- Sandbox bloqueava portas locais do Supertest e acesso ao Docker; execuções necessárias foram autorizadas fora dela. Testes passaram em execução real, não apenas por inspeção.
- Runner antigo de locks dependia de banco configurado em .env e dados preexistentes; passou a usar exclusivamente URL explícita de PostgreSQL local descartável e fixtures em schema próprio.
- Formatação preexistente em um spec de validação foi ajustada para concluir prettier:check; sem mudança funcional desse teste.

## Limites e pendências de implantação

- **Aplicar a nova migração em ambiente de destino continua pendente**, deliberadamente: exige autorização do responsável e conexão adequada. Nenhum banco compartilhado/produção foi alterado.
- Antes de professores operarem, administradores precisam cadastrar seus vínculos. A migração não inventa responsabilidades para professores existentes; sem vínculos, suas operações de firewall passam a retornar 403 conforme a nova regra.
- Validar SSH em ambiente operacional após implantação: esta entrega valida comandos/parser com testes automatizados e mocka o transporte nos testes HTTP. Não houve teste com roteador real.
- Interface React será implementada depois. Não há flag canOperate no LabResponse nem endpoint de leitura de vínculos próprios para professor. O contrato atual permite visualização ampla e exige tratar LAB_ACCESS_DENIED nas operações; não inventar rota/flag na integração.
- PostgreSQL e SSH não formam transação distribuída. Falha após execução remota pode exigir reconciliação manual, como no fluxo existente. Esta entrega preserva o mecanismo e não redesenha transporte/compensação.
- O script legado test:e2e aponta para config ausente e não foi usado. Testes HTTP com banco real estão no runner padrão e passaram.
- Não há pendência funcional conhecida nos requisitos implementados nem falha final nas verificações executadas. Importação visual do DBML em dbdiagram.io e testes de frontend não foram executados.

## Arquivos criados

- `src/database/entities/lab-teacher-assignment.entity.ts`
- `src/database/migrations/20261130120000-administrative-lifecycle-and-lab-assignments.ts`
- `src/integration/administrative-lifecycle.integration.spec.ts`
- `src/modules/lab-teacher-assignments/dto/assignment.dto.ts`
- `src/modules/lab-teacher-assignments/lab-teacher-assignments.controller.ts`
- `src/modules/lab-teacher-assignments/lab-teacher-assignments.module.ts`
- `src/modules/lab-teacher-assignments/lab-teacher-assignments.service.ts`
- `IMPLEMENTATION_REPORT.md`
- `FRONTEND_INTEGRATION.md`
- `DATABASE_CHANGES.md`
- `TEST_RESULTS.md`
- `LABGUARD_SCHEMA.dbml`

## Arquivos modificados

- `src/app.module.ts`
- `src/database/data-source.ts`
- `src/database/entities/block.entity.ts`
- `src/database/entities/lab.entity.ts`
- `src/database/entities/user.entity.ts`
- `src/modules/auth/auth.service.spec.ts`
- `src/modules/auth/auth.service.ts`
- `src/modules/blocks/blocks.service.spec.ts`
- `src/modules/blocks/blocks.service.ts`
- `src/modules/history/history.service.spec.ts`
- `src/modules/labs/dto/create-lab.dto.ts`
- `src/modules/labs/dto/list-labs-query.dto.ts`
- `src/modules/labs/dto/update-lab.dto.ts`
- `src/modules/labs/labs-concurrency.integration.spec.ts`
- `src/modules/labs/labs-reconcile.controller.spec.ts`
- `src/modules/labs/labs.controller.spec.ts`
- `src/modules/labs/labs.controller.ts`
- `src/modules/labs/labs.service.spec.ts`
- `src/modules/labs/labs.service.ts`
- `src/modules/labs/labs.types.ts`
- `src/modules/labs/validators/is-canonical-ipv4-cidr.validator.spec.ts`
- `src/modules/users/guards/active-user.guard.ts`
- `src/modules/users/users.controller.ts`
- `src/modules/users/users.service.spec.ts`
- `src/modules/users/users.service.ts`

`tsconfig.build.tsbuildinfo` já aparecia modificado no início e foi atualizado pelo build; é artefato incremental, não incluído no pacote de revisão. Nenhum segredo de ambiente foi incluído.

## Pacote de análise externa

Pasta: `labguard_backend_implementation/`. ZIP: `labguard_backend_implementation.zip` na raiz deste backend. Contém os cinco documentos, fontes sob src preservando caminhos (entidades, migrations, guards, controllers, DTOs, services e testes), metadados/configuração do projeto e resumo da execução final. Não contém node_modules, dist, .env, .git, chave privada ou credenciais reais. Strings nos testes e exemplos são exclusivamente fixtures ilustrativas.
