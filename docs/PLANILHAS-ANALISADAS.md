# Análise das planilhas recebidas

Arquivos:

- `POSTAL E MARKETING-2026.xlsx`
- `ENCOMENDAS_2026.xlsx`

## POSTAL E MARKETING-2026.xlsx

Aba utilizada: **IMPRESSO**.

Serviços identificados:

- `20133` — Impresso Nacional
- `20192` — Impresso Registrado Módico a faturar

A tabela possui faixas até 1.000 g e valor por kg ou fração adicional. O preço é nacional e pode ser calculado diretamente pelo peso, sem selecionar coluna regional.

## ENCOMENDAS_2026.xlsx

Abas identificadas:

- SEDEX — `03220`
- PAC — `03298`
- MINI ENVIOS — `04227`
- SEDEX 10 — `03158`
- SEDEX 12 — `03140`
- SEDEX Ponto de Coleta — `04090`
- PAC Ponto de Coleta — `04000`

As tabelas usam faixas de peso e colunas regionais `L`, `E`, `N`, `P` e `I`, com níveis de 1 a 4.

## Informação que não está nos arquivos

As instruções citam documentos externos de precificação local, capital, divisa, interior prioritário e matriz origem–destino. Esses documentos não acompanham os dois arquivos. Assim, somente as duas planilhas não permitem reproduzir exatamente a escolha oficial entre, por exemplo, `I1`, `I2`, `I3` e `I4`.

## Regra funcional implementada sem credenciais

O app identifica cidade e UF do CEP e escolhe o grupo:

- `L`: mesma cidade da origem;
- `E`: mesmo estado;
- `N`: capital de outro estado;
- `P`: cidade incluída pelo lojista na lista de prioritárias;
- `I`: demais destinos interestaduais.

O nível é configurável. O padrão é 4 por ser o valor mais conservador dentro do grupo. Quando uma aba não possui o grupo escolhido, o app seleciona o grupo compatível mais próximo disponível.

Essa regra permite cobrar um valor variável por CEP usando os preços importados, mas não é uma reprodução da matriz contratual ausente.

## Peso cúbico

Para peso real de até 5 kg, o app usa o peso real. Acima disso, compara o peso real com o peso cúbico calculado pelas dimensões padrão configuradas no painel e usa o maior.
