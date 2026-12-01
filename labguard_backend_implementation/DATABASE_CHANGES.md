# Alterações de banco — Lab Guard

## Migração nova

`src/database/migrations/20261130120000-administrative-lifecycle-and-lab-assignments.ts`

Classe: `AdministrativeLifecycleAndLabAssignments20261130120000`.

Adiciona colunas sem apagar/substituir dados, torna bloco opcional e cria histórico de vínculos. Migrações históricas não foram modificadas. `synchronize` permanece false na aplicação, CLI e testes.

Execução em ambiente autorizado: `npm run migration:run`, usando as variáveis de conexão já existentes. Não foi executada em banco da aplicação, compartilhado ou de produção. Nos testes, as migrações foram executadas em schemas exclusivos de um PostgreSQL 18 descartável.

`down` recusa rollback se houver labs sem bloco, qualquer vínculo, ou qualquer valor novo de autoria/exclusão. Assim, não inventa blocos nem descarta histórico para voltar à modelagem anterior. Em banco sem tais dados, remove a tabela nova e colunas novas e restaura NOT NULL de block_id. Nunca executar rollback para apagar histórico; analisar a mensagem da proteção.

## Entidades administrativas

Tipos reais: `users.id` e `blocks.id` UUID; `labs.id` integer identity. Datas são `timestamptz`.

Cada uma das tabelas `users`, `blocks`, `labs` recebe:

| Coluna | Tipo | Nullable/default | Semântica |
|---|---|---|---|
| deleted_at | timestamptz | NULL, sem default | Data de exclusão lógica, mapeada como DeleteDateColumn |
| deleted_by | uuid | NULL, sem default | FK users.id, responsável pela exclusão |
| updated_by | uuid | NULL, sem default | FK users.id, responsável pela última alteração |

As seis FKs têm nomes `FK_users_deleted_by`, `FK_users_updated_by`, `FK_blocks_deleted_by`, `FK_blocks_updated_by`, `FK_labs_deleted_by`, `FK_labs_updated_by`, todas `ON DELETE RESTRICT ON UPDATE RESTRICT`. São relações opcionais com User, incluindo autorreferências em users. Usuário excluído permanece fisicamente e continua sendo alvo válido dessas FKs.

Índices novos: `IDX_users_deleted_at`, `IDX_blocks_deleted_at`, `IDX_labs_deleted_at`, B-tree em deleted_at. `created_at` e `updated_at` existentes são preservados. TypeORM atualiza updated_at em saves de alteração; no-ops de status/ativação/promoção mantêm autoria/data anteriores.

Criações administrativas de labs/blocos já definem updated_by com o ator. Cadastro público não possui ator autenticado e mantém autoria nula. Dados existentes entram com autoria/exclusão nula; não se atribui artificialmente um responsável histórico.

## Laboratórios e blocos

`labs.block_id` passa de UUID NOT NULL a UUID NULL. A FK `FK_labs_block` e o índice existente `IDX_labs_block_id` permanecem. `Lab.block` é `Block | null`; `Lab.blockId` é `string | null`.

A migração não altera associações existentes. Novas associações validam bloco não excluído; criação/alteração adquire lock no bloco durante a transação. Exclusão de bloco adquire o mesmo lock e verifica labs não excluídos associados. Não depende de status de Internet. Assim, exclusão não concorre com uma nova associação sem serialização.

A coluna subnet **permanece varchar(18)**, como definido na migração histórica `PreserveLabSubnetHostAddress20261026031500`; preserva IP com bits de host. A validação IPv4 e a comparação de redes usam cast PostgreSQL `::cidr`. Não foi revertida a migração histórica nem normalizado IP já existente. O CHECK `CHK_labs_subnet_ipv4` e a exclusão GiST `EX_labs_subnet_no_overlap` continuam usando subnet::cidr. Isso preserva o comportamento existente de rede sem sobreposição.

## Unicidade revisada

As seguintes restrições permanecem **globais**, incluindo registros excluídos:

- `UQ_users_username`, `UQ_users_email`.
- `UQ_blocks_name`.
- `UQ_labs_name`, `UQ_labs_subnet`.
- `EX_labs_subnet_no_overlap`: proíbe redes sobrepostas inclusive às de labs excluídos.

Decisão conservadora: exclusão não libera identidade ou rede para reaproveitamento implícito, preservando rastreabilidade e evitando atribuir a outro laboratório uma rede ainda referenciada historicamente. Não há endpoint de restauração ou reaproveitamento de identidades/redes nesta entrega. O QueryBuilder que verifica disponibilidade de subnet usa withDeleted intencionalmente para corresponder à reserva do banco; demais listagens administrativas excluem deletados automaticamente.

