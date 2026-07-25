# VEX Fretes por Planilha para Shopify

App personalizado que importa tabelas comerciais em Excel e devolve tarifas calculadas no checkout da Shopify, sem credenciais dos Correios e sem geração de etiquetas.

## O que esta versão faz

- Instalação como app de distribuição personalizada criado no Shopify Dev Dashboard.
- OAuth Shopify com escopo `write_shipping`.
- Registro de um `CarrierService` chamado **VEX Fretes Correios**.
- Upload simultâneo de `POSTAL E MARKETING-2026.xlsx` e `ENCOMENDAS_2026.xlsx`.
- Leitura automática das abas de Impresso, SEDEX, PAC, Mini Envios, SEDEX 10/12 e Ponto de Coleta.
- Cálculo pelo peso total do carrinho e CEP de destino.
- Identificação de cidade/UF pela própria requisição da Shopify e, quando necessário, consulta gratuita ao ViaCEP sem chave.
- Fallback local de UF pela faixa numérica do CEP, para o cálculo não depender totalmente do ViaCEP.
- Classificação automática de rota:
  - `L`: mesma cidade;
  - `E`: mesmo estado;
  - `N`: capital de outro estado;
  - `P`: cidade prioritária configurada;
  - `I`: demais destinos interestaduais.
- Nível regional configurável de 1 a 4; padrão `4`, conservador.
- Peso cúbico acima de 5 kg com dimensões padrão configuráveis.
- Impresso Nacional limitado por prefixos de SKU, se desejado.
- Acréscimo percentual e taxa fixa.
- Testador de frete no painel.
- Substituição opcional por uma matriz CEP → coluna, caso a operação receba a matriz exata futuramente.

## Limitação das planilhas recebidas

As planilhas têm os preços das colunas `L1...L4`, `E1...E4`, `N1...N4`, `P1...P4` e `I1...I4`, mas não incluem os documentos externos que definem exatamente qual nível 1, 2, 3 ou 4 vale para cada origem e destino.

Por isso, esta versão funciona sem API dos Correios usando uma regra operacional transparente. O padrão é o nível 4 dentro do grupo de destino, reduzindo o risco de cobrar abaixo do custo. Isso não deve ser apresentado como uma reprodução exata da matriz contratual dos Correios.

## O que o app não faz

- Não gera etiqueta.
- Não compra postagem.
- Não envia dados aos Correios.
- Não consulta preço ou prazo contratado dos Correios.
- Não garante disponibilidade operacional de SEDEX 10, SEDEX 12, Mini Envios ou Ponto de Coleta para todos os CEPs. Esses serviços ficam desativados por padrão.

## Pré-requisitos

- Node.js 22 ou Docker.
- PostgreSQL.
- URL pública HTTPS sempre disponível.
- App no Shopify Dev Dashboard.
- Loja com third-party carrier-calculated shipping habilitado.
- Pesos corretos em todas as variantes Shopify.

## Variáveis de ambiente

```env
PORT=3000
NODE_ENV=production
APP_URL=https://seu-app.onrender.com
DATABASE_URL=postgresql://usuario:senha@host:5432/banco?sslmode=require
SHOPIFY_API_KEY=client_id_do_app
SHOPIFY_API_SECRET=client_secret_do_app
SHOPIFY_API_VERSION=2026-07
SHOPIFY_SCOPES=write_shipping
APP_ENCRYPTION_KEY=chave_hexadecimal_de_64_caracteres
APP_SESSION_SECRET=outra_chave_longa_e_aleatoria
```

Gerar as chaves:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Rodar localmente

```bash
cp .env.example .env
# No .env local, use:
# DATABASE_URL=postgresql://vex:vex_local@db:5432/vex_fretes

docker compose up --build
```

## Testes

```bash
npm install
npm run check
npm test
```

## Estrutura

```text
src/server.js    rotas, OAuth, painel e callback de frete
src/parser.js    leitura das planilhas
src/cep.js       identificação de localidade e regra automática de rota
src/engine.js    cálculo das tarifas
src/rates.js     faixas de peso, peso cúbico e resposta Shopify
src/shopify.js   OAuth, GraphQL e CarrierService
src/db.js        PostgreSQL
src/ui.js        painel administrativo
```

O tutorial completo está em `docs/TUTORIAL-COMPLETO.md`.
