const SERVICE_LABELS = {
  IMPRESSO_NACIONAL: "Impresso Nacional",
  IMPRESSO_REG_MODICO: "Impresso Registrado Módico",
  SEDEX: "SEDEX",
  PAC: "PAC",
  MINI_ENVIOS: "Mini Envios",
  SEDEX_10: "SEDEX 10",
  SEDEX_12: "SEDEX 12",
  SEDEX_PC: "SEDEX Ponto de Coleta",
  PAC_PC: "PAC Ponto de Coleta",
};

const DEFAULT_ENABLED = new Set(["IMPRESSO_NACIONAL", "SEDEX", "PAC"]);

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function checked(value) {
  return value ? "checked" : "";
}

function selected(value, expected) {
  return String(value ?? "") === String(expected) ? "selected" : "";
}

function formatDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Sao_Paulo",
  }).format(new Date(value));
}

function formatServices(services = []) {
  return services.map((service) => SERVICE_LABELS[service] || service).join(", ") || "—";
}

function serviceCheckbox(settings, key) {
  const hasConfiguration = settings.enabledServices && typeof settings.enabledServices === "object";
  const isEnabled = hasConfiguration ? Boolean(settings.enabledServices[key]) : DEFAULT_ENABLED.has(key);
  return `<label class="check"><input type="checkbox" name="service_${key}" ${checked(isEnabled)}> ${escapeHtml(SERVICE_LABELS[key])}</label>`;
}

function layout({ title, body }) {
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} · VEX Fretes</title>
  <link rel="stylesheet" href="/app.css">
</head>
<body>
  <header class="topbar"><div class="topbar__inner"><div class="brand"><span class="brand__mark">VEX</span><span>Fretes por Planilha</span></div><span class="topbar__badge">Shopify CarrierService</span></div></header>
  <main class="shell">${body}</main>
  <footer class="footer">VEX Fretes por Planilha · cálculo de preço, sem geração de etiquetas</footer>
