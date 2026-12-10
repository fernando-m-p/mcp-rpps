import { McpServer } from
  "@modelcontextprotocol/sdk/server/mcp.js";

import { StreamableHTTPServerTransport } from
  "@modelcontextprotocol/sdk/server/streamableHttp.js";

  import {
  consultarEstatisticas
} from "../lib/estatisticas.js";
import { z } from "zod";

import {
  consultarHistorico,
  consultarRegimePorData
} from "../lib/regimes.js";

// =====================================================
// CONFIGURAÇÕES
// =====================================================

const DATA_ATUALIZACAO =
  process.env.DATA_ATUALIZACAO || "2026-11-06";

const FONTE_DADOS =
  "Histórico dos Regimes Previdenciários";

// =====================================================
// FORMATAÇÃO DAS RESPOSTAS
// =====================================================

function respostaMCP(dados, mensagem = null) {

  const resultado = {
    fonte: FONTE_DADOS,

    dataAtualizacao: DATA_ATUALIZACAO,

    dataAtualizacaoFormatada:
      formatarData(DATA_ATUALIZACAO),

    mensagem,

    dados
  };

  return {
    content: [
      {
        type: "text",
        text: JSON.stringify(resultado, null, 2)
      }
    ]
  };
}

function formatarData(data) {

  const [ano, mes, dia] = data.split("-");

  return `${dia}/${mes}/${ano}`;
}

function respostaErro(mensagem) {

  return {
    isError: true,

    content: [
      {
        type: "text",
        text: JSON.stringify({
          erro: mensagem,
          fonte: FONTE_DADOS,
          dataAtualizacao: DATA_ATUALIZACAO
        })
      }
    ]
  };
}

// =====================================================
// SERVIDOR MCP
// =====================================================

function criarServidor() {

  const server = new McpServer({
    name: "mcp-regimes-previdenciarios",
    version: "1.1.0"
  });

  // ===================================================
  // TOOL 1 - DATA DE ATUALIZAÇÃO
  // ===================================================

  server.tool(
    "consultar_data_atualizacao",

    `Consulta a data de atualização da base de
    dados do Histórico dos Regimes Previdenciários.

    Utilize esta ferramenta quando o usuário
    perguntar quando os dados foram atualizados,
    qual a data de referência da base ou
    quão recentes são as informações.`,

    {},

    async () => {

      return respostaMCP(
        {
          dataAtualizacao: DATA_ATUALIZACAO
        },
        "Data de atualização da base previdenciária."
      );
    }
  );

  // ===================================================
  // TOOL 2 - HISTÓRICO PREVIDENCIÁRIO
  // ===================================================

  server.tool(
    "consultar_historico_regimes",

    `Consulta o histórico de regimes previdenciários
    de um ente federativo brasileiro.

    Retorna os períodos de vinculação ao RPPS e RGPS,
    as informações normativas disponíveis e
    obrigatoriamente a data de atualização da base.

    A data de atualização deve ser informada ao
    usuário juntamente com os resultados.`,

    {
      ente: z.string().optional(),
      uf: z.string().optional(),
      cnpj: z.string().optional()
    },

    async ({ ente, uf, cnpj }) => {

      if (!cnpj && !ente) {
        return respostaErro(
          "Informe o CNPJ ou o nome do ente."
        );
      }

      const dados = await consultarHistorico({
        ente,
        uf,
        cnpj
      });

      if (dados.length === 0) {

        return respostaMCP(
          [],
          "Nenhum registro encontrado para o ente informado."
        );
      }

      return respostaMCP(
        dados,
        "Histórico previdenciário encontrado."
      );
    }
  );

  // ===================================================
  // TOOL 3 - REGIME EM DETERMINADA DATA
  // ===================================================

  server.tool(
    "consultar_regime_por_data",

    `Identifica o regime previdenciário de um
    ente federativo em determinada data.

    Retorna os registros de RPPS ou RGPS
    correspondentes à data consultada.

    A resposta também contém a data de
    atualização da base previdenciária,
    que deve ser informada ao usuário.`,

    {
      ente: z.string().optional(),
      uf: z.string().optional(),
      cnpj: z.string().optional(),

      data: z.string().regex(
        /^\d{4}-\d{2}-\d{2}$/,
        "A data deve estar no formato AAAA-MM-DD"
      )
    },

    async ({ ente, uf, cnpj, data }) => {

      if (!cnpj && !ente) {
        return respostaErro(
          "Informe o CNPJ ou o nome do ente."
        );
      }

      const dados = await consultarRegimePorData({
        ente,
        uf,
        cnpj,
        data
      });

      if (dados.length === 0) {

        return respostaMCP(
          [],
          "Nenhum registro encontrado para a data informada."
        );
      }

      return respostaMCP(
        dados,
        `Regime previdenciário identificado para ${data}.`
      );
    }
  );

// =====================================================
// TOOL - ESTATÍSTICAS PREVIDENCIÁRIAS
// =====================================================

  server.tool(
  "consultar_estatisticas_regimes",

  `Consulta estatísticas dos regimes previdenciários
  dos entes federativos brasileiros.

  Permite obter:

  - Quantidade de entes com RPPS.
  - Quantidade de entes com RGPS.
  - Quantidade de entes com RPPS em extinção.
  - Quantidade de migrações de RPPS para RGPS.
  - Quantidade de migrações de RGPS para RPPS.
  - Relação dos entes que migraram.

  Permite filtrar por UF e definir a data de
  referência e o período de análise.

  Utilize esta ferramenta para perguntas
  quantitativas e estatísticas previdenciárias.`,

  {
    uf: z.string().optional(),

    dataReferencia: z.string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),

    anos: z.number()
      .int()
      .min(1)
      .max(30)
      .default(5)
  },

  async ({ uf, dataReferencia, anos }) => {

    const dados = await consultarEstatisticas({
      uf,
      dataReferencia,
      anos, DATA_ATUALIZACAO
    });

    return respostaMCP(
      dados,
      "Estatísticas previdenciárias calculadas."
    );
  }
);

  return server;
}



// =====================================================
// HANDLER VERCEL
// =====================================================

export default async function handler(req, res) {

  if (!["GET", "POST", "DELETE"].includes(req.method)) {

    return res.status(405).json({
      error: "Método não permitido"
    });
  }

  const server = criarServidor();

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true
  });

  try {

    await server.connect(transport);

    await transport.handleRequest(
      req,
      res,
      req.body
    );

  } catch (error) {

    console.error(error);

    if (!res.headersSent) {

      res.status(500).json({
        error: "Erro interno no servidor MCP"
      });
    }

  } finally {

    res.on("close", () => {
      transport.close();
      server.close();
    });
  }
}