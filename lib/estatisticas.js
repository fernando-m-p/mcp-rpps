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

function subtrairAnos(data, anos) {
  const resultado = new Date(`${data}T12:00:00Z`);

  const diaOriginal = resultado.getUTCDate();

  resultado.setUTCDate(1);
  resultado.setUTCFullYear(
    resultado.getUTCFullYear() - anos
  );

  const ultimoDia = new Date(
    Date.UTC(
      resultado.getUTCFullYear(),
      resultado.getUTCMonth() + 1,
      0
    )
  ).getUTCDate();

  resultado.setUTCDate(
    Math.min(diaOriginal, ultimoDia)
  );

  return resultado.toISOString().slice(0, 10);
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

function consolidarPeriodos(registros, dataAtualizacao) {
  const periodos = new Map();

  for (const registro of registros) {
    const regime = normalizarRegime(
      registro.regime
    );

    const inicio = dataISO(registro.inicio);
    const fim = dataISO(registro.fim ?? dataAtualizacao);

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
  anos = 5,
  dataAtualizacao
} = {}) {

  const referencia =
    dataISO(dataReferencia) ??
    new Date().toISOString().slice(0, 10);

  const inicioJanela = subtrairAnos(
    referencia,
    anos
  );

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
    RPPS_EM_EXTINCAO: 0
  };

  const migracoes = {
    RPPS_para_RGPS: 0,
    RGPS_para_RPPS: 0
  };

  const detalhesMigracoes = {
    RPPS_para_RGPS: [],
    RGPS_para_RPPS: []
  };

  let entesSemClassificacao = 0;
  const detalesSemClassificacao = [];
  let entesComConflito = 0;

  for (const registrosEnte of entes.values()) {

    const periodos = consolidarPeriodos(
      registrosEnte, dataAtualizacao
    );

    const ente = registrosEnte[0];

    // -----------------------------------------------
    // Regime vigente na data de referência
    // -----------------------------------------------

    const vigentes = periodos.filter((p) =>
      p.inicio <= referencia &&
      (!p.fim || p.fim >= referencia)
    );

    const regimesVigentes = [
      ...new Set(vigentes.map((p) => p.regime))
    ];

    if (regimesVigentes.length === 1) {
      totais[regimesVigentes[0]]++;
    } else if (regimesVigentes.length === 0) {
      entesSemClassificacao++;
      detalesSemClassificacao.push({
        ente: ente.ente,
        uf: ente.uf,
        cnpj: ente.cnpj
      });
    } else {
      entesComConflito++;
    }

    // -----------------------------------------------
    // Migrações nos últimos N anos
    // -----------------------------------------------

    const transicoesEncontradas = new Set();

    for (let i = 1; i < periodos.length; i++) {

      const anterior = periodos[i - 1];
      const atual = periodos[i];

      if (
        atual.inicio < inicioJanela ||
        atual.inicio > referencia
      ) {
        continue;
      }

      // Considera apenas mudanças entre RPPS e RGPS.
      // RPPS em extinção não é automaticamente RGPS.

      const transicao =
        `${anterior.regime}_para_${atual.regime}`;

      if (
        !Object.prototype.hasOwnProperty.call(
          migracoes,
          transicao
        )
      ) {
        continue;
      }

      // Evita contar a mesma transição mais de
      // uma vez para o mesmo ente.

      if (transicoesEncontradas.has(transicao)) {
        continue;
      }

      // Não considera períodos sobrepostos.
      if (
        anterior.fim &&
        anterior.fim >= atual.inicio
      ) {
        continue;
      }

      transicoesEncontradas.add(transicao);

      migracoes[transicao]++;

      detalhesMigracoes[transicao].push({
        ente: ente.ente,
        uf: ente.uf,
        cnpj: ente.cnpj,
        dataMigracao: atual.inicio,
        regimeAnterior: anterior.regime,
        regimeNovo: atual.regime
      });
    }
  }

  return {
    fonte: "Histórico dos Regimes Previdenciários",

    parametros: {
      uf: uf || "BR",
      dataReferencia: referencia,
      anosAnalisados: anos,
      inicioPeriodo: inicioJanela,
      fimPeriodo: referencia
    },

    totalEntes: entes.size,

    regimesAtuais: {
      RPPS: totais.RPPS,
      RGPS: totais.RGPS,
      RPPS_em_Extincao:
        totais.RPPS_EM_EXTINCAO
    },

    qualidadeDados: {
      entesSemClassificacao,
      detalhesSemClassificacao: detalesSemClassificacao,
      entesComConflito
    },

    migracoes,

    detalhesMigracoes,

    observacoes: [
      "As contagens consideram entes distintos.",
      "Regimes vigentes são apurados na data de referência.",
      "RPPS em extinção exige classificação explícita na base.",
      "Migrações são inferidas pela sequência dos períodos históricos.",
      "A apuração de migrações deve ser validada quanto à continuidade e consistência dos períodos."
    ]
  };
}