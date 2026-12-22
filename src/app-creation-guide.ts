// Both the tool and the guide use this wording. A catalog entry can accept
// modes that the API rejects for a custom app. Never maintain a second catalog here.
export const addApp = {
  purpose:
    "Add a standard catalog app or register an integration. A standard app is switched on when added.",
  custom:
    "For a new custom app, dashboard or report, ask Tee in Talonic. Describe the data, the result and who should see it.",
  modes:
    "New custom rules and assisted apps are retired. Use rules or assisted only for a matching standard catalog entry. Use external or autonomous only for a requested integration.",
  slug: "Use the catalog slug for a standard app. Use 3–64 lowercase letters, digits or hyphens. Start and end with a letter or digit.",
  result:
    "Check the returned id, standard flag and enabled state. Existing checks can still be inspected and run with permission.",
  stop: "If creation returns HTTP 410, stop. Do not retry under another mode or send a message on the user's behalf without permission.",
} as const
