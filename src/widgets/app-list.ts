import { buildWidgetHtml } from "./shared.js"

/**
 * Inline card for `talonic_list_apps`: the workspace's apps as a table
 * (name, description, type or mode, status).
 *
 * @internal
 */
export function getAppListWidgetHtml(): string {
  return WIDGET_HTML
}

const RENDER_BODY = `
    var apps = Array.isArray(payload.apps) ? payload.apps : [];
    var unavailable = Array.isArray(payload.unavailable) ? payload.unavailable : [];
    var warning = unavailable.indexOf("screen") >= 0 ? "Screens could not be listed."
      : unavailable.indexOf("classic") >= 0 ? "Classic apps could not be listed."
      : "Some apps could not be listed.";
    var rows = apps.map(function (a) {
      var screen = a.app_kind === "screen";
      var type = screen ? "Screen" : (a.mode || "Classic");
      var status = screen ? a.status : (a.enabled === false ? "off" : "on");
      return '<tr>'
        + '<td>' + esc(a.display_name || a.slug || "(unnamed)") + '</td>'
        + '<td class="muted small">' + esc(clamp(a.description || "", 160)) + '</td>'
        + '<td>' + chip(type, a.mode === "external" ? "info" : "") + '</td>'
        + '<td>' + chip(status, a.enabled === false ? "warn" : "good") + '</td>'
        + '</tr>';
    }).join("");
    root.innerHTML = ''
      + '<div class="header"><div class="title">Apps</div>'
      + '<span class="chip">' + esc(apps.length) + '</span></div>'
      + (payload.partial ? '<p role="status">' + esc(warning) + '</p>' : '')
      + '<table><thead><tr><th>App</th><th>What it does</th><th>Type or mode</th><th>Status</th></tr></thead><tbody>'
      + (rows || '<tr><td colspan="4" class="empty">No matching apps to show.</td></tr>')
      + '</tbody></table>';
`

const WIDGET_HTML = buildWidgetHtml({ title: "Talonic — Apps", renderBody: RENDER_BODY })
