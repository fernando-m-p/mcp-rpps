import { McpServer } from
  "@modelcontextprotocol/sdk/server/mcp.js";

import { StreamableHTTPServerTransport } from
  "@modelcontextprotocol/sdk/server/streamableHttp.js";

import { z } from "zod";

import {
  consultarHistorico,
  consultarRegimePorData
} from "../lib/regimes.js";

function criarServidor() {
  const server = new McpServer({
    name: "mcp-regimes-previdenciarios",
    version: "1.0.0"
  });

  server.tool(
    "data_atualizacao",

    "Informa a data de atualização dos dados disponibilizados pelo MCP.",

    {},

    async () => {

      return {
        content: [{
          type: "text",
          text: JSON.stringify("2026-11-06", null, 2)
        }]
      };
    }
  );

  // Ferramenta 1: histórico previdenciário


  server.tool(
    "consultar_historico_regimes",

    "Consulta o histórico de regimes previdenciários de um ente federativo.",

    {
      ente: z.string().optional(),
      uf: z.string().optional(),
      cnpj: z.string().optional()
    },

    async ({ ente, uf, cnpj }) => {
      if (!cnpj && !ente) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: "Informe o CNPJ ou o nome do ente."
          }]
        };
      }

      const dados = await consultarHistorico({
        ente,
        uf,
        cnpj
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify(dados, null, 2)
        }]
      };
    }
  );

  // Ferramenta 2: regime em uma data

  server.tool(
    "consultar_regime_por_data",

    "Identifica o regime previdenciário de um ente em determinada data.",

    {
      ente: z.string().optional(),
      uf: z.string().optional(),
      cnpj: z.string().optional(),
      data: z.string().regex(
        /^\d{4}-\d{2}-\d{2}$/
      )
    },

    async ({ ente, uf, cnpj, data }) => {
      if (!cnpj && !ente) {
        return {
          isError: true,
          content: [{
            type: "text",
            text: "Informe o CNPJ ou o nome do ente."
          }]
        };
      }

      const dados = await consultarRegimePorData({
        ente,
        uf,
        cnpj,
        data
      });

      return {
        content: [{
          type: "text",
          text: JSON.stringify(dados, null, 2)
        }]
      };
    }
  );

  return server;
}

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
