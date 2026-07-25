# Tutorial completo — VEX Fretes por Planilha

Este tutorial instala o app sem credenciais dos Correios. O app calcula apenas o valor mostrado e cobrado no checkout. A postagem e a etiqueta continuam sendo feitas manualmente.

## 1. Conferir o plano da loja

Antes de começar, confirme se a loja permite tarifas calculadas por app/transportadora. A função normalmente está disponível no Advanced e Plus. No Grow, pode depender de cobrança anual ou adicional contratado. Basic e Starter normalmente não oferecem o recurso.

No admin da loja:

1. Clique em **Configurações**.
2. Clique em **Plano**.
3. Confira o plano.
4. Em caso de dúvida, abra o suporte Shopify e peça confirmação de **third-party carrier-calculated shipping**.

## 2. Colocar o projeto no GitHub

1. Extraia o ZIP.
2. Acesse o GitHub.
3. Clique no botão **+** no canto superior direito.
4. Clique em **New repository**.
5. Nome: `vex-fretes-planilhas-shopify`.
6. Selecione **Private**.
7. Clique em **Create repository**.
8. Na página do repositório, clique em **uploading an existing file**.
9. Arraste todos os arquivos e pastas de dentro da pasta do projeto. Não envie uma pasta externa contendo o projeto; envie diretamente `src`, `public`, `package.json`, `Dockerfile` etc.
10. Clique em **Commit changes**.

## 3. Criar o app no Shopify Dev Dashboard

1. Acesse o Shopify Dev Dashboard da sua organização Partner.
2. No menu esquerdo, clique em **Apps**.
3. Clique em **Create app**.
4. Clique em **Start from Dev Dashboard**.
5. Nome: `VEX Fretes Correios`.
6. Clique em **Create**.
7. Abra **Settings**.
8. Copie o **Client ID**.
9. Clique para revelar e copie o **Client secret**. Guarde os dois.

Ainda não lance a versão, porque falta a URL da hospedagem.

## 4. Criar o PostgreSQL no Render

1. Entre no Render.
2. Clique em **New +**.
3. Clique em **Postgres**.
4. Name: `vex-fretes-db`.
5. Database: `vex_fretes`.
6. User: pode manter o gerado pelo Render.
7. Region: escolha a mais próxima disponível e use a mesma região no Web Service.
8. Plan: escolha um plano persistente adequado.
9. Clique em **Create Database**.
10. Quando estiver pronto, copie a **Internal Database URL**.

## 5. Criar o servidor no Render

1. No Render, clique em **New +**.
2. Clique em **Web Service**.
3. Clique em **Build and deploy from a Git repository**.
4. Conecte o GitHub, caso seja solicitado.
5. Selecione `vex-fretes-planilhas-shopify`.
6. Name: `vex-fretes-planilhas-shopify`.
7. Region: a mesma do PostgreSQL.
8. Branch: `main`.
9. Runtime: o Render deve identificar **Docker** pelo Dockerfile.
10. Instance Type: use uma instância sem suspensão automática. O checkout precisa de resposta rápida.
11. Abra **Environment Variables** e adicione:

- `NODE_ENV` = `production`
- `PORT` = `3000`
- `APP_URL` = `https://placeholder.invalid`
- `DATABASE_URL` = a Internal Database URL copiada
- `SHOPIFY_API_KEY` = Client ID da Shopify
- `SHOPIFY_API_SECRET` = Client secret da Shopify
- `SHOPIFY_API_VERSION` = `2026-07`
- `SHOPIFY_SCOPES` = `write_shipping`

12. Gere duas chaves diferentes com o comando abaixo no terminal do seu computador:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

13. Adicione a primeira em `APP_ENCRYPTION_KEY`.
14. Rode o comando novamente e adicione a segunda em `APP_SESSION_SECRET`.
15. Clique em **Create Web Service**.
16. Espere o deploy terminar.
17. Copie a URL do serviço, por exemplo `https://vex-fretes-planilhas-shopify.onrender.com`.
18. No Render, abra o serviço.
19. Clique em **Environment**.
20. Edite `APP_URL` e coloque a URL exata, sem barra no final.
21. Clique em **Save Changes**.
22. Clique em **Manual Deploy** → **Deploy latest commit**.
23. Abra `https://SUA-URL/health`. Deve aparecer um JSON com `"ok": true`.

## 6. Configurar a versão do app na Shopify

1. Volte ao Shopify Dev Dashboard.
2. Abra o app `VEX Fretes Correios`.
3. Clique em **Versions**.
4. Crie ou edite uma versão.
5. Em **App URL**, coloque a URL do Render.
6. Em **Allowed redirection URL(s)**, adicione `https://SUA-URL/auth/callback`.
7. Em **App scopes**, adicione `write_shipping`.
8. Selecione a versão de webhooks mais recente disponível; o app não depende de webhook para calcular o frete.
9. Confirme que o app não está configurado como embedded, pois este painel abre em página própria.
10. Clique em **Release**.

