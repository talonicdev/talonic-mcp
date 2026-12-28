import { z } from "zod"
import { READ, describe, write, type ToolGroup } from "./_groups.js"
import { zUuid } from "./_shared.js"

/**
 * Talonic-internal: which provider answers first for a workspace, or for every
 * workspace without a setting of its own. Registered only after the platform's
 * `/access` probe passes (staff with the AI policy scope). The probe is listing
 * UX only: the platform authorizes every call, including the right to step into
 * the named workspace. Deliberately in neither public docs surface.
 */

const customerId = z
  .union([zUuid(), z.literal("platform-default")])
  .describe(
    "Workspace UUID, or 'platform-default' for every workspace that has no setting of its own.",
  )

const RETURNS =
  "{ customer_id, own (set here, null when none), effective (what applies, null when nothing is set), policy_version, options[] }."

/** @internal */
export const aiPolicyAdminGroup: Pick<ToolGroup, "probe" | "tools"> = {
  probe: { path: "/v1/ai/admin/access" },
  tools: [
    {
      name: "talonic_admin_get_default_provider",
      title: "Get Default Provider",
      route: "GET /v1/ai/admin/default-provider",
      inputSchema: { customer_id: customerId },
      query: ["customer_id"],
      annotations: READ,
      description: describe({
        what: "INTERNAL (Talonic staff): read which AI provider answers first for one workspace, or for the platform default.",
        use: "checking the current setting, always before changing it.",
        not: "changing it (talonic_admin_set_default_provider).",
        args: "`customer_id` (workspace UUID or 'platform-default').",
        returns: RETURNS,
      }),
    },
    {
      name: "talonic_admin_set_default_provider",
      title: "Set Default Provider",
      route: "PUT /v1/ai/admin/default-provider",
      inputSchema: {
        customer_id: customerId,
        provider: z
          .string()
          .min(1)
          .nullable()
          .describe(
            "Who answers first: one of the options talonic_admin_get_default_provider returns. null removes the setting, so a workspace follows the platform default again.",
          ),
        reason: z
          .string()
          .min(1)
          .max(1000)
          .describe("Why it changes, up to 1,000 characters. Kept with the policy version."),
      },
      body: ["customer_id", "provider", "reason"],
      annotations: write(true),
      description: describe({
        what: "INTERNAL (Talonic staff): set which AI provider answers first for one workspace, or for the platform default. It takes effect on live traffic within about a minute, and customer data then goes to that provider. 'platform-default' changes every workspace without a setting of its own. Name the workspace and the provider to the user and get a clear yes before calling.",
        use: "the user asks to move a workspace, or the platform, to another provider, or back.",
        not: "reading the setting (talonic_admin_get_default_provider). Region limits, blocked providers and models, and personal model choices still apply.",
        args: "`customer_id`, `provider` (null removes the setting) and `reason`.",
        returns: RETURNS,
        errors:
          "400 for a provider that is not an option, or when the policy would leave no permitted route; 403 without the staff scope or the right to step into that workspace.",
      }),
    },
  ],
}
