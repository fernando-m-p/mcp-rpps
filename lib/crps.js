import { parse } from "csv-parse/sync";

let cache = null;
let ultimaAtualizacao = 0;

const CACHE_TTL = 5 * 60 * 1000;

// =====================================================
// FUNÇÕES AUXILIARES
// =====================================================

function normalizar(valor) {
  return String(valor ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
}

function normalizarCNPJ(valor) {
  return String(valor ?? "").replace(/\D/g, "");
}

function converterData(valor) {
  if (!valor) return null;

  const [dia, mes, ano] = valor.split("/");

  if (!dia || !mes || !ano) return null;

  return `${ano}-${mes}-${dia}`;
}

function dataAtual() {
  return new Date().toISOString().slice(0, 10);
}

function situacaoCalculada(crp, dataReferencia) {
  if (!crp.dataValidade) {
    return "INDETERMINADA";
  }

  if (
    crp.dataEmissao &&
    dataReferencia < crp.dataEmissao
  ) {
    return "AINDA NÃO EMITIDO";
  }

  return crp.dataValidade >= dataReferencia
    ? "VÁLIDO"
    : "VENCIDO";
}

// =====================================================
// CARREGAMENTO DOS DADOS
// =====================================================

export async function carregarCRPs() {
  const agora = Date.now();

  if (
    cache &&
    agora - ultimaAtualizacao < CACHE_TTL
  ) {
    return cache;
  }

  const url = process.env.CSV_FILE_URL_CRP_ATUAL;

  if (!url) {
    throw new Error(
      "Variável CSV_FILE_URL_CRP_ATUAL não configurada."
    );
  }

  const response = await fetch(url, {
    signal: AbortSignal.timeout(30000)
  });

  if (!response.ok) {
    throw new Error(
      `Erro ao acessar CSV de CRPs: HTTP ${response.status}`
    );
  }

  const conteudo = await response.text();

  const registros = parse(conteudo, {
    columns: true,
    delimiter: ";",
    skip_empty_lines: true,
    bom: true
  });

  const dados = registros.map((r) => ({
    cnpj: normalizarCNPJ(r["CD_CNPJ"]),
    uf: r["UF"],
    ente: r["ENTE"],
    numeroCRP: r["NR CRP"],

    dataEmissao: converterData(
      r["DATA DE EMISSÃO"]
    ),

    dataValidade: converterData(
      r["DATA DE VALIDADE"]
    ),

    crpJudicial:
      normalizar(r["CRP JUDICIAL"]) === "SIM",

    regime: r["TIPO DE REGIME"],

    situacaoInformada: r["SITUAÇÃO DO CRP"]
  }));

  cache = dados;
  ultimaAtualizacao = Date.now();

  return cache;
}

// =====================================================
// CONSULTA INDIVIDUAL
// =====================================================

export async function consultarCRPEnte({
  ente,
  uf,
  cnpj,
  dataReferencia
}) {
  const registros = await carregarCRPs();

  const referencia = dataReferencia || dataAtual();

  const encontrados = registros.filter((r) => {
    if (cnpj) {
      return r.cnpj === normalizarCNPJ(cnpj);
    }

    return (
      normalizar(r.ente) === normalizar(ente) &&
      (!uf || normalizar(r.uf) === normalizar(uf))
    );
  });

  return encontrados.map((r) => ({
    ...r,
    situacaoCalculada:
      situacaoCalculada(r, referencia),
    dataReferencia: referencia
  }));
}

// =====================================================
// LISTAGEM DE CRPS
// =====================================================

export async function listarCRPs({
  uf,
  regime,
  situacao,
  judicial,
  dataReferencia,
  pagina = 1,
  limite = 100
} = {}) {
  const registros = await carregarCRPs();

  const referencia = dataReferencia || dataAtual();

  let resultado = registros.map((r) => ({
    ...r,
    situacaoCalculada:
      situacaoCalculada(r, referencia)
  }));

  if (uf) {
    resultado = resultado.filter(
      (r) => normalizar(r.uf) === normalizar(uf)
    );
  }

  if (regime) {
    resultado = resultado.filter(
      (r) =>
        normalizar(r.regime) === normalizar(regime)
    );
  }

  if (situacao) {
    resultado = resultado.filter(
      (r) =>
        normalizar(r.situacaoCalculada) ===
        normalizar(situacao)
    );
  }

  if (judicial !== undefined) {
    resultado = resultado.filter(
      (r) => r.crpJudicial === judicial
    );
  }

  resultado.sort((a, b) =>
    a.uf.localeCompare(b.uf) ||
    a.ente.localeCompare(b.ente, "pt-BR")
  );

  const total = resultado.length;
  const inicio = (pagina - 1) * limite;

  return {
    dataReferencia: referencia,
    total,
    pagina,
    limite,
    totalPaginas: Math.ceil(total / limite),
    proximaPagina:
      pagina * limite < total ? pagina + 1 : null,

    crps: resultado.slice(
      inicio,
      inicio + limite
    )
  };
}