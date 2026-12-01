# Integração React com a API Lab Guard

Contrato baseado nos controllers, DTOs, services e serializers implementados neste repositório. Todas as rotas abaixo incluem o prefixo real `/api`. Não há mudanças no frontend nesta entrega.

## Convenções comuns

- JSON em camelCase. `Content-Type: application/json` para corpos JSON.
- Datas nas respostas são strings ISO 8601 UTC, por exemplo `2026-11-30T15:00:00.000Z`.
- IDs de laboratórios são números inteiros positivos de 32 bits. IDs de usuários, blocos e vínculos são UUIDs v4.
- Sucesso de listagem é um array direto, inclusive `[]`, sem envelope e sem paginação. Não enviar `page`, `limit`, `search` ou filtros não documentados nos DTOs.
- Respostas 204 não têm corpo; não chamar `response.json()` nesses casos.
- Campos desconhecidos em corpos com DTO e queries com DTO retornam 400. Não enviar entidades completas de volta como DTO.
- Os exemplos usam dados ilustrativos válidos para os tipos; UUIDs devem corresponder a registros existentes no ambiente de integração. Datas, IDs gerados e tokens variam por chamada.
- `updatedBy`, `deletedBy`, `updated_by`, `deleted_by`, datas de autoria e campos de sessão não são entradas públicas. A autoria vem do usuário autenticado.
- Em produção, `X-Request-Id` é devolvido pelo middleware; é possível enviar um UUID válido nesse header. Usar um ID novo por operação, pois a auditoria possui unicidade por request/action. Esse header não substitui autorização nem implementa idempotência de negócio.

Todos os endpoints protegidos usam:

```http
Authorization: Bearer <accessToken retornado pelo login>
```

O JWT de acesso não é enviado no corpo ou na query. Não existe autenticação por cookie implementada. O usuário atual e seu perfil são reconsultados no banco em cada requisição protegida; exclusão/desativação e promoção não dependem da expiração do JWT para surtir efeito.

Erros têm esta estrutura (o filtro concatena mensagens de validação em uma única string):

```json
{"message":"An active lab assignment is required","code":"LAB_ACCESS_DENIED"}
```

A reconciliação pode acrescentar `details`, descrito adiante. Erros comuns a todas as rotas protegidas: 401 `AUTH_UNAUTHORIZED` (token ausente/inválido/expirado ou usuário excluído), 403 `ACCOUNT_INACTIVE` (desativado) e 403 `FORBIDDEN` (perfil inadequado). DTOs/parâmetros inválidos: 400 `BAD_REQUEST`. Falhas internas não controladas: 500 `INTERNAL_SERVER_ERROR`. Não depender do texto de `message` para decidir o fluxo.

## Formatos de resposta

### LabResponse

Exatamente estes campos, usados em criação, atualização e alteração de status; listagem retorna array deste formato:

```json
{"id":1,"name":"Laboratório 1","block":null,"subnet":"192.168.10.0/24","status":"liberado"}
```

Com bloco:

```json
{"id":1,"name":"Laboratório 1","block":{"id":"faabce83-c7eb-4df6-a509-5722fc599339","name":"Bloco A"},"subnet":"192.168.10.0/24","status":"bloqueado"}
```

Tipos: `id: number`, `name: string`, `block: {id: string, name: string} | null`, `subnet: string`, `status: "liberado" | "bloqueado"`. Não há `blockId` no JSON de resposta nem timestamps/autoria neste serializer.

### PublicUser

```json
{"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor","email":"professor@example.com","role":"PROFESSOR","isActive":true,"createdAt":"2026-11-30T15:00:00.000Z"}
```

Exatamente `id`, `username`, `email`, `role`, `isActive`, `createdAt`. `role` é `"PROFESSOR" | "ADMIN"`; `isActive` é booleano. Hash de senha, sessão e colunas de exclusão/autoria não são expostos por esse formato.

### BlockResponse

```json
{"id":"faabce83-c7eb-4df6-a509-5722fc599339","name":"Bloco A","createdAt":"2026-11-30T15:00:00.000Z"}
```

Exatamente `id: string`, `name: string`, `createdAt: string ISO`. Sem campos de autoria ou exclusão no serializer.

### AssignmentResponse

Ativo:

