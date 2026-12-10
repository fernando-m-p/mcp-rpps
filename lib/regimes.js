import { parse } from "csv-parse/sync";

let cache = null;
let ultimaAtualizacao = 0;

const CACHE_TTL = 5 * 60 * 60 * 1000; // 5 horas

function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function normalizarCNPJ(cnpj) {
  return String(cnpj ?? "").replace(/\D/g, "");
}

function converterData(valor) {
  if (!valor || valor === "NULL") {
    return new Date().toISOString().substring(0, 10);
  }

  return String(valor).substring(0, 10);
}

export async function carregarRegimes() {
  const agora = new Date().getTime();

  if (
    cache &&
    agora - ultimaAtualizacao < CACHE_TTL
  ) {
    return cache;
  }

  const url = process.env.CSV_FILE_URL_HISTORICO;

  if (!url) {
    throw new Error(
      "Variável CSV_FILE_URL_HISTORICO não configurada."
    );
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000),
    headers: {
      Accept: "text/csv, text/plain"
    }
  });

  if (!response.ok) {
    throw new Error(
      `Erro ao acessar CSV: HTTP ${response.status}`
    );
  }

  const conteudo = await response.text();

  const registros = parse(conteudo, {
    columns: true,
    delimiter: ";",
    skip_empty_lines: true,
    bom: true,
    relax_quotes: true
  });

  const dados = registros.map((r) => ({
    cnpj: normalizarCNPJ(r["CNPJ"]),
    uf: r["UF"],
    ente: r["ENTE"],
    regime: r["REGIME"],

    inicio: converterData(
      r["DATA DE INICIO DO REGIME"]
    ),

    fim: converterData(
      r["DATA DE FIM DO REGIME"]
    ),

    tipoDocumento: r["Tipo de Documento"],
    numeroDocumento: r["Número(sem Ano)"],

    dataDocumento: converterData(
      r["Data do Documento"]
    ),

    dataPublicacao: converterData(
      r["Data da Publicação"]
    ),

    ementa: r["Ementa"],
    leiRevogadora: r["Lei que revogou"]
  }));

  cache = dados;
  ultimaAtualizacao = new Date().getTime();

  return cache;
}

export async function consultarHistorico({
  ente,
  uf,
  cnpj
}) {
  const registros = await carregarRegimes();

  return registros.filter((r) => {
    if (cnpj) {
      return r.cnpj === normalizarCNPJ(cnpj);
    }

    return (
      normalizar(r.ente) === normalizar(ente) &&
      (!uf || normalizar(r.uf) === normalizar(uf))
    );
  });
}

export async function consultarRegimePorData({
  ente,
  uf,
  cnpj,
  data
}) {
  const historico = await consultarHistorico({
    ente,
    uf,
    cnpj
  });

  return historico.filter((r) => {
    return (
      r.inicio &&
      r.inicio <= data &&
      (!r.fim || r.fim >= data)
    );
  });
}