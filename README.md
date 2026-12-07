# SIGEL
## Sistema de Gestão de Estoque e Locação

## Requisitos

- Docker Engine

## Como executar

Execute `docker compose up -d` para iniciar o sistema.

Frontend estará disponível em `http://localhost:5173`, backend em `http://localhost:4000` e banco de dados em `localhost:5432` (acessível por padrão com usuário `myuser` e senha `mypassword`).

## Funcionalidades RF19 e RF_F4

O SIGEL inclui os módulos de **Registro de Locação de Equipamentos** e **Registro de Devolução e Vistoria**.

- Locação: selecione cliente, datas e modelo/quantidade de equipamentos; confira o resumo; confirme para reservar as unidades e gravar o funcionário responsável.
- Devolução: selecione uma locação pendente; confira cada equipamento; registre a data real e marque cada unidade como boa ou danificada. Itens bons voltam para `disponivel`; itens danificados passam para `manutencao`.
- Permissões: `RegisterRentals` e `RegisterReturns`, verificadas tanto nas rotas da API quanto nas rotas/telas React.

A migration `1731200000000-create-rentals-and-returns` cria as tabelas e adiciona as permissões. Ela é executada pelo TypeORM ao iniciar o backend.

Conta de demonstração criada pela migration: `funcionario@eventpro.com.br` / `Teste123!`. A migration também cria um cliente e três unidades de equipamento para testar locação e devolução.

## Operações e relatórios

O módulo de operações permite registrar solicitações internas de aquisição, aprová-las ou rejeitá-las, registrar entradas por compra e retorno de manutenção e consultar relatórios de estoque, financeiro e desempenho promocional. Os acessos são controlados pelas permissões `ManageAcquisitionRequests`, `EvaluateAcquisitionRequests`, `ManageStockEntries` e `ReadReports`; `ReadEmployees` libera consulta de funcionários sem conceder permissão para alterá-los, e `ManageCatalog` permite gerenciar categorias, equipamentos e pacotes promocionais.

A migration `1731500000000-create-operations` cria as tabelas do módulo e registra as permissões. O relatório financeiro considera títulos financeiros e parcelas de locação.

## Logins de demonstração

- admin@eventpro.com.br - Teste123!
- funcionario@eventpro.com.br - Teste123!
- cliente@eventpro.com.br - Teste123!

A migração 1731400000000 redefine as senhas em bancos existentes e cria o login Cliente se ausente. O perfil Cliente novo não tem permissões administrativas; não existe portal de cliente neste projeto. Para aplicar, execute `docker compose up -d --build` e confira `docker compose logs --tail=100 backend`. Não remova o volume. Se necessário, execute o SQL avulso com `docker compose exec -T database psql -v ON_ERROR_STOP=1 -U myuser -d mydatabase -f /dev/stdin` recebendo o conteúdo de corrigir-logins.sql pela entrada padrão. Senhas compartilhadas apenas para demonstração.
