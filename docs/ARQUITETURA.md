# Arquitetura — versão sem API dos Correios

## Fluxo do checkout

1. O cliente informa o endereço no checkout.
2. A Shopify faz POST no callback público do `CarrierService`.
3. O payload contém destino e itens do carrinho.
4. O app soma os pesos e calcula o peso tarifável.
5. O app identifica cidade e UF do destino:
   - usa cidade/estado enviados pela Shopify;
   - se faltarem, consulta ViaCEP sem chave;
   - se a consulta falhar, infere a UF pela faixa do CEP.
6. O app classifica a rota em `L`, `E`, `N`, `P` ou `I`.
7. O app combina o grupo com o nível configurado, por exemplo `I4`.
8. O app busca o preço da faixa de peso na planilha importada.
9. O app devolve as tarifas em centavos de real para a Shopify.

## Componentes

- Express: servidor HTTP.
- PostgreSQL: lojas, tabelas importadas, configurações e logs.
- SheetJS: leitura dos arquivos Excel.
- Shopify Admin GraphQL: criação e atualização do CarrierService.
- OAuth: instalação em loja cliente.
- ViaCEP: apoio opcional para resolver cidade/UF, sem credenciais.

## Disponibilidade

O servidor precisa permanecer publicado em HTTPS. Ele não fica dentro do tema e não funciona apenas com o ZIP instalado na Shopify. A Shopify chama o callback durante o checkout.

## Segurança

- Token offline da Shopify criptografado com AES-256-GCM.
- Callback protegido por token aleatório por loja.
- Cookies assinados e HTTP-only.
- Upload limitado por tamanho e extensão.
- Banco com queries parametrizadas.
