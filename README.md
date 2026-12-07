# SIGEL
## Sistema de Gestão de Estoque e Locação

## Requisitos

- Docker Engine

## Como executar

Execute `docker compose up -d` para iniciar o sistema.

Frontend estará disponível em `http://localhost:5173`, backend em `http://localhost:4000` e banco de dados em `localhost:5432`, com as credenciais de desenvolvimento definidas no `docker-compose.yml`.

## Massa local de desenvolvimento

Em `backend/`, execute `yarn seed:dev` para recriar a massa do banco local `mydatabase`. **Esse comando apaga os dados de negócio existentes**, preserva o usuário administrador e as tabelas de perfis/permissões, e remove as sessões ativas. `yarn seed:dev:check` valida as inserções em uma transação revertida; migrations pendentes ainda podem ser aplicadas pelo TypeORM.

A massa usa nomes e endereços fictícios, e-mails no domínio reservado `.test` e CPFs/CNPJs sintéticos com dígitos verificadores válidos. O seed não cria contas de funcionário; cadastre usuários e vincule-os a funcionários ativos para habilitar operações que exigem funcionário. A senha do administrador preservado não é alterada.