```json
{
  "id":"1aabce83-c7eb-4df6-a509-5722fc599339",
  "teacher":{"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor"},
  "lab":{"id":1,"name":"Laboratório 1"},
  "assignedAt":"2026-11-30T15:00:00.000Z",
  "assignedBy":{"id":"2aabce83-c7eb-4df6-a509-5722fc599339","username":"administrador"},
  "status":"active",
  "removedAt":null,
  "removedBy":null
}
```

Removido:

```json
{
  "id":"1aabce83-c7eb-4df6-a509-5722fc599339",
  "teacher":{"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor"},
  "lab":{"id":1,"name":"Laboratório 1"},
  "assignedAt":"2026-11-30T15:00:00.000Z",
  "assignedBy":{"id":"2aabce83-c7eb-4df6-a509-5722fc599339","username":"administrador"},
  "status":"removed",
  "removedAt":"2026-11-30T16:00:00.000Z",
  "removedBy":{"id":"2aabce83-c7eb-4df6-a509-5722fc599339","username":"administrador"}
}
```

Tipos: `id: UUID`, `teacher/assignedBy: {id: UUID, username: string}`, `lab: {id: number, name: string}`, `assignedAt: ISO string`, `status: "active" | "removed"`, `removedAt: ISO string | null`, `removedBy: {id: UUID, username: string} | null`.

Nomes são os nomes atuais dos registros referenciados, inclusive quando excluídos logicamente; não são snapshots. O status indica somente se o vínculo foi removido (`removedAt`). Um vínculo pode continuar registrado como `active` após exclusão do laboratório/professor ou desativação do professor; isso não autoriza acesso a recursos excluídos nem autenticação. Não inferir atividade do professor a partir do status do vínculo.

## Autenticação existente

| Método e rota | Perfil | Corpo e validação | Sucesso | Erros específicos |
|---|---|---|---|---|
| POST `/api/auth/register` | Público | `username` string 3–64, `email` email até 255, `password` string 8–128; todos obrigatórios | 201 PublicUser, sempre `PROFESSOR` e `isActive:false` | 400; 409 `USERNAME_ALREADY_EXISTS` ou `EMAIL_ALREADY_EXISTS` |
| POST `/api/auth/login` | Público | `email` email até 255, `password` string até 128; ambos obrigatórios | 200 `{accessToken:string,refreshToken:string}` | 400; 401 `AUTH_INVALID_CREDENTIALS`; 403 `ACCOUNT_INACTIVE` |
| POST `/api/auth/refresh` | Público, exige refresh token válido | `refreshToken` string não vazia obrigatória | 200 novo par de tokens, revoga sessão anterior | 400; 401 `AUTH_INVALID_REFRESH_TOKEN`; 403 `ACCOUNT_INACTIVE` |
| POST `/api/auth/logout` | Público, exige refresh token válido | mesmo DTO de refresh | 204 sem corpo, revoga sessão de refresh | 400; 401 `AUTH_INVALID_REFRESH_TOKEN` |
| GET `/api/auth/me` | ADMIN/PROFESSOR ativos | sem corpo, query ou parâmetros | 200 PublicUser | 401/403 comuns |

Não há parâmetros de rota/query nesses endpoints. Logout mantém a semântica existente: revoga refresh, não revoga individualmente JWTs de acesso. Exclusão lógica de usuário, por sua vez, impede imediatamente novas requisições com access tokens existentes e revoga suas sessões de refresh. Login de excluído é 401 genérico, sem revelar a existência da conta.

Exemplo de registro:

```http
POST /api/auth/register
Content-Type: application/json
```

```json
{"username":"professor","email":"professor@example.com","password":"senha-exemplo-123"}
```

Resposta 201:

```json
{"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor","email":"professor@example.com","role":"PROFESSOR","isActive":false,"createdAt":"2026-11-30T15:00:00.000Z"}
```

Exemplo de login (após ativação):

```json
{"email":"professor@example.com","password":"senha-exemplo-123"}
```

Formato de resposta 200:

```json
{"accessToken":"<JWT de acesso gerado pelo servidor>","refreshToken":"<JWT de refresh gerado pelo servidor>"}
```

Os textos entre `<...>` indicam valores dinâmicos; não são tokens utilizáveis. Para refresh/logout enviar `{"refreshToken":"<valor recebido>"}`. Após refresh substituir ambos os tokens armazenados. O backend não define armazenamento no navegador; isso é decisão do frontend. TTLs vêm da configuração do servidor, não há `expiresIn` no JSON.

