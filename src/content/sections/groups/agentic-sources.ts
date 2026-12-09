import type { RawSection } from "../../types"

export const section: RawSection = {
  slug: "agentic-sources-tools",
  parentSlug: "tool-groups",
  title: "Agentic Data Ingest",
  seoTitle: "Agentic Data Ingest MCP Tools: Keep a Talonic Source Filled",
  description:
    "MCP tools that create a named Talonic source with one table and hand records into it by key, for data with no connector: card statements, bank exports.",
  content: [
    {
      type: "paragraph",
      text: "An **Agentic Data Ingest source** is a named source that you or your agent keep filled with data that has no connector of its own: statements that arrive by mail, a CSV you download from a site only you can sign in to, records from another tool. In the workspace it is one source with one table, used like any other.",
    },
    {
      type: "callout",
      variant: "info",
      text: "Listed when the workspace offers Agentic Data Ingest. Creating, changing and adding records need the permission to bring data in; a source is private to the person who made it until they share it.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-agentic-sources",
      text: "talonic_agentic_sources",
    },
    {
      type: "paragraph",
      text: "Lists the sources you may see, or one by `source` (id or name): how it is filled, its key columns, its reminder and whether it is `due`, and its table (rows, columns, when last written).",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-agentic-sources-create",
      text: "talonic_agentic_sources_create",
    },
    {
      type: "paragraph",
      text: "Creates a source with its own table. `key_columns` name the columns that say which row a record is, so the same record sent again updates its row. `remind_every_days` reminds you after that many days without new data, for work only you can do; the reminder reaches you through your personal agent and shows up in `sources_due` of `talonic_thread_open_asks`.",
    },
    {
      type: "param-table",
      params: [
        { name: "name", type: "string", description: "The source's name.", required: true },
        { name: "instructions", type: "string", description: "How the source is filled." },
        { name: "key_columns", type: "string[]", description: "Up to 5 key columns." },
        { name: "remind_every_days", type: "integer", description: "1 to 90 days." },
        { name: "reminder_note", type: "string", description: "What the reminder asks you to do." },
      ],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-agentic-sources-update",
      text: "talonic_agentic_sources_update",
    },
    {
      type: "paragraph",
      text: "Changes a source's name, instructions, key columns or reminder. Only what you pass changes; `remind_every_days: null` switches the reminder off.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-agentic-sources-add-records",
      text: "talonic_agentic_sources_add_records",
    },
    {
      type: "paragraph",
      text: "Hands records in, up to 5,000 per call. A record whose key columns match a stored row updates it, any other is added, and records already there change nothing, so sending an overlapping export again is safe.",
    },
    {
      type: "code",
      language: "json",
      title: "Add a week of card transactions",
      code: '{ "source": "Card statements", "records": [{ "reference": "320261204…", "date": "2026-12-04", "description": "Cloud hosting", "amount": -84.20, "currency": "EUR" }] }\n\n→ { "inserted": 1, "updated": 0, "unchanged": 0, "row_count": 214 }',
    },
  ],
  related: [],
  faq: [],
  mentions: [],
}
