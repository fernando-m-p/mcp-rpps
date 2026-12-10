import { carregarRegimes } from "./regimes.js";

// =====================================================
// FUNÇÕES AUXILIARES
// =====================================================

function normalizar(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}

function normalizarRegime(regime) {
  const valor = normalizar(regime);

  if (
    valor === "RPPS EM EXTINCAO" ||
    valor === "RPPS - EM EXTINCAO"
  ) {
    return "RPPS_EM_EXTINCAO";
  }

  if (valor === "RPPS") {
    return "RPPS";
  }

  if (valor === "RGPS") {
    return "RGPS";
  }

  return "DESCONHECIDO";
}

function dataISO(valor) {
  if (!valor) return null;

  const texto = String(valor).trim();

  if (/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    return texto;
  }

  if (/^\d{2}\/\d{2}\/\d{4}$/.test(texto)) {
    const [dia, mes, ano] = texto.split("/");
    return `${ano}-${mes}-${dia}`;
  }

  return null;
}


function chaveEnte(registro) {
  const cnpj = String(registro.cnpj ?? "")
    .replace(/\D/g, "");

  if (cnpj) return cnpj;

  return [
    normalizar(registro.uf),
    normalizar(registro.ente)
  ].join("|");
}

function agruparPorEnte(registros) {
  const grupos = new Map();

  for (const registro of registros) {
    const chave = chaveEnte(registro);

    if (!grupos.has(chave)) {
      grupos.set(chave, []);
    }

    grupos.get(chave).push(registro);
  }

  return grupos;
}

// =====================================================
// CONSOLIDAÇÃO DOS PERÍODOS
// =====================================================

function consolidarPeriodos(registros) {
  const periodos = new Map();

  for (const registro of registros) {
    const regime = normalizarRegime(
      registro.regime
    );

    const inicio = dataISO(registro.inicio);
    const fim = dataISO(registro.fim);

    if (!inicio || regime === "DESCONHECIDO") {
      continue;
    }

    const chave = [
      regime,
      inicio,
      fim ?? ""
    ].join("|");

    if (!periodos.has(chave)) {
      periodos.set(chave, {
        regime,
        inicio,
        fim
      });
    }
  }

  return [...periodos.values()].sort(
    (a, b) =>
      a.inicio.localeCompare(b.inicio) ||
      (a.fim ?? "").localeCompare(b.fim ?? "")
  );
}

// =====================================================
// ESTATÍSTICAS
// =====================================================

export async function consultarEstatisticas({
  uf,
  dataReferencia,
  dataAtualizacao
} = {}) {

  const referencia =
    dataISO(dataReferencia) ??
    dataISO(dataAtualizacao) ??
    new Date().toISOString().substring(0, 10);

  const registros = await carregarRegimes();

  const filtrados = uf
    ? registros.filter(
        (r) =>
          normalizar(r.uf) === normalizar(uf)
      )
    : registros;

  const entes = agruparPorEnte(filtrados);

  const totais = {
    RPPS: 0,
    RGPS: 0,
    RPPS_EM_EXTINCAO: 0,
    entesSemClassificacao: 0
  };


  const detalesSemClassificacao = [];
  let entesComConflito = 0;

  for (const registrosEnte of entes.values()) {

    const periodos = consolidarPeriodos(
      registrosEnte
    );

    const ente = registrosEnte[0];

    // -----------------------------------------------
    // Regime vigente na data de referência
    // -----------------------------------------------

    const vigentes = periodos.filter((p) =>
      p.inicio <= referencia &&
      (p.fim >= referencia)
    );

    const regimesVigentes = [
      ...new Set(vigentes.map((p) => p.regime))
    ];

    if (regimesVigentes.length === 1) {
      totais[regimesVigentes[0]]++;
    } else if (regimesVigentes.length === 0) {
      totais.entesSemClassificacao++;
      detalesSemClassificacao.push({
        ente: ente.ente,
        uf: ente.uf,
        cnpj: ente.cnpj
      });
    } else {
      entesComConflito++;
    }

  }

  return {
    fonte: "Histórico dos Regimes Previdenciários",

    parametros: {
      uf: uf || "BR",
      dataReferencia: referencia,
    },
    entes: entes,
    totalEntes: entes.size,

    regimesAtuais: {
      RPPS: totais.RPPS,
      RGPS: totais.RGPS,
      RPPS_em_Extincao:totais.RPPS_EM_EXTINCAO,
      entesSemClassificacao: totais.entesSemClassificacao,
    },

    qualidadeDados: {
      detalhesSemRegime: detalesSemClassificacao,
      entesComConflito
    },

    observacoes: [
      "As contagens consideram entes distintos.",
      "Regimes vigentes são apurados na data de referência.",
      "RPPS em extinção exige classificação explícita na base.",
      "Entes sem classificação são aqueles sem regime vigente na data de referência.",
      "Entes com conflito são aqueles com mais de um regime vigente na data de referência."
    ],
  };
}