## Laboratórios

### POST /api/labs — criar

Somente ADMIN ativo. Sem parâmetros de rota/query. Corpo:

| Campo | Tipo | Obrigatório | Validação/default |
|---|---|---|---|
| name | string | Sim | trim, não vazio, até 120 |
| subnet | string IPv4/prefixo | Sim | trim, quatro octetos 0–255, prefixo 0–32, sem zeros à esquerda; aceita bits de host |
| blockId | UUID v4 ou null | Não | omitido/null significa sem bloco; se informado deve referenciar bloco não excluído |
| status | `liberado`, `bloqueado` ou null | Não | omitido/null usa padrão `bloqueado` |

Exemplo sem bloco:

```json
{"name":"Laboratório 1","subnet":"192.168.10.0/24","status":"liberado"}
```

Resposta 201: LabResponse sem bloco mostrado anteriormente. Exemplo com bloco:

```json
{"name":"Laboratório 1","subnet":"192.168.10.0/24","blockId":"faabce83-c7eb-4df6-a509-5722fc599339","status":"bloqueado"}
```

Resposta 201: LabResponse com bloco. Criar bloqueado executa firewall antes do commit/sucesso. Criar liberado mantém o comportamento existente e não executa desbloqueio SSH.

Erros: 400 validação; 401/403 comuns; 404 `BLOCK_NOT_FOUND`; 409 `LAB_NAME_ALREADY_EXISTS`, `LAB_SUBNET_ALREADY_EXISTS` ou `LAB_SUBNET_OVERLAP`; 502 `FIREWALL_CONNECTION_FAILED`, `FIREWALL_TIMEOUT` ou `FIREWALL_COMMAND_FAILED`; 500 interno. Nomes/sub-redes de excluídos continuam reservados.

### PATCH /api/labs/:id — editar dados administrativos

Somente ADMIN ativo. `id` inteiro na rota, sem query. Campos todos opcionais: `name` e `subnet` com as mesmas validações da criação; `blockId` UUID v4 ou null. `name:null` e `subnet:null` são inválidos. `{}` é aceito e passa pelo fluxo de atualização, com autoria registrada. `status` não é aceito aqui.

- Omitir `blockId`: mantém associação.
- UUID: associa/altera para bloco existente não excluído.
- `null`: remove associação; não enviar string `"null"` nem string vazia.

Exemplo para associar:

```json
{"blockId":"faabce83-c7eb-4df6-a509-5722fc599339"}
```

Exemplo para remover:

```json
{"blockId":null}
```

Resposta 200 exata para remoção:

```json
{"id":1,"name":"Laboratório 1","block":null,"subnet":"192.168.10.0/24","status":"liberado"}
```

Erros: os da criação, mais 404 `LAB_NOT_FOUND` e 409 `LAB_OPERATION_IN_PROGRESS`. Alteração de subnet de laboratório bloqueado usa o fluxo SSH existente para substituir a regra; permanece restrita a ADMIN. A organização em blocos nunca altera políticas de firewall.

### GET /api/labs — listar/consultar

ADMIN e PROFESSOR ativos, mesmo sem vínculo. Sem corpo/parâmetros de rota. Query opcional:

| Query | Tipo na URL | Regra |
|---|---|---|
| blockId | UUID v4 | somente laboratórios com esse bloco |
| withoutBlock | string `true` ou `false` | `true` filtra `block_id IS NULL`; omitido/`false` não aplica esse filtro |

`blockId` com `withoutBlock=true` retorna 400 `BAD_REQUEST`. `withoutBlock=false` não significa "somente com bloco". Não existe esse filtro inverso dedicado.

Exemplos: `/api/labs`, `/api/labs?withoutBlock=true`, `/api/labs?blockId=faabce83-c7eb-4df6-a509-5722fc599339`.

Resposta 200, por nome ascendente:

```json
[
  {"id":1,"name":"Laboratório 1","block":null,"subnet":"192.168.10.0/24","status":"liberado"},
  {"id":2,"name":"Laboratório 2","block":{"id":"faabce83-c7eb-4df6-a509-5722fc599339","name":"Bloco A"},"subnet":"192.168.20.0/24","status":"bloqueado"}
]
```

Excluídos não aparecem. Bloco inexistente/sem laboratórios resulta em `[]`, não 404. Erros: 400 para query inválida; 401/403 comuns; 500 interno. Não existe `GET /api/labs/:id` implementado; consultar os detalhes administrativos a partir da listagem.

### DELETE /api/labs/:id — excluir logicamente

Somente ADMIN ativo; `id` inteiro, sem corpo/query. Sucesso 204 sem corpo. A partir disso, listagens omitem o laboratório e alterações/status/reconciliação/consulta de firewall retornam 404 `LAB_NOT_FOUND`. Históricos e vínculos são preservados; novas vinculações são recusadas com 404.

A exclusão exige política persistida `liberado` e observação remota segura `liberado` sem erro. Nenhuma regra é removida automaticamente. Caso bloqueado, o administrador deve executar liberação como operação separada e depois tentar excluir.

Erros: 400 ID inválido; 401/403 comuns; 404 `LAB_NOT_FOUND`; 409 `LAB_BLOCKING_POLICY_ACTIVE` (bloqueio persistido ou remoto) ou `LAB_OPERATION_IN_PROGRESS`; 502 `LAB_FIREWALL_STATE_UNVERIFIED` (não foi possível verificar com segurança); 500 interno. Exemplo:

```json
{"message":"Cannot safely verify firewall state","code":"LAB_FIREWALL_STATE_UNVERIFIED"}
```

## Operações de firewall

Regra comum: ADMIN ativo opera qualquer laboratório não excluído; PROFESSOR ativo precisa de vínculo com `removedAt:null` para aquele laboratório. A consulta administrativa da listagem não concede essa autorização. O backend verifica o vínculo a cada operação, inclusive pedidos de status que não mudariam a política.

### PATCH /api/labs/:id/status — bloquear/liberar

Perfis conforme regra acima. `id` inteiro na rota, sem query. Corpo obrigatório com único campo `status: "bloqueado" | "liberado"`:

```json
{"status":"bloqueado"}
```

Para liberar:

```json
{"status":"liberado"}
```

Resposta 200 LabResponse, por exemplo:

```json
{"id":1,"name":"Laboratório 1","block":null,"subnet":"192.168.10.0/24","status":"bloqueado"}
```

Aplica SSH antes de persistir mudança e registrar histórico/auditoria. Registra `updated_by` para mudanças reais. Se já possui o status pedido, retorna 200 sem executar SSH, gravar histórico ou alterar autoria; a autorização continua obrigatória. Esse no-op não prova sincronização remota: usar consulta/reconciliação.

Erros: 400 validação/ID; 401/403 comuns; 403 `LAB_ACCESS_DENIED`; 404 `LAB_NOT_FOUND`; 409 `LAB_OPERATION_IN_PROGRESS`; 502 códigos de conexão/timeout/comando descritos na criação; 500 interno. Não enviar subnet, comando ou políticas adicionais.

### GET /api/labs/:id/firewall-status — consultar estado remoto

Mesma autorização por vínculo; `id` inteiro, sem corpo/query. Resposta 200 exata:

```json
{
  "labId":1,
  "subnet":"192.168.10.0/24",
  "databaseStatus":"liberado",
  "firewallStatus":"liberado",
  "isSynchronized":true,
  "checkedAt":"2026-11-30T15:00:00.000Z",
  "error":null
}
```

Tipos: `labId:number`, `subnet:string`, `databaseStatus:"liberado"|"bloqueado"`, `firewallStatus:"liberado"|"bloqueado"|"desconhecido"`, `isSynchronized:boolean|null`, `checkedAt:ISO string`, `error:{message:string,code:string}|null`.

Falha controlada de SSH continua sendo resposta 200 com diagnóstico:

```json
{
  "labId":1,
  "subnet":"192.168.10.0/24",
  "databaseStatus":"liberado",
  "firewallStatus":"desconhecido",
  "isSynchronized":null,
  "checkedAt":"2026-11-30T15:00:00.000Z",
  "error":{"message":"Firewall connection failed","code":"FIREWALL_CONNECTION_FAILED"}
}
```

Outros `error.code`: `FIREWALL_TIMEOUT`, `FIREWALL_COMMAND_FAILED`, `FIREWALL_STATE_UNKNOWN`. `isSynchronized:false` significa divergência; null significa desconhecido. Não altera banco nem regras. Erros HTTP: 400 parâmetro não inteiro; 401/403 comuns; 403 `LAB_ACCESS_DENIED`; 404 `LAB_NOT_FOUND`; 500 interno.

### POST /api/labs/:id/firewall-reconcile — reconciliar

Mesma autorização por vínculo; `id` inteiro, sem query. Corpo vazio `{}` (ou ausência de corpo). Nenhum campo é aceito. Reaplica somente a política persistida, quando a observação é segura e diverge, e observa novamente. Não aceita status/subnet/comando do cliente. Não muda a política persistida.

Resposta 200 exata:

```json
{
  "labId":1,
  "subnet":"192.168.10.0/24",
  "databaseStatus":"bloqueado",
  "firewallStatus":"bloqueado",
  "isSynchronized":true,
  "checkedAt":"2026-11-30T15:00:00.000Z",
  "error":null,
  "success":true,
  "changeApplied":true
}
```

Mesmos campos do status mais `success:boolean` e `changeApplied:boolean|null`. `false`: nenhuma alteração aplicada (já sincronizado ou erro antes de aplicar); `true`: comando concluído; `null`: comando falhou e pode ter aplicado antes da falha. Sucesso só ocorre com estado final sincronizado e sem erro.

Erros: 400 DTO/ID; 401/403 comuns; 403 `LAB_ACCESS_DENIED`; 404 `LAB_NOT_FOUND`; 409 `LAB_OPERATION_IN_PROGRESS`; 409 `FIREWALL_RECONCILIATION_FAILED` se divergência persiste; 502 `FIREWALL_CONNECTION_FAILED`, `FIREWALL_TIMEOUT`, `FIREWALL_COMMAND_FAILED` ou `FIREWALL_STATE_UNKNOWN`; 500 interno.

Falhas de observação/aplicação incluem os campos diagnósticos em `details`. Exemplo 502:

```json
{
  "message":"Firewall connection failed",
  "code":"FIREWALL_CONNECTION_FAILED",
  "details":{
    "labId":1,
    "subnet":"192.168.10.0/24",
    "databaseStatus":"bloqueado",
    "firewallStatus":"desconhecido",
    "isSynchronized":null,
    "checkedAt":"2026-11-30T15:00:00.000Z",
    "error":{"message":"Firewall connection failed","code":"FIREWALL_CONNECTION_FAILED"},
    "success":false,
    "changeApplied":false
  }
}
```

Erros anteriores à execução (403/404/409 de concorrência) não carregam necessariamente `details`. O frontend deve inspecionar o status HTTP e o corpo; nunca exibir "sucesso" só porque o comando pode ter sido enviado.

## Vínculos entre professores e laboratórios

Todas as três rotas são exclusivas de ADMIN ativo, incluindo leitura de histórico. Não existe endpoint de gerenciamento acessível ao professor.

### GET /api/lab-teacher-assignments

Sem corpo/parâmetros de rota. Query opcional:

| Campo | Tipo | Default/regra |
|---|---|---|
| teacherId | UUID v4 | filtra por professor |
| labId | string numérica convertida para inteiro positivo até 2147483647 | filtra por laboratório |
| status | `active`, `removed`, `all` | default `active` |

Filtros são combinados por AND. Retorna 200 `AssignmentResponse[]`, ordenado por `assignedAt DESC, id DESC`. Não há paginação. Resultados sem correspondência: `[]`, inclusive filtros por IDs inexistentes. Query inválida: 400. Demais erros: 401/403 comuns, 500 interno.

Exemplos completos de consultas:

```http
GET /api/lab-teacher-assignments
GET /api/lab-teacher-assignments?labId=1
GET /api/lab-teacher-assignments?teacherId=0aabce83-c7eb-4df6-a509-5722fc599339
GET /api/lab-teacher-assignments?labId=1&teacherId=0aabce83-c7eb-4df6-a509-5722fc599339&status=removed
GET /api/lab-teacher-assignments?labId=1&status=all
```

A consulta por `labId` atende à tela de professores responsáveis pelo laboratório. A consulta por `teacherId` atende à tela de laboratórios do professor; a propriedade `lab` traz ID e nome, não o objeto LabResponse completo. Para dados administrativos completos combinar com `/api/labs`. Para histórico usar `status=removed` ou `status=all`; não há rota `/history` de vínculos separada.

Resposta 200 de exemplo:

```json
[
  {
    "id":"1aabce83-c7eb-4df6-a509-5722fc599339",
    "teacher":{"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor"},
    "lab":{"id":1,"name":"Laboratório 1"},
    "assignedAt":"2026-11-30T15:00:00.000Z",
    "assignedBy":{"id":"2aabce83-c7eb-4df6-a509-5722fc599339","username":"administrador"},
    "status":"active",
    "removedAt":null,
    "removedBy":null
  }
]
```

### POST /api/lab-teacher-assignments

Sem parâmetros de rota/query. Corpo com exatamente dois campos obrigatórios:

```json
{"labId":1,"teacherId":"0aabce83-c7eb-4df6-a509-5722fc599339"}
```

`labId`: número inteiro positivo até 2147483647 (no JSON enviar número). `teacherId`: UUID v4. Sem campos opcionais. Não enviar `assignedBy` nem datas.

Resposta 201: AssignmentResponse ativo, como no formato anterior. `assignedAt` e `assignedBy` são definidos pelo servidor. Exige professor ativo não excluído e laboratório não excluído. Administradores não são elegíveis. Índice único parcial protege contra duplicidade mesmo em chamadas concorrentes; uma cria e a outra recebe conflito.

Erros: 400 validação; 401/403 comuns; 404 `LAB_NOT_FOUND` ou `USER_NOT_FOUND` (inclusive excluídos); 409 `TEACHER_NOT_ELIGIBLE` ou `ASSIGNMENT_ALREADY_EXISTS`; 500 interno.

```json
{"message":"Active assignment already exists","code":"ASSIGNMENT_ALREADY_EXISTS"}
```

### DELETE /api/lab-teacher-assignments/:id

`id`: UUID v4 do vínculo, não ID do professor/laboratório. Sem corpo/query. Resposta 204 sem corpo. Preenche `removedAt` e `removedBy`; preserva a linha e os responsáveis anteriores. Repetir remoção retorna 409 `ASSIGNMENT_ALREADY_REMOVED`. ID inexistente retorna 404 `ASSIGNMENT_NOT_FOUND`. Outros erros: 400 UUID inválido; 401/403 comuns; 500 interno.

Exemplo:

```http
DELETE /api/lab-teacher-assignments/1aabce83-c7eb-4df6-a509-5722fc599339
```

A remoção aguarda eventual operação em curso no mesmo laboratório. Depois do commit, novas verificações do professor recusam o acesso correspondente com 403 `LAB_ACCESS_DENIED`. Remover vínculo não altera a política de Internet nem apaga histórico. Para revincular, fazer novo POST com `labId/teacherId`; a resposta possui novo `id`, preservando o registro removido. É possível remover vínculos que apontam para usuário/laboratório já excluído, para organização do histórico.

## Blocos

| Método e rota | Perfil | Entrada | Resposta | Erros específicos |
|---|---|---|---|---|
| GET `/api/blocks` | ADMIN/PROFESSOR | sem corpo/query/parâmetros | 200 BlockResponse[], nome ASC, excluídos omitidos | 401/403 comuns, 500 |
| GET `/api/blocks/:id` | ADMIN/PROFESSOR | UUID v4 | 200 BlockResponse | 400, 404 `BLOCK_NOT_FOUND` |
| POST `/api/blocks` | ADMIN | `{name:string}` obrigatório, trim/não vazio/máx. 80 | 201 BlockResponse | 400, 409 `BLOCK_NAME_ALREADY_EXISTS` |
| PATCH `/api/blocks/:id` | ADMIN | UUID v4, mesmo corpo obrigatório da criação | 200 BlockResponse | 400, 404 `BLOCK_NOT_FOUND`, 409 `BLOCK_NAME_ALREADY_EXISTS` |
| DELETE `/api/blocks/:id` | ADMIN | UUID v4, sem corpo | 204 vazio, agora soft delete | 400, 404 `BLOCK_NOT_FOUND`, 409 `BLOCK_IN_USE` |

Nas rotas acima, salvo os campos descritos, não há query ou campos opcionais. Rotas protegidas também podem retornar erros comuns e 500. POST/PATCH de exemplo: `{"name":"Bloco A"}`. Resposta real: BlockResponse descrito no início.

DELETE não permite laboratório **não excluído** associado, independentemente de status de Internet. Remover/alterar associações primeiro com PATCH de laboratório. Laboratórios excluídos não impedem excluir bloco. Após exclusão, GET por ID e alterações retornam 404; nome continua reservado. Exemplo 409:

```json
{"message":"Block is in use by one or more labs","code":"BLOCK_IN_USE"}
```

