import { z } from "zod"
import { validationError, zUuid } from "./_shared.js"
import { READ, describe, runGroupTool, write, type GroupTool, type ToolGroup } from "./_groups.js"

/**
 * Collections as a configuration document, and automatic sorting: the
 * platform's `/v1/collections/config`, `/proposal`, `/directory` and the
 * per-document `/v1/documents/{id}/collections | traits | move | parties`
 * routes. A document carries labels (`relationship:client`, `channel:mail`,
 * …) derived from its parties and the workspace's relationship directory; a
 * collection with a `match` holds every document with those labels, and an
 * `only` limit narrows who may read the documents it holds.
 *
 * The loop: talonic_collections_get_config (or talonic_collections_propose
 * for a first draft) → edit → talonic_collections_apply_config with the
 * default `dry_run: true` (every problem at once, what would change, what
 * each limit hides from how many people) → the same call with
 * `dry_run: false` once the user agreed. Per document:
 * talonic_collections_explain_document says why it sits where it does;
 * set_labels / move_document / set_parties change it.
 *
 * The collection list, rules, hand-added documents and assignments are the
 * workspace-operations family in `collections.ts` (probe `GET /v1/collections`);
 * this group has its own probe because the configuration routes ship with a
 * later platform release.
 */

const documentId = zUuid().describe("The document id.")

const labelList = z.array(z.string().min(1).max(200)).max(50).optional()

const APPLY_BODY = ["document", "yaml"] as const

const applyConfig: GroupTool = {
  name: "talonic_collections_apply_config",
  title: "Apply the collections configuration",
  description: describe({
    what: "Apply a collections configuration document: collections by `key` with `name`, `match` (labels a document must all carry) or `any` (several label sets), `children` (one level), `only` (who may read the documents it holds), plus `relationships`, `own_domains`, `directory.entries`, `default_views` and `inference`. A top-level key left out leaves that part of the workspace as it is. Collections are matched by their path of keys, so applying the same document twice changes nothing. DRY RUN BY DEFAULT: nothing is saved unless `dry_run` is false.",
    use: "the user wants collections created, renamed, re-sorted or limited from one document. First call with the default dry run, show the user what would change and, for each limit, how many documents it hides from how many people; apply with `dry_run: false` only after they agree.",
    not: "one document's labels or place (talonic_collections_set_labels, talonic_collections_move_document); one directory correction (talonic_collections_save_directory).",
    args: "`document` (the configuration object, `version: 1`) OR `yaml` (the same as YAML or JSON text); `dry_run` (default true); `prune` (true: remove keyed collections the document does not name; confirm each with the user).",
    returns:
      "{ dry_run, created[], changed[], removed[] (items like `collection <path>`, `limit <path>`, `relationship <slug>`), limits[] { path, documents_hidden, people_losing_access }, counts[] { path, documents } }.",
    errors:
      "400 with details.problems listing every problem, nothing changed; 403 not an Admin, or a key with no person changing `only`; 409 prune would remove a collection that still has a limit or documents placed by hand.",
  }),
  route: "PUT /v1/collections/config",
  inputSchema: {
    document: z
      .record(z.string(), z.unknown())
      .optional()
      .describe("The configuration document as an object (`version: 1`, `collections`, …)."),
    yaml: z
      .string()
      .min(1)
      .max(1_000_000)
      .optional()
      .describe("The configuration document as YAML or JSON text (instead of `document`)."),
    dry_run: z
      .boolean()
      .optional()
      .describe("Default true: check and preview only. false saves the change."),
    prune: z
      .boolean()
      .optional()
      .describe("true: remove keyed collections the document does not name."),
  },
  annotations: write(true, true),
  query: ["dry_run", "prune"],
  body: [...APPLY_BODY],
  handler: (ctx, args) => {
    const given = APPLY_BODY.filter((k) => args[k] !== undefined)
    if (given.length !== 1) {
      return Promise.resolve(
        validationError(
          "pass the configuration as `document` (an object) or as `yaml` (text), exactly one.",
        ),
      )
    }
    // The platform's own default is false; this tool previews unless told otherwise.
    return runGroupTool({ ...applyConfig, handler: undefined }, ctx, {
      ...args,
      dry_run: args["dry_run"] === false ? false : true,
    })
  },
}

