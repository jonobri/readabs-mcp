import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { callR, mcpResult } from "./r-bridge.js";

export function registerAbsTools(server: McpServer): void {

  // ── Discovery ────────────────────────────────────────────────────────────

  server.tool(
    "abs_list_catalogues",
    "List or search ABS data cube catalogues. With a keyword, returns matching catalogues with headings and URLs. Without a keyword, returns all available catalogue slugs.",
    {
      keyword: z.string().optional().describe(
        "Search term (e.g. 'labour', 'housing', 'price'). Omit to list all."
      ),
    },
    async ({ keyword }) => mcpResult(await callR("list_catalogues", { keyword }))
  );

  server.tool(
    "abs_list_api_dataflows",
    "List all dataflows available via the ABS.Stat API (the modern SDMX-based API). Each dataflow has an id you can pass to abs_get_api.",
    {},
    async () => mcpResult(await callR("list_api_dataflows", {}))
  );

  server.tool(
    "abs_get_api_datastructure",
    "Get the codebook / metadata for an ABS.Stat API dataflow: all filterable dimensions, their codes and labels. Use this before calling abs_get_api to know what filters are available.",
    {
      id: z.string().describe("Dataflow ID from abs_list_api_dataflows (e.g. 'CPI', 'LF')"),
    },
    async ({ id }) => mcpResult(await callR("get_api_datastructure", { id }))
  );

  server.tool(
    "abs_list_files",
    "List the downloadable files in an ABS data cube catalogue. Returns filename, label and URL for each file. Useful to identify the specific cube to pass to abs_get_data_cube.",
    {
      catalogue_string: z.string().describe(
        "Catalogue slug from abs_list_catalogues (e.g. 'labour-force-australia-detailed')"
      ),
    },
    async ({ catalogue_string }) =>
      mcpResult(await callR("list_files", { catalogue_string }))
  );

  server.tool(
    "abs_check_latest_date",
    "Check the most recent observation date available for an ABS time series catalogue or series ID. Fast — does not download all the data.",
    {
      cat_no:    z.string().optional().describe("ABS catalogue number (e.g. '6401.0' for CPI)"),
      series_id: z.string().optional().describe("ABS series ID (e.g. 'A2325846C')"),
    },
    async ({ cat_no, series_id }) =>
      mcpResult(await callR("check_latest_date", { cat_no, series_id }))
  );

  // ── Time series (standard ABS spreadsheet format) ────────────────────────

  server.tool(
    "abs_get_catalogue",
    "Download and tidy ABS time series data by catalogue number. Returns tidy long-format rows with columns: date, series, series_id, value, series_type (Original/Seasonally Adjusted/Trend), data_type, frequency, unit, table_title. Data is cached locally after the first download.",
    {
      cat_no: z.string().optional().describe(
        "ABS catalogue number, e.g. '6401.0' (CPI), '6202.0' (Labour Force), '6345.0' (Wage Price Index)"
      ),
      tables: z.array(z.number()).optional().describe(
        "Specific table numbers to fetch (e.g. [1, 5]). Omit for all tables."
      ),
      series_id: z.string().optional().describe(
        "Fetch a specific ABS series ID (e.g. 'A2325846C'). Can be used instead of or alongside cat_no."
      ),
      max_rows: z.number().optional().default(1000).describe(
        "Maximum rows to return (default 1000). Increase if you need the full series."
      ),
    },
    async ({ cat_no, tables, series_id, max_rows }) =>
      mcpResult(await callR("get_catalogue", { cat_no, tables, series_id, max_rows }))
  );

  // ── ABS.Stat API ─────────────────────────────────────────────────────────

  server.tool(
    "abs_get_api",
    "Query the ABS.Stat SDMX API. Use abs_list_api_dataflows to find available dataflow IDs and abs_get_api_datastructure to understand the filterable dimensions. Returns tidy data with one column per dimension plus obs_value.",
    {
      id: z.string().describe("Dataflow ID (e.g. 'CPI', 'LF', 'ERP_PROJ')"),
      datakey: z.record(z.string(), z.string()).optional().describe(
        "Filter dimensions server-side, e.g. {\"MEASURE\": \"1\", \"REGION\": \"1GSYD\"}. Keys and values from abs_get_api_datastructure."
      ),
      start_period: z.string().optional().describe(
        "Start of date range. Format: YYYY | YYYY-Qn | YYYY-MM | YYYY-Wnn | YYYY-MM-DD"
      ),
      end_period: z.string().optional().describe(
        "End of date range. Same format as start_period."
      ),
      max_rows: z.number().optional().default(1000).describe(
        "Maximum rows to return (default 1000)."
      ),
    },
    async ({ id, datakey, start_period, end_period, max_rows }) =>
      mcpResult(await callR("get_api", { id, datakey, start_period, end_period, max_rows }))
  );

  // ── Data cubes (non-standard ABS files) ──────────────────────────────────

  server.tool(
    "abs_get_data_cube",
    "Download a non-standard ABS data cube (Excel file) and return its first data sheet as a table. Use abs_list_files to find available cube identifiers within a catalogue.",
    {
      catalogue_string: z.string().describe(
        "Catalogue slug, e.g. 'labour-force-australia-detailed'"
      ),
      cube: z.string().describe(
        "Filename or unique substring, e.g. 'EQ09', 'GM1', 'DO001'. From abs_list_files."
      ),
      max_rows: z.number().optional().default(1000).describe(
        "Maximum rows to return from the first sheet (default 1000)."
      ),
    },
    async ({ catalogue_string, cube, max_rows }) =>
      mcpResult(await callR("get_data_cube", { catalogue_string, cube, max_rows }))
  );

  // ── Convenience wrappers ─────────────────────────────────────────────────

  server.tool(
    "abs_get_cpi",
    "Fetch Australian Consumer Price Index (CPI) data. Returns a tidy table with date and cpi columns. Quarterly back to 1948, monthly from 2023.",
    {
      frequency: z.enum(["quarterly", "monthly"]).optional().default("quarterly").describe(
        "Quarterly (default, back to 1948) or monthly (from 2023)."
      ),
    },
    async ({ frequency }) =>
      mcpResult(await callR("get_cpi", { frequency }))
  );

  server.tool(
    "abs_get_awe",
    "Fetch Australian Average Weekly Earnings (AWE) data. Seasonally adjusted, back to 1983. Returns date, sex, wage_measure, value.",
    {
      wage_measure: z.enum(["awote", "ftawe", "awe"]).optional().default("awote").describe(
        "awote = Average Weekly Ordinary Time Earnings; ftawe = Full-Time Adult AWE; awe = all employees AWE."
      ),
      sex: z.enum(["persons", "males", "females"]).optional().default("persons"),
      sector: z.enum(["total", "private", "public"]).optional().default("total"),
      state: z.enum(["all", "nsw", "vic", "qld", "sa", "wa", "tas", "nt", "act"]).optional().default("all"),
    },
    async ({ wage_measure, sex, sector, state }) =>
      mcpResult(await callR("get_awe", { wage_measure, sex, sector, state }))
  );
}
