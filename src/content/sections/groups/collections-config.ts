import type { RawSection } from "../../types"

// Written from src/tools/collections-config.ts (names, summaries, parameters); keep in step with it.
export const section: RawSection = {
  slug: "collections-config-tools",
  parentSlug: "tool-groups",
  title: "Collections configuration",
  seoTitle: "Collections Config MCP Tools — Sort Documents by Label",
  description:
    "MCP tools to read, propose and apply a workspace's collections configuration, explain where a document sits, and correct its labels, parties and directory.",
  content: [
    {
      type: "paragraph",
      text: "Every document carries labels such as `relationship:client` or `channel:mail`, derived from its parties and the workspace's relationship directory. A collection with a `match` holds every document that carries all of its labels, and an `only` limit narrows who may read the documents it holds. These tools read and change that setup as one document, and explain or correct where a single document sits.",
    },
    {
      type: "paragraph",
      text: "The usual loop: **`talonic_collections_get_config`** (or **`talonic_collections_propose`** for a first draft), edit the document, then **`talonic_collections_apply_config`**. Apply previews by default: it reports every problem at once, what would be created, changed and removed, and for each limit how many documents it hides from how many people. Show that to the user and apply with `dry_run: false` only once they agree.",
    },
    {
      type: "callout",
      variant: "info",
      text: "These tools are listed only when the connection can read the collections configuration. Every call is checked against the role and permissions of the person behind the connection, exactly as in the web app: applying a configuration, proposing one and correcting the directory need an Admin of the workspace.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-get-config",
      text: "talonic_collections_get_config",
    },
    {
      type: "paragraph",
      text: "The workspace's collections as one configuration document: each keyed collection with its name, the labels it sorts by (`match`, or `any` for several label sets) and its children, plus relationship kinds, own domains and whether relationships may be inferred. Limits (`only`), configured directory entries and default views appear for a workspace owner only.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-apply-config",
      text: "talonic_collections_apply_config",
    },
    {
      type: "paragraph",
      text: "Apply a configuration document. Collections are matched by their path of keys, so applying the same document twice changes nothing; a top-level key left out leaves that part of the workspace as it is. Nothing is saved unless `dry_run` is false.",
    },
    {
      type: "param-table",
      params: [
        {
          name: "document",
          type: "object",
          required: false,
          description:
            "The configuration document (`version: 1`, `collections`, …). Pass this or `yaml`.",
        },
        {
          name: "yaml",
          type: "string",
          required: false,
          description: "The same document as YAML or JSON text.",
        },
        {
          name: "dry_run",
          type: "boolean",
          required: false,
          default: "true",
          description: "Check and preview only; false saves the change.",
        },
        {
          name: "prune",
          type: "boolean",
          required: false,
          description:
            "Remove keyed collections the document does not name (refused for one that still has a limit or documents placed by hand).",
        },
      ],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-propose",
      text: "talonic_collections_propose",
    },
    {
      type: "paragraph",
      text: "A configuration document built from the workspace's own documents, as far as the person may read them: one top-level collection per channel, children for common labels, and suggested relationship kinds. Saves nothing and never proposes a limit.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-explain-document",
      text: "talonic_collections_explain_document",
    },
    {
      type: "paragraph",
      text: "Why one document sits where it does: each label, whether it was derived or set by a person, the evidence the person may see behind it, and each collection it is in with why (`rule`, `hand` or `held` by a limit while its labels settle).",
    },
    {
      type: "param-table",
      params: [{ name: "document_id", type: "UUID", required: true, description: "The document." }],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-set-labels",
      text: "talonic_collections_set_labels",
    },
    {
      type: "paragraph",
      text: "Add and remove labels on one document by hand. A person's labels are kept whenever the document's labels are derived again. Refused when the change would move the document into or out of a limited collection the person may not manage.",
    },
    {
      type: "param-table",
      params: [
        { name: "document_id", type: "UUID", required: true, description: "The document." },
        {
          name: "add",
          type: "string[]",
          required: false,
          description: "Labels to add (at most 50).",
        },
        {
          name: "remove",
          type: "string[]",
          required: false,
          description: "Labels to remove (at most 50).",
        },
      ],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-move-document",
      text: "talonic_collections_move_document",
    },
    {
      type: "paragraph",
      text: "Take one document out of a collection, put it into one, or both. A collection that sorts by labels keeps the document out once it is moved out.",
    },
    {
      type: "param-table",
      params: [
        { name: "document_id", type: "UUID", required: true, description: "The document." },
        { name: "from", type: "UUID", required: false, description: "The collection to leave." },
        { name: "to", type: "UUID", required: false, description: "The collection to join." },
      ],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-set-parties",
      text: "talonic_collections_set_parties",
    },
    {
      type: "paragraph",
      text: "Hand over one document's parties as your system has them, the way a connected mailbox does at import. The document's labels are derived again at once; only a complete list whose every party is the workspace's own makes a document internal.",
    },
    {
      type: "param-table",
      params: [
        { name: "document_id", type: "UUID", required: true, description: "The document." },
        {
          name: "parties",
          type: "object[]",
          required: true,
          description:
            "`{ id, role? }`: `id` is `email:…`, `domain:…`, `phone:…`, `handle:…` or `entity:…`; `role` is from, to, cc, attendee or author. At most 500.",
        },
        {
          name: "complete",
          type: "boolean",
          required: false,
          description: "true: the list names every party.",
        },
      ],
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-list-directory",
      text: "talonic_collections_list_directory",
    },
    {
      type: "paragraph",
      text: "Who is who: each identifier with what that party is to the workspace and where that came from (`person`, `config`, `record` or `read`), shown only where the person may see its evidence.",
    },
    {
      type: "heading",
      level: 3,
      id: "talonic-collections-save-directory",
      text: "talonic_collections_save_directory",
    },
    {
      type: "paragraph",
      text: "Set directory entries as a person's correction and remove entries by id. The documents of every identifier touched are labelled again.",
    },
    {
      type: "param-table",
      params: [
        {
          name: "entries",
          type: "object[]",
          required: false,
          description:
            "`{ match_value, relationship }`: a typed identifier and a relationship kind's slug, or `own` / `other`. At most 200.",
        },
        {
          name: "remove",
          type: "UUID[]",
          required: false,
          description: "Entry ids to remove (from talonic_collections_list_directory).",
        },
        {
          name: "wait",
          type: "boolean",
          required: false,
          description: "Wait up to 60 seconds for the documents to be labelled again.",
        },
      ],
    },
  ],
  related: [],
  faq: [],
  mentions: [],
}