const setLabels: GroupTool = {
  name: "talonic_collections_set_labels",
  title: "Change a document's labels",
  description: describe({
    what: "Add and remove labels on one document by hand (such as `relationship:client` or `status:closed`). Labels set by a person are kept whenever the document's labels are derived again. The collections that sort by labels follow at once.",
    use: "a document sits in the wrong collection because a label is wrong or missing, and the user says what it should be.",
    not: "fixing who a party is for every document (talonic_collections_save_directory); taking a document out of one collection only (talonic_collections_move_document).",
    args: "`document_id`; `add` and / or `remove` (each at most 50 labels, `<kind>:<value>`).",
    returns: "{ effective[] } the document's labels after the change.",
    errors:
      "400 a label is not well-formed; 403 the change would move the document into or out of a limited collection the person may not manage; 404 the person may not read the document.",
  }),
  route: "PATCH /v1/documents/{documentId}/traits",
  inputSchema: {
    document_id: documentId,
    add: labelList.describe("Labels to add, e.g. `relationship:client`."),
    remove: labelList.describe("Labels to remove."),
  },
  annotations: write(true),
  body: ["add", "remove"],
  handler: (ctx, args) => {
    const n =
      ((args["add"] as unknown[]) ?? []).length + ((args["remove"] as unknown[]) ?? []).length
    if (n === 0) return Promise.resolve(validationError("name labels to `add` or `remove`."))
    return runGroupTool({ ...setLabels, handler: undefined }, ctx, args)
  },
}

const moveDocument: GroupTool = {
  name: "talonic_collections_move_document",
  title: "Move a document between collections",
  description: describe({
    what: "Take one document out of a collection (`from`), put it into one (`to`), or both. A collection that sorts by labels keeps the document out once it is moved out.",
    use: "the user says a document belongs in a different collection, or not in this one.",
    not: "changing why it was sorted there (talonic_collections_set_labels); adding many documents by hand (talonic_collections_add_documents).",
    args: "`document_id`; `from` and / or `to` (collection ids, from talonic_collections_list or talonic_collections_explain_document).",
    returns:
      "{ moved: true, from, to, still_matched_by_rule? } (still_matched_by_rule: another rule of `from` still holds the document).",
    errors:
      "403 a limited collection needs a person its limit admits or an owner, an enforced collection or an account needs an owner; 404 the person may not read the document, or it is not in `from`; 409 `from` holds it by another rule.",
  }),
  route: "POST /v1/documents/{documentId}/move",
  inputSchema: {
    document_id: documentId,
    from: zUuid().optional().describe("The collection to take the document out of."),
    to: zUuid().optional().describe("The collection to put the document into."),
  },
  annotations: write(false),
  body: ["from", "to"],
  handler: (ctx, args) => {
    if (!args["from"] && !args["to"]) {
      return Promise.resolve(validationError("name the collection to move `from`, `to`, or both."))
    }
    return runGroupTool({ ...moveDocument, handler: undefined }, ctx, args)
  },
}

const saveDirectory: GroupTool = {
  name: "talonic_collections_save_directory",
  title: "Correct the relationship directory",
  description: describe({
    what: "Set directory entries as a person's correction (they outrank configuration, records and conversations for their identifier) and remove entries by id. The documents of every identifier touched are labelled again, which can move them into or out of limited collections.",
    use: "the user says what a party really is ('acme.com is a client, not a supplier'), or an entry is wrong and should go.",
    not: "one document only (talonic_collections_set_labels); the whole configuration (talonic_collections_apply_config).",
    args: "`entries[]` { match_value (`domain:acme.com`, `email:…`, `phone:…`, `handle:…`, `entity:…`), relationship (a kind's slug, or `own` / `other`) } (at most 200); `remove[]` (entry ids from talonic_collections_list_directory, at most 200); `wait` (true: wait up to 60 seconds for the documents to be labelled again).",
    returns: "{ saved, removed, pending } (pending: documents still to be labelled again).",
    errors:
      "403 the person is not an Admin of the workspace; 404 an entry id to remove does not exist.",
  }),
  route: "PUT /v1/collections/directory",
  inputSchema: {
    entries: z
      .array(
        z.object({
          match_value: z
            .string()
            .min(1)
            .max(320)
            .describe("A typed identifier, e.g. `domain:acme.com`."),
          relationship: z
            .string()
            .min(1)
            .max(64)
            .describe("A relationship kind's slug, or `own` / `other`."),
        }),
      )
      .max(200)
      .optional()
      .describe("Entries to set."),
    remove: z.array(zUuid()).max(200).optional().describe("Entry ids to remove."),
    wait: z.boolean().optional().describe("Wait up to 60 seconds for relabelling."),
  },
  annotations: write(true, true),
  body: ["entries", "remove", "wait"],
  handler: (ctx, args) => {
    const n =
      ((args["entries"] as unknown[]) ?? []).length + ((args["remove"] as unknown[]) ?? []).length
    if (n === 0) {
      return Promise.resolve(validationError("name `entries` to set or entry ids to `remove`."))
    }
    return runGroupTool({ ...saveDirectory, handler: undefined }, ctx, args)
  },
}