## Usuários e seleção de professores

Todas as rotas de `/api/users` abaixo são exclusivas de ADMIN ativo.

### GET /api/users

Sem corpo/query/parâmetros/filtros. Resposta 200 `PublicUser[]`, ordenada por username, sem excluídos. Erros comuns 401/403 e 500. Exemplo:

```json
[
  {"id":"0aabce83-c7eb-4df6-a509-5722fc599339","username":"professor","email":"professor@example.com","role":"PROFESSOR","isActive":true,"createdAt":"2026-11-30T15:00:00.000Z"}
]
```

Para seleção de elegíveis, filtrar no React `role === 'PROFESSOR' && isActive === true`. Não enviar esses filtros na query esperando filtragem no servidor. A validação final sempre ocorre no POST do vínculo, inclusive se a lista estiver desatualizada. Podem ser exibidos ID, username, email, perfil, atividade e data de cadastro. Não há nome completo/matrícula nem campo `deletedAt` nessa resposta.

### PATCH /api/users/:id/active

`id`: UUID v4; sem query. Corpo obrigatório `{"isActive":true}` ou `{"isActive":false}`; booleano JSON, não string e não null. Sem outros campos opcionais. Resposta 200 PublicUser atualizada, mesmo formato acima; não muda perfil. Registra autoria em mudanças reais, preserva no-op. Erros: 400; 401/403 comuns; 403 `SELF_DEACTIVATION_NOT_ALLOWED`; 404 `USER_NOT_FOUND`; 500.

### PATCH /api/users/:id/promote-admin

`id`: UUID v4; sem corpo/query de negócio. Resposta 200 PublicUser com `role:"ADMIN"`. Se já é administrador, no-op. Não existe endpoint de rebaixamento nesta API. Erros: 400 ID; 401/403 comuns; 404 `USER_NOT_FOUND`; 500.

### DELETE /api/users/:id

`id`: UUID v4; sem corpo/query. Resposta 204 vazia. Soft delete, preserva `isActive` e perfil, registra responsável e revoga refresh sessions na mesma transação. Usuário excluído não pode acessar com access token prévio, fazer login ou renovar sessão. Não altera/apaga automaticamente linhas de vínculos nem histórias.

Erros: 400 ID; 401/403 comuns; 403 `SELF_DELETION_NOT_ALLOWED`; 404 `USER_NOT_FOUND` (inclusive repetição de exclusão); 500. Exemplo:

```json
{"message":"Users cannot delete their own account","code":"SELF_DELETION_NOT_ALLOWED"}
```

Distinção obrigatória na interface: inativo continua na listagem e pode ser reativado; excluído desaparece e não existe endpoint de restauração/listagem de excluídos. Não representar exclusão como simples `isActive:false`. E-mails/usernames excluídos continuam reservados; novo cadastro com eles retorna 409.

## Histórico e auditoria preservados

`GET /api/history`, qualquer usuário ativo autenticado, sem corpo/query/parâmetros, retorna 200 array ordenado por data DESC:

```json
[{"user":"professor","lab":"Laboratório 1","action":"Bloqueou Internet","time":"2026-11-30T15:00:00.000Z"}]
```

`action` é `"Bloqueou Internet" | "Liberou Internet"`; nomes são snapshots de operações de conectividade e continuam após exclusão. Essa rota não contém histórico de vínculos. Erros comuns 401/403 e 500.

`GET /api/history/audit`, ADMIN ativo, sem corpo/query/parâmetros, retorna 200 array de registros, por createdAt DESC:

```json
[
  {
    "id":"3aabce83-c7eb-4df6-a509-5722fc599339",
    "actorId":"2aabce83-c7eb-4df6-a509-5722fc599339",
    "actorUsernameSnapshot":"administrador",
    "action":"LAB_TEACHER_ASSIGNED",
    "resourceType":"LAB",
    "resourceId":"1",
    "result":"SUCCESS",
    "requestId":"4aabce83-c7eb-4df6-a509-5722fc599339",
    "details":{"assignmentId":"1aabce83-c7eb-4df6-a509-5722fc599339","teacherId":"0aabce83-c7eb-4df6-a509-5722fc599339"},
    "createdAt":"2026-11-30T15:00:00.000Z"
  }
]
```

`resourceId` e `requestId` podem ser null; `resourceId` é string mesmo para laboratório. `result` é `SUCCESS|FAILURE`. `details` é objeto JSON dependente da ação, não um DTO fixo. Demais campos são strings (datas ISO). Eventos novos: `LAB_TEACHER_ASSIGNED`, `LAB_TEACHER_REMOVED`, `LAB_DELETED`, `USER_DELETED`. `BLOCK_DELETED` continua existindo, agora para soft delete. Para telas de vínculos, consumir o formato estável de `/api/lab-teacher-assignments`, não derivar os vínculos da auditoria. Erros comuns 401/403 e 500.

## ALTERAÇÕES NECESSÁRIAS NO FRONTEND

1. **Cadastro/edição de laboratórios:** tornar bloco opcional. A opção “Sem bloco” envia null na edição; no cadastro pode omitir ou enviar null. Não exigir seleção automática do primeiro bloco. Não acessar `lab.block.name` sem verificar null. Exibir “Sem bloco”.
2. **Lista de laboratórios:** manter visualização para professores, incluir filtro “Sem bloco” com `withoutBlock=true`; não combinar com `blockId`. Não confundir a presença na lista com autorização de conectividade. Não há `canOperate`, `permissions` ou lista de vínculos no LabResponse.
3. **Gestão de vínculos (ADMIN):** criar tela por laboratório e/ou por professor usando filtros do mesmo endpoint. Selecionar professores ativos de `/api/users`; selecionar labs de `/api/labs`; criar por POST e remover pelo UUID do vínculo. Refazer consulta após mutações. Exibir professor, laboratório, situação, datas e administradores. Abas ativo/removido/todos usam o filtro `status`.
4. **Histórico de vínculos:** usar `status=removed`/`all`, incluindo referências excluídas. Removidos não podem ser “reativados” editando a linha; novo vínculo exige novo POST. Nomes históricos dos vínculos são os nomes atuais, enquanto histórico de conectividade usa snapshots.
5. **Botões administrativos:** criação/edição/exclusão de labs/blocos, gestão de usuários e vínculos somente para ADMIN identificado por `/auth/me`. Professor não pode editar subnet por rota alternativa. Não há consulta de vínculos próprios acessível ao professor nesta API: o frontend não deve chamar a listagem administrativa como professor ou supor uma rota `/me/labs`. Para ADMIN, a tela pode consultar todos os vínculos e antecipar permissões. Para PROFESSOR, esta versão não fornece uma flag para pré-calcular quais botões estão autorizados; as operações retornam 403 se não houver vínculo. A UI deve tratar esse retorno sem assumir permissão pela listagem e sem inventar endpoint.
6. **Bloquear/liberar/consultar/reconciliar:** ADMIN pode operar qualquer lab listado; professor depende de vínculo ativo. Em 403 `LAB_ACCESS_DENIED`, informar falta de vínculo ou revogação, cancelar indicação otimista de sucesso e atualizar a tela. A decisão final é sempre do backend. Não executar tentativas automáticas por outra rota. Em 409 `LAB_OPERATION_IN_PROGRESS`, informar operação em andamento e permitir nova tentativa explícita.
7. **Diagnóstico de firewall:** diferenciar `false` de `null` em sincronização; GET 200 pode trazer `error`. Em reconciliação, usar status HTTP e `details` para informar resultado incerto. Não substituir a política persistida pelo estado observado automaticamente.
8. **Exclusões:** tratar 204 sem JSON; remover item da tela após sucesso. Bloco com lab ativo exige desassociação primeiro. Lab bloqueado exige liberação separada; falha de verificação remota impede exclusão. Não apresentar exclusão como opção que remove automaticamente firewall.
9. **Usuários:** mostrar inativos entre registros existentes, permitir ativação ADMIN. Excluídos não aparecem e não são restauráveis por endpoint. Não oferecer administrador/inativo na seleção de professores. Tratar listagens desatualizadas por 404/409 ao criar vínculo.
10. **Sessão:** 401 após exclusão encerra uso local da sessão; 403 `ACCOUNT_INACTIVE` comunica desativação. 403 `LAB_ACCESS_DENIED` é apenas falta de autorização naquele laboratório e não exige logout. Manter tratamento distinto de 401 e 403.
11. **Autoria:** não acrescentar campos de autoria aos formulários. As colunas existem no banco e os eventos podem ser consultados na auditoria ADMIN; os serializers de laboratório/bloco/usuário não expõem `updatedBy/deletedBy` diretamente.