</body>
</html>`;
}

export function renderHome({ error = "" } = {}) {
  return layout({
    title: "Instalar",
    body: `
      <section class="hero card">
        <div>
          <span class="eyebrow">APP PRIVADO SHOPIFY</span>
          <h1>Frete calculado pelas suas planilhas.</h1>
          <p>Importe as tabelas comerciais, informe a loja e o app passa a devolver as tarifas no checkout sem pedir credenciais dos Correios.</p>
        </div>
      </section>
      ${error ? `<div class="alert alert--error">${escapeHtml(error)}</div>` : ""}
      <section class="card narrow">
        <h2>Conectar uma loja</h2>
        <form action="/install" method="get" class="stack">
          <label>Domínio myshopify.com<input name="shop" placeholder="sua-loja.myshopify.com" required></label>
          <button class="button button--primary" type="submit">Instalar na Shopify</button>
        </form>
      </section>
    `,
  });
}

export function renderDashboard({ shop, tables = [], logs = [], routeCount = 0, notice = "", error = "" }) {
  const settings = shop.settings || {};
  const carrierOk = shop.carrier_status === "ACTIVE";
  const tableRows = tables.length
    ? tables.map((table) => {
      const bands = table.data?.bands?.length || 0;
      const routes = table.data?.routeCodes?.join(", ") || "Nacional por peso";
      return `<tr><td><strong>${escapeHtml(table.display_name)}</strong><br><small>${escapeHtml(table.service)}</small></td><td>${escapeHtml(table.source_file)}<br><small>${escapeHtml(table.source_sheet)}</small></td><td>${bands} faixa(s)<br><small>${escapeHtml(routes)}</small></td><td>${escapeHtml(formatDate(table.imported_at))}</td></tr>`;
    }).join("")
    : `<tr><td colspan="4" class="empty">Nenhuma tabela importada.</td></tr>`;

  const logRows = logs.length
    ? logs.map((log) => `<tr><td>${escapeHtml(log.file_name)}</td><td>${escapeHtml(formatServices(log.services))}</td><td>${log.warnings?.length ? escapeHtml(log.warnings.join(" | ")) : "Sem alertas"}</td><td>${escapeHtml(formatDate(log.created_at))}</td></tr>`).join("")
    : `<tr><td colspan="4" class="empty">Nenhuma importação realizada.</td></tr>`;

  const originLabel = settings.originCity && settings.originState
    ? `${settings.originCity}/${settings.originState}`
    : shop.origin_cep || "Não configurada";

  return layout({
    title: "Painel",
    body: `
      <section class="page-head">
        <div><span class="eyebrow">LOJA CONECTADA</span><h1>${escapeHtml(shop.shop)}</h1></div>
        <span class="status ${carrierOk ? "status--ok" : shop.carrier_status === "ERROR" ? "status--error" : "status--warn"}">${carrierOk ? "Transportadora ativa" : shop.carrier_status === "ERROR" ? "Erro na transportadora" : "Transportadora pendente"}</span>
      </section>
      ${notice ? `<div class="alert alert--success">${escapeHtml(notice)}</div>` : ""}
      ${error ? `<div class="alert alert--error">${escapeHtml(error)}</div>` : ""}
      ${shop.carrier_error ? `<div class="alert alert--error"><strong>Shopify:</strong> ${escapeHtml(shop.carrier_error)}</div>` : ""}

      <section class="metrics">
        <article class="card metric"><strong>${tables.length}</strong><span>serviços importados</span></article>
        <article class="card metric"><strong>${escapeHtml(originLabel)}</strong><span>origem do cálculo</span></article>
        <article class="card metric"><strong>Nível ${escapeHtml(settings.routeTier || 4)}</strong><span>faixa regional usada</span></article>
        <article class="card metric"><strong>${routeCount}</strong><span>substituições manuais</span></article>
      </section>

      <section class="grid grid--2">
        <article class="card">
          <span class="step">1</span>
          <h2>Importar as duas planilhas</h2>
          <p>Selecione os arquivos originais. O app identifica automaticamente as abas de Impresso, SEDEX, PAC e demais serviços compatíveis.</p>
          <form action="/app/import" method="post" enctype="multipart/form-data" class="stack">
            <input type="hidden" name="shop" value="${escapeHtml(shop.shop)}">
            <label>Planilhas XLSX/XLS<input type="file" name="tables" accept=".xlsx,.xls" multiple required></label>
            <button class="button button--primary" type="submit">Importar planilhas</button>
          </form>
          <p class="hint">Não é necessário login, contrato, cartão de postagem ou chave dos Correios.</p>
        </article>

        <article class="card">
          <span class="step">2</span>
          <h2>Como o CEP vira uma tarifa</h2>
          <p>O checkout envia CEP, cidade, estado e peso. O app classifica o destino e escolhe uma coluna da tabela:</p>
          <ol class="mini-steps">
            <li><strong>L</strong>: mesma cidade da origem.</li>
            <li><strong>E</strong>: outra cidade do mesmo estado.</li>
            <li><strong>N</strong>: capital de outro estado.</li>
            <li><strong>P</strong>: cidade prioritária configurada.</li>
            <li><strong>I</strong>: demais destinos interestaduais.</li>
          </ol>
          <p class="hint">O nível 4 é o padrão conservador, porque as planilhas recebidas não incluem a matriz oficial que separa os níveis 1, 2, 3 e 4.</p>
        </article>
      </section>

      <section class="card">
        <span class="step">3</span>
        <h2>Configurar o cálculo</h2>
        <form action="/app/settings" method="post" class="stack">
          <input type="hidden" name="shop" value="${escapeHtml(shop.shop)}">
          <div class="grid grid--3 compact">
            <label>CEP de origem<input name="originCep" value="${escapeHtml(shop.origin_cep || "")}" placeholder="00000000" inputmode="numeric" required></label>
            <label>Nível da coluna regional
              <select name="routeTier">
                <option value="4" ${selected(settings.routeTier || 4, 4)}>4 — Conservador, recomendado</option>
                <option value="3" ${selected(settings.routeTier, 3)}>3 — Alto</option>
                <option value="2" ${selected(settings.routeTier, 2)}>2 — Intermediário</option>
                <option value="1" ${selected(settings.routeTier, 1)}>1 — Mais econômico</option>
              </select>
            </label>
            <label>Cidades prioritárias <span class="optional">opcional</span><input name="priorityCities" value="${escapeHtml(settings.priorityCities || "")}" placeholder="Campinas, Ribeirão Preto"></label>
            <label>Comprimento padrão da caixa (cm)<input type="number" min="1" step="0.1" name="packageLengthCm" value="${escapeHtml(settings.packageLengthCm || 20)}"></label>
            <label>Largura padrão da caixa (cm)<input type="number" min="1" step="0.1" name="packageWidthCm" value="${escapeHtml(settings.packageWidthCm || 20)}"></label>
            <label>Altura padrão da caixa (cm)<input type="number" min="1" step="0.1" name="packageHeightCm" value="${escapeHtml(settings.packageHeightCm || 5)}"></label>
            <label>Acréscimo (%)<input type="number" min="-100" step="0.01" name="markupPercent" value="${escapeHtml(settings.markupPercent || 0)}"></label>
            <label>Taxa fixa (R$)<input type="number" min="0" step="0.01" name="handlingFee" value="${escapeHtml(settings.handlingFee || 0)}"></label>
          </div>

          <h3>Serviços exibidos no checkout</h3>
          <div class="checks">${Object.keys(SERVICE_LABELS).map((key) => serviceCheckbox(settings, key)).join("")}</div>
          <p class="hint">Comece somente com Impresso Nacional, PAC e SEDEX. Mini Envios e serviços especiais devem ser ativados apenas quando fizerem sentido para a operação.</p>

          <h3>Regra do Impresso Nacional</h3>
          <div class="grid grid--2 compact">
            <label>Elegibilidade
              <select name="impressoEligibility">
                <option value="ALL" ${selected(settings.impressoEligibility || "ALL", "ALL")}>Todos os produtos do carrinho</option>
                <option value="SKU_PREFIX" ${selected(settings.impressoEligibility, "SKU_PREFIX")}>Somente SKUs com prefixo</option>
                <option value="DISABLED" ${selected(settings.impressoEligibility, "DISABLED")}>Desativado</option>
              </select>
            </label>
            <label>Prefixos de SKU, separados por vírgula<input name="impressoSkuPrefixes" value="${escapeHtml(settings.impressoSkuPrefixes || "LIVRO,BOOK")}"></label>
          </div>
          <button class="button button--primary" type="submit">Salvar configurações</button>
        </form>
      </section>

      <section class="grid grid--2">
        <article class="card">
          <span class="step">4</span>
          <h2>Ativar na Shopify</h2>
          <p>Registre o callback do app. Depois adicione a tarifa calculada ao perfil de frete que contém os produtos.</p>
          <form action="/app/carrier" method="post" class="stack">
            <input type="hidden" name="shop" value="${escapeHtml(shop.shop)}">
            <button class="button button--primary" type="submit">Registrar transportadora na Shopify</button>
          </form>
          <ol class="mini-steps">
            <li>Shopify → Configurações → Frete e entrega.</li>
            <li>Abra o perfil de frete dos produtos.</li>
            <li>Na zona Brasil, clique em adicionar opção de frete.</li>
            <li>Escolha tarifa calculada por app e selecione VEX Fretes Correios.</li>
            <li>Salve o perfil.</li>
          </ol>
        </article>

        <article class="card">
          <span class="step">5</span>
          <h2>Testar antes de publicar</h2>
          <form action="/app/test" method="post" class="stack">
            <input type="hidden" name="shop" value="${escapeHtml(shop.shop)}">
            <label>CEP de destino<input name="destinationCep" placeholder="01310100" inputmode="numeric" required></label>
            <label>Peso total (g)<input type="number" name="weightGrams" value="500" min="1" required></label>
            <label>SKU de teste<input name="sku" value="LIVRO-TESTE"></label>
            <button class="button" type="submit">Calcular fretes</button>
          </form>
        </article>
      </section>

      <section class="card">
        <span class="step">6</span>
        <h2>Substituição avançada por CEP <span class="optional">opcional</span></h2>
        <p>O app já funciona sem este arquivo. Use somente se no futuro você receber uma matriz exata dizendo qual coluna deve ser aplicada a cada faixa de CEP; a substituição terá prioridade sobre a regra automática.</p>
        <form action="/app/routes" method="post" enctype="multipart/form-data" class="grid grid--3 compact align-end">
          <input type="hidden" name="shop" value="${escapeHtml(shop.shop)}">
          <label>CSV ou XLSX de rotas<input type="file" name="routes" accept=".csv,.xlsx,.xls" required></label>
          <a class="button" href="/downloads/rotas-cep.csv">Baixar modelo</a>
          <button class="button" type="submit">Importar substituições</button>
        </form>
      </section>

      <section class="card table-card">
        <h2>Tabelas ativas</h2>
        <div class="table-wrap"><table><thead><tr><th>Serviço</th><th>Arquivo e aba</th><th>Faixas e colunas</th><th>Importado</th></tr></thead><tbody>${tableRows}</tbody></table></div>
      </section>

      <section class="card table-card">
        <h2>Histórico de importações</h2>
        <div class="table-wrap"><table><thead><tr><th>Arquivo</th><th>Serviços</th><th>Alertas</th><th>Data</th></tr></thead><tbody>${logRows}</tbody></table></div>
      </section>
    `,
  });
}

export function renderTestResult({ shop, payload, rates, diagnostics = [] }) {
  return layout({
    title: "Teste de frete",
    body: `
      <section class="page-head"><div><span class="eyebrow">RESULTADO DO TESTE</span><h1>${escapeHtml(shop)}</h1></div></section>
      <section class="card">
        <h2>Tarifas retornadas</h2>
        ${rates.length ? `<div class="rate-list">${rates.map((rate) => `<article class="rate-row"><div><strong>${escapeHtml(rate.service_name)}</strong><span>${escapeHtml(rate.description)}</span></div><b>${new Intl.NumberFormat("pt-BR", { style: "currency", currency: rate.currency || "BRL" }).format(Number(rate.total_price) / 100)}</b></article>`).join("")}</div>` : `<div class="alert alert--error">Nenhuma tarifa foi encontrada para esse teste.</div>`}
        ${diagnostics.length ? `<h3>Diagnóstico técnico</h3><ul>${diagnostics.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>` : ""}
        <details><summary>Payload usado</summary><pre>${escapeHtml(JSON.stringify(payload, null, 2))}</pre></details>
        <a class="button" href="/app?shop=${encodeURIComponent(shop)}">Voltar ao painel</a>
      </section>
    `,
  });
}

export function renderErrorPage({ title = "Erro", message, status = 500 }) {
  return layout({
    title,
    body: `<section class="card narrow"><span class="eyebrow">ERRO ${status}</span><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><a class="button" href="/">Voltar</a></section>`,
  });
}