## 7. Escolher distribuição personalizada

1. Dentro do app, abra **Distribution** ou o atalho para **App distribution**.
2. Clique em **Choose distribution** ou **Select distribution method**.
3. Escolha **Custom distribution**.
4. Confirme a distribuição personalizada.
5. Informe o domínio `nomedaloja.myshopify.com` quando solicitado.
6. Gere e copie o link de instalação.
7. Abra o link estando logado como proprietário ou usuário autorizado da loja.
8. Clique em **Install app**.
9. Autorize a permissão de frete.

Ao terminar, o painel VEX abrirá.

## 8. Importar as planilhas

No painel do app:

1. No bloco **1 — Importar as duas planilhas**, clique em **Escolher arquivos**.
2. Selecione ao mesmo tempo:
   - `POSTAL E MARKETING-2026.xlsx`
   - `ENCOMENDAS_2026.xlsx`
3. Clique em **Importar planilhas**.
4. Role até **Tabelas ativas**.
5. Confira se aparecem pelo menos Impresso Nacional, SEDEX e PAC.

## 9. Configurar o cálculo

1. Vá ao bloco **3 — Configurar o cálculo**.
2. Em **CEP de origem**, informe o CEP de onde os pedidos serão enviados.
3. Em **Nível da coluna regional**, mantenha `4 — Conservador, recomendado`.
4. Deixe **Cidades prioritárias** vazio, a menos que queira forçar cidades específicas para o grupo P.
5. Informe as dimensões médias da caixa.
6. Deixe acréscimo e taxa fixa em zero inicialmente.
7. Em serviços, marque apenas:
   - Impresso Nacional;
   - SEDEX;
   - PAC.
8. Na regra do Impresso:
   - escolha **Todos os produtos do carrinho** somente se a loja vender apenas itens elegíveis;
   - ou escolha **Somente SKUs com prefixo** e use `LIVRO,BOOK`.
9. Clique em **Salvar configurações**.
10. Confira a mensagem com a cidade e o estado identificados para a origem.

## 10. Registrar a transportadora

1. No bloco **4 — Ativar na Shopify**, clique em **Registrar transportadora na Shopify**.
2. Aguarde voltar ao painel.
3. Confira se o selo superior mudou para **Transportadora ativa**.

Se aparecer erro de plano, a loja não tem third-party carrier-calculated shipping habilitado.

## 11. Adicionar a tarifa ao perfil de frete

No admin Shopify:

1. Clique em **Configurações**.
2. Clique em **Frete e entrega**.
3. Em **Perfis de frete**, abra o perfil que contém os produtos.
4. Confira se existe uma zona com o Brasil. Caso não exista, clique em **Criar zona** ou **Adicionar zona**, dê o nome `Brasil`, selecione Brasil e conclua.
5. Na zona Brasil, clique em **Adicionar opção de frete**.
6. No tipo de tarifa, escolha **Tarifa calculada por transportadora ou app** / **Carrier or app calculated**.
7. Clique em **Escolher transportadora e apps**.
8. Selecione **VEX Fretes Correios**.
9. Marque os serviços que a Shopify listar.
10. Clique em **Concluído**.
11. Clique em **Salvar** no perfil.

## 12. Cadastrar pesos dos produtos

Para cada produto físico:

1. No admin Shopify, clique em **Produtos**.
2. Abra o produto.
3. Abra cada variante, quando houver.
4. Na área de frete, marque que é um produto físico.
5. Informe o peso real correto.
6. Clique em **Salvar**.

Produto com peso zero pode fazer o app não devolver frete.

## 13. Testar no painel

1. Volte ao app.
2. No bloco **5 — Testar antes de publicar**, informe um CEP de destino.
3. Informe um peso em gramas.
4. Use um SKU elegível para Impresso, como `LIVRO-TESTE`.
5. Clique em **Calcular fretes**.
6. Confira os valores e o diagnóstico técnico, que mostrará a coluna utilizada, por exemplo `E4` ou `I4`.

Teste pelo menos:

- um CEP da mesma cidade da origem;
- outro CEP do mesmo estado;
- uma capital de outro estado;
- uma cidade do interior de outro estado;
- pesos de 300 g, 500 g, 1 kg e acima de 1 kg.

## 14. Testar no checkout real

1. Abra a loja em janela anônima.
2. Adicione um produto com peso ao carrinho.
3. Vá ao checkout.
4. Informe nome e endereço completos.
5. Digite um CEP brasileiro.
6. Aguarde as opções Impresso, PAC e/ou SEDEX aparecerem.
7. Repita com CEPs diferentes e compare os valores.

## 15. Atualizar preços no futuro

Quando receber novas planilhas:

1. Abra o app.
2. Clique em **Escolher arquivos**.
3. Selecione as novas planilhas.
4. Clique em **Importar planilhas**.

O app substitui as tabelas do mesmo serviço; não é necessário reinstalar.