Não é necessário substituir esses índices por parciais para implementar soft delete. A decisão e os conflitos 409 estão documentados no contrato frontend. Índice parcial é utilizado no vínculo, onde revinculação faz parte explícita do domínio.

## lab_teacher_assignments

Entidade `LabTeacherAssignment`, módulo `lab-teacher-assignments`.

| Coluna | Tipo | Nullable/default |
|---|---|---|
| id | uuid PK | NOT NULL, gen_random_uuid() |
| lab_id | integer | NOT NULL, FK labs.id |
| teacher_id | uuid | NOT NULL, FK users.id |
| assigned_at | timestamptz | NOT NULL, now() |
| assigned_by | uuid | NOT NULL, FK users.id |
| removed_at | timestamptz | NULL |
| removed_by | uuid | NULL, FK users.id |

As quatro FKs usam DELETE/UPDATE RESTRICT. A tabela representa o muitos-para-muitos e seu histórico; não há tabela de junção automática adicional.

- `UQ_lab_teacher_assignments_active`: UNIQUE (teacher_id, lab_id) WHERE removed_at IS NULL.
- `IDX_lab_teacher_assignments_lab`: B-tree (lab_id, assigned_at).
- `CHK_assignment_removal`: `(removed_at IS NULL) = (removed_by IS NULL)`; remoção e responsável são definidos em conjunto.

Somente professor ativo não excluído e lab não excluído podem receber novo vínculo. Validação de perfil/atividade/exclusão ocorre no service sob lock de lab e usuário. A FK não codifica perfil de usuário. Banco garante unicidade ativa contra concorrência; violações do índice são convertidas em 409 ASSIGNMENT_ALREADY_EXISTS.

Não há DeleteDateColumn nessa tabela: a semântica própria é removed_at. Remover vínculo nunca faz DELETE; salva data/ator e audita na mesma transação. Revincular insere outra linha, com novo UUID, assigned_at e assigned_by. Linhas removidas permanecem inalteradas. Repetir remoção retorna conflito.

A criação/remoção adquire lock no lab. Operações mutáveis de firewall também bloqueiam o lab, verificam vínculo ativo e só então executam SSH. Remoção aguarda operações já em curso; após confirmação, próximas operações sem vínculo retornam 403. Nenhum vínculo é copiado para o JWT nem cacheado.

## Regras de exclusão lógica

- Listagens/finds comuns de users/blocks/labs são filtrados por DeleteDateColumn do TypeORM. Ausência de registro ativo retorna 404 nos serviços de gestão.
- Services usam saves explícitos de deleted_at/deleted_by/updated_by na mesma transação da auditoria para registrar autoria, mantendo os mecanismos TypeORM de filtro e updated_at. Não há DELETE administrativo.
- Lab: exclusão exige política persistida liberada e observação remota liberada sem erro. Bloqueio persistido/remoto retorna 409; desconhecimento/falha remota retorna 502. Nenhum unblock é executado pela exclusão.
- Block: labs não excluídos associados impedem exclusão com 409. Labs já excluídos preservam FK histórica e não bloqueiam a operação.
- User: exclusão mantém is_active e role, revoga todas as refresh_sessions em transação e registra auditoria. ActiveUserGuard reconsulta o usuário sem withDeleted e invalida acesso por JWT antigo. Refresh trata relação ausente/excluída como token inválido.
- Alterações administrativas usam locks para impedir concorrência com exclusão/resurreição por save de entidade carregada antes da exclusão.
- Não se removem automaticamente vínculos ao excluir ou desativar usuário/lab; seu histórico permanece. Mesmo com removed_at nulo, não há acesso a usuário/lab excluído. É possível remover esses vínculos administrativamente depois.
- Não há endpoint de hard delete, restauração ou listagem de excluídos.

## Dados históricos preservados

`histories`, `audit_logs` e `refresh_sessions` não recebem soft delete nem colunas novas.

- histories preserva FKs user_id/lab_id e snapshots de username/nome de lab.
- audit_logs preserva FK actor_id e actor_username_snapshot; eventos administrativos continuam append-only pelo fluxo de gravação existente.
- refresh_sessions preserva FK user_id e mecanismo de revoked_at; exclusão de usuário acrescenta revogação de todas as suas sessões.
- Vínculos históricos são consultados com withDeleted para carregar referências removidas; o serializer limita usuários a id/username, sem hash/email/sessão.
- Listagens administrativas comuns nunca usam withDeleted. Exceções intencionais: histórico de vínculos, lock de lab já excluído durante remoção do vínculo e reserva de subnet.

O arquivo `LABGUARD_SCHEMA.dbml` representa as sete tabelas de domínio e seus relacionamentos. Predicados parciais e exclusão GiST são descritos em notas porque DBML não substitui as restrições SQL da migração.