export const collectionsConfigGroup: ToolGroup = {
  key: "collections_config",
  label: "Collections configuration and sorting",
  docsSlug: "collections-config-tools",
  probe: { path: "/v1/collections/config" },
  tools: [
    {
      name: "talonic_collections_get_config",
      title: "Collections configuration",
      description: describe({
        what: "The workspace's collections as one configuration document: each collection that has a `key` with its name, the labels it sorts by (`match`, or `any` for several label sets) and its children, plus the relationship kinds, own domains and whether relationships may be inferred. Who may read a limited collection (`only`), the directory's configured entries and the default views appear for a workspace owner only.",
        use: "the user asks how documents are sorted into collections, or wants to change it: read this first, edit it, then talonic_collections_apply_config.",
        not: "the plain list of collections with counts (talonic_collections_list); a first draft for a workspace that has none (talonic_collections_propose).",
        returns:
          "{ version, inference?, own_domains[]?, relationships[] { slug, name, meaning?, scope?, source_values[]? }, directory? { entries[] { id, relationship } }, collections[] { key, name, description?, match[]? | any[][]?, only?, children[]? }, default_views[]? }.",
      }),
      route: "GET /v1/collections/config",
      inputSchema: {},
      annotations: READ,
    },
    applyConfig,
    {
      name: "talonic_collections_propose",
      title: "Propose a collections configuration",
      description: describe({
        what: "A configuration document built from the workspace's own documents, as far as the person may read them: one top-level collection per channel with documents, children for the labels common enough to be worth one, and suggested relationship kinds from the most frequent outside organisations when the workspace has conversations and fewer than two kinds. Saves nothing and never proposes a limit.",
        use: "setting up collections for the first time, or the user asks what a sensible structure would be. Show it, let the user edit it, then talonic_collections_apply_config.",
        not: "the configuration in force now (talonic_collections_get_config).",
        returns:
          "The proposed document in the shape talonic_collections_get_config returns ({ version: 1, relationships[]?, collections[] }).",
        errors: "403 the person is not an Admin of the workspace.",
      }),
      route: "POST /v1/collections/proposal",
      inputSchema: {},
      annotations: READ,
    },
    {
      name: "talonic_collections_explain_document",
      title: "Why a document sits in its collections",
      description: describe({
        what: "Why one document sits where it does: each of its labels, whether it was derived or set by a person, with the evidence the person may see behind it, the labels a person removed, and each collection it is in with why (`rule`, `hand`, or `held` by a limit while its labels settle).",
        use: "'why is this document in Clients', 'why can't Anna see this', or before correcting a label or moving the document.",
        not: "the documents of a collection (talonic_collections_preview).",
        args: "`document_id`.",
        returns:
          "{ document_id, pending, unresolved, labels[] { label, origin: derived|person, evidence[]? { party, source, relationship?, quote? } }, removed[], collections[] { id, name, path, why } }.",
        errors: "404 the person may not read the document.",
      }),
      route: "GET /v1/documents/{documentId}/collections",
      inputSchema: { document_id: documentId },
      annotations: READ,
    },
    setLabels,
    moveDocument,
    {
      name: "talonic_collections_set_parties",
      title: "Set a document's parties",
      description: describe({
        what: "Hand over one document's parties as your system has them, the way a connected mailbox does at import: typed identifiers with an optional role, and whether the list is complete. The document's labels are derived again at once. Only a complete list whose every party is the workspace's own makes a document internal. A party nobody in the directory knows yet may leave the document pending for a short while, and it stays under every limit meanwhile.",
        use: "documents uploaded through the API whose sender and recipients are known to the caller, so they sort like mail.",
        not: "saying what a party is to the workspace (talonic_collections_save_directory); changing labels directly (talonic_collections_set_labels).",
        args: "`document_id`; `parties[]` { id (`email:jane@acme.com`, `domain:acme.com`, `phone:+4930123456`, `handle:<scope>:<id>` or `entity:<id>`; a bare address reads as email), role? from|to|cc|attendee|author } (at most 500); `complete` (true: these are all the parties).",
        returns: "{ document_id, parties[], pending }.",
        errors: "400 a malformed party; 404 the person may not read the document.",
      }),
      route: "PUT /v1/documents/{documentId}/parties",
      inputSchema: {
        document_id: documentId,
        parties: z
          .array(
            z.object({
              id: z
                .string()
                .min(1)
                .max(320)
                .describe("A typed identifier, e.g. `email:jane@acme.com`."),
              role: z.enum(["from", "to", "cc", "attendee", "author"]).optional(),
            }),
          )
          .max(500)
          .describe("The document's parties."),
        complete: z.boolean().optional().describe("true: the list names every party."),
      },
      annotations: write(true),
      body: ["parties", "complete"],
    },
    {
      name: "talonic_collections_list_directory",
      title: "Relationship directory",
      description: describe({
        what: "Who is who: each identifier (an address, a domain, a phone number, a handle) with what that party is to the workspace (a relationship kind such as `client`, or `own` / `other`) and where that came from (`person`, `config`, `record` or `read`). Each entry is shown only where the person may see its evidence.",
        use: "'why is acme.com treated as a supplier', or before correcting an entry.",
        returns:
          "{ entries[] { id, match_value, relationship, source, origin, labels[]?, evidence, created_at, updated_at } }.",
      }),
      route: "GET /v1/collections/directory",
      inputSchema: {},
      annotations: READ,
    },
    saveDirectory,
  ],
}
