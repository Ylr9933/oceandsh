"""Verified Markdown and self-contained HTML oceanographic dossier generator."""

from __future__ import annotations

import base64
import html
from importlib.metadata import PackageNotFoundError, version as pkg_version
import json
from pathlib import Path
from typing import Any

from ..core.provenance import create_run_dir, verify_manifest, write_manifest
from ..plotting.style import format_units

SECTION_ORDER: dict[str, int] = {
    "inspect": 10,
    "subset": 20,
    "quality": 30,
    "summary": 40,
    "argo": 50,
    "events": 60,
    "plot": 70,
    "forecast": 80,
    "evaluate": 90,
    "code": 95,
    "run_code": 96,
    "reproduce": 97,
}


def _render_models_table(models: dict[str, Any]) -> tuple[list[str], str]:
    md = [
        "",
        "| Model | N | Bias | MAE | RMSE | r | ACC | Skill |",
        "|---|---|---|---|---|---|---|---|",
    ]
    rows = []
    for name, m in models.items():
        if not isinstance(m, dict):
            continue
        skill = m.get("skill_score", m.get("murphy_skill_score", "-"))
        vals = [
            str(name),
            str(m.get("n_paired", "-")),
            str(m.get("bias", "-")),
            str(m.get("mae", "-")),
            str(m.get("rmse", "-")),
            str(m.get("pearson_r", "-")),
            str(m.get("acc", "-")),
            str(skill if skill is not None else "-"),
        ]
        md.append("| " + " | ".join(vals) + " |")
        rows.append("<tr>" + "".join(f"<td>{html.escape(v)}</td>" for v in vals) + "</tr>")
    html_tbl = (
        "<table class='data-table'><thead><tr>"
        "<th>Model</th><th>N</th><th>Bias</th><th>MAE</th><th>RMSE</th><th>r</th><th>ACC</th><th>Skill</th>"
        f"</tr></thead><tbody>{''.join(rows)}</tbody></table>"
    )
    return md, html_tbl


def _render_events_table(events: list[Any]) -> tuple[list[str], str]:
    md = [
        "",
        "| Start | End | Peak / Min | Days | Intensity / Value | Category / Severity |",
        "|---|---|---|---|---|---|",
    ]
    rows = []
    for ev in events:
        if not isinstance(ev, dict):
            continue
        peak_dt = str(ev.get("peak_date") or ev.get("polarity") or "-")
        intensity = ev.get("intensity_max_c", ev.get("peak_anomaly_c", ev.get("min_value", ev.get("peak_value", "-"))))
        cat = str(ev.get("category") or ev.get("severity") or "-")
        vals = [
            str(ev.get("start", "-")),
            str(ev.get("end", "-")),
            peak_dt,
            str(ev.get("duration_days", "-")),
            str(intensity),
            cat,
        ]
        md.append("| " + " | ".join(vals) + " |")
        rows.append("<tr>" + "".join(f"<td>{html.escape(v)}</td>" for v in vals) + "</tr>")
    html_tbl = (
        "<table class='data-table'><thead><tr>"
        "<th>Start</th><th>End</th><th>Peak / Type</th><th>Days</th><th>Intensity / Value</th><th>Category / Severity</th>"
        f"</tr></thead><tbody>{''.join(rows)}</tbody></table>"
    )
    return md, html_tbl


def _render_checks_table(checks: dict[str, Any]) -> tuple[list[str], str]:
    labels = {
        "missing": "Missing / Masked",
        "gross_range": "Gross Range Fail",
        "climatology_outlier": "Climatology Outlier (MAD)",
        "spike": "3-Point Spike",
        "flatline": "Flat-line / Stuck",
        "density_inversions": "Density Inversions (N² < 0)",
    }
    md = ["", "| QARTOD Check | Count |", "|---|---|"]
    rows = []
    for k, v in checks.items():
        lbl = labels.get(k, str(k).replace("_", " ").title())
        md.append(f"| {lbl} | `{v}` |")
        rows.append(f"<tr><td>{html.escape(lbl)}</td><td>{html.escape(str(v))}</td></tr>")
    html_tbl = f"<table class='data-table'><thead><tr><th>QARTOD Check</th><th>Count</th></tr></thead><tbody>{''.join(rows)}</tbody></table>"
    return md, html_tbl


def _render_variables_table(variables: list[Any]) -> tuple[list[str], str]:
    md = ["", "| Variable | Dims | Units | Missing % |", "|---|---|---|---|"]
    rows = []
    for v in variables:
        if not isinstance(v, dict):
            continue
        dims = "×".join(str(d) for d in (v.get("dims") or [])) or "scalar"
        units = format_units(v.get("units")) if v.get("units") else "-"
        miss = f"{v.get('missing_pct')}%" if v.get("missing_pct") is not None else "-"
        vals = [str(v.get("name", "-")), dims, units, miss]
        md.append("| " + " | ".join(vals) + " |")
        rows.append("<tr>" + "".join(f"<td>{html.escape(val)}</td>" for val in vals) + "</tr>")
    html_tbl = (
        "<table class='data-table'><thead><tr>"
        "<th>Variable</th><th>Dims</th><th>Units</th><th>Missing %</th>"
        f"</tr></thead><tbody>{''.join(rows)}</tbody></table>"
    )
    return md, html_tbl


def _oceandsh_version() -> str:
    try:
        return pkg_version("oceandsh")
    except PackageNotFoundError:
        return "0.2.0"


def _encode_png_data_uri(path: Path) -> str:
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:image/png;base64,{b64}"


def build_report(params: dict[str, Any], cwd: str | Path | None = None) -> dict[str, Any]:
    """Verify pinned run manifests and compile Markdown + self-contained HTML scientific report."""
    manifest_paths = [Path(cwd or ".") / p for p in (params.get("manifests") or []) if str(p).strip()]
    if not manifest_paths:
        raise ValueError("Provide at least one run manifest path in 'manifests' to compile a report.")

    title = str(params.get("title") or "Oceanographic Analysis & Evidence Dossier").strip()
    notes = str(params.get("notes") or "").strip()
    citations = params.get("citations") or []
    explicit_snippets = params.get("code_snippets") or []

    run_dir = create_run_dir(cwd=cwd)
    verified_entries: list[dict[str, Any]] = []
    warnings: list[str] = []
    all_verified = True
    code_evidence: list[dict[str, str]] = []
    recipes = []

    for s in explicit_snippets:
        if isinstance(s, dict) and str(s.get("code") or "").strip():
            code_evidence.append({
                "title": str(s.get("title") or "Attached Analysis Script"),
                "language": str(s.get("language") or "python"),
                "code": str(s.get("code")).strip(),
            })

    for mp in manifest_paths:
        res = verify_manifest(mp)
        if not res["verified"]:
            all_verified = False
            warnings.append(f"Artifact integrity check failed for manifest {mp.name}.")
        verified_entries.append(res)
        m = res["manifest"]
        act = m.get("action")
        if act in {"inspect", "plot", "quality", "summary", "events", "argo", "evaluate", "subset", "forecast"}:
            args = dict(m.get("params") or {})
            if m.get("inputs"):
                args["path"] = m["inputs"][0]["path"]
            recipes.append(f"dispatch_action({act!r}, {args!r})")
        for out in m.get("outputs", []):
            op = Path(str(out.get("path") or ""))
            if op.suffix.lower() in {".py", ".m"} and op.is_file():
                code_evidence.append({
                    "title": op.name,
                    "language": "python" if op.suffix.lower() == ".py" else "matlab",
                    "code": op.read_text(encoding="utf-8", errors="replace").strip(),
                })

    if recipes:
        code_evidence.append({
            "title": "Replay recorded analysis parameters in OceanDSH",
            "language": "python",
            "code": "from oceandsh.engine import dispatch_action\n\n" + "\n".join(recipes),
        })

    md_lines = [
        f"# {title}",
        "",
        f"- **Manifests verified**: {len(verified_entries)} ({'ALL SHA-256 VERIFIED' if all_verified else 'HASH MISMATCH DETECTED'})",
    ]
    if notes:
        md_lines.extend(["", "## Research Notes", "", notes])

    html_sections: list[str] = []
    figure_count = 0

    # Order sections logically for scientific reading instead of raw reverse-chronological order
    verified_entries.sort(
        key=lambda entry: (
            SECTION_ORDER.get(str(entry["manifest"].get("action") or ""), 99),
            str(entry["manifest"].get("created_utc") or ""),
        )
    )

    for idx, entry in enumerate(verified_entries, 1):
        m = entry["manifest"]
        action = m.get("action", "analysis")
        run_id = m.get("run_id", f"run-{idx}")
        summary = m.get("summary") or {}
        heading = action.replace("_", " ").title()
        if summary.get("variable"):
            heading = f"{heading} — {summary['variable']}"
        md_lines.extend([
            "",
            f"## {idx}. {heading}",
            "",
            f"- **Run ID**: {run_id}",
            f"- **UTC Timestamp**: {m.get('created_utc')}",
            f"- **Reproducibility**: {'Verified' if entry['verified'] else 'Source files modified'}",
            "",
            "| Parameter | Value |",
            "|---|---|",
        ])
        rows_html = []
        structured_html: list[str] = []
        structured_md: list[str] = []
        extra_json_fields: dict[str, Any] = {}
        for k, v in summary.items():
            if k in {"figure_png", "figure_pdf", "overlay_png", "python_path", "matlab_path", "report_md", "report_html", "ts_figure_png", "ts_figure_pdf"}:
                continue
            if action == "evaluate" and k == "models" and isinstance(v, dict):
                t_md, t_html = _render_models_table(v)
                structured_md.extend(["", "### Model Comparison"] + t_md)
                structured_html.append("<h3>Model Comparison</h3>" + t_html)
                continue
            if action == "events" and k == "events" and isinstance(v, list):
                t_md, t_html = _render_events_table(v)
                structured_md.extend(["", f"### Detected Events (showing {len(v)})"] + t_md)
                structured_html.append(f"<h3>Detected Events (showing {len(v)})</h3>" + t_html)
                continue
            if action == "quality" and k == "checks" and isinstance(v, dict):
                t_md, t_html = _render_checks_table(v)
                structured_md.extend(["", "### QARTOD Rule Triggers"] + t_md)
                structured_html.append("<h3>QARTOD Rule Triggers</h3>" + t_html)
                continue
            if action == "inspect" and k == "variables" and isinstance(v, list):
                t_md, t_html = _render_variables_table(v)
                structured_md.extend(["", "### Variable Inventory"] + t_md)
                structured_html.append("<h3>Variable Inventory</h3>" + t_html)
                continue
            if not isinstance(v, (dict, list)):
                val_str = format_units(str(v)) if k == "units" and v else str(v)
                md_lines.append(f"| `{k}` | `{val_str}` |")
                rows_html.append(f"<tr><td>{html.escape(str(k).replace('_', ' ').title())}</td><td>{html.escape(val_str)}</td></tr>")
            else:
                extra_json_fields[k] = v

        if structured_md:
            md_lines.extend(structured_md)

        appendix_html = ""
        if extra_json_fields:
            raw_json = json.dumps(extra_json_fields, ensure_ascii=False, indent=2)
            md_lines.extend(["", "<details><summary>Structured Metadata (JSON)</summary>", "", "```json", raw_json, "```", "", "</details>"])
            appendix_html = (
                "<details class='raw-appendix'><summary>Structured Metadata (JSON)</summary>"
                f"<pre><code>{html.escape(raw_json)}</code></pre></details>"
            )

        figs_html = []
        for out in m.get("outputs", []):
            p = Path(out["path"])
            if p.suffix.lower() == ".png" and p.name != "overlay.png" and p.is_file():
                figure_count += 1
                md_lines.extend(["", f"![{p.name}]({p.as_posix()})"])
                uri = _encode_png_data_uri(p)
                figs_html.append(
                    f'<figure><img src="{uri}" alt="{html.escape(p.name)}"/><figcaption>{html.escape(heading)}</figcaption></figure>'
                )

        if m.get("warnings"):
            md_lines.extend(["", "**Caveats & Notes**:"] + [f"- {w}" for w in m["warnings"]])

        warn_html = ""
        if m.get("warnings"):
            warn_html = "<div class='caveats'>" + "".join(f"<p>{html.escape(w)}</p>" for w in m["warnings"]) + "</div>"

        kv_table = f"<table><tbody>{''.join(rows_html)}</tbody></table>" if rows_html else ""
        html_sections.append(
            f"<section class='card'><h2>{idx}. {html.escape(heading)} <span>{html.escape(m.get('created_utc', '')[:19])}</span></h2>"
            f"<p class='run-meta'>{html.escape(run_id)}</p>"
            f"{kv_table}{''.join(structured_html)}"
            f"{''.join(figs_html)}{warn_html}{appendix_html}</section>"
        )

    if citations:
        md_lines.extend(["", "## Literature & Evidence Citations (OceanGraph)", ""])
        cit_items = []
        for c in citations:
            c_title = c.get("title") or c.get("id") or "Untitled source"
            c_meta = f"{c.get('year', '')} {c.get('source', '')}".strip()
            c_url = str(c.get("url") or "")
            if not c_url and c.get("doi"):
                c_url = f"https://doi.org/{c['doi']}"
            link = ""
            if c_url.lower().startswith(("https://", "http://")):
                safe_url = html.escape(c_url, quote=True)
                link = f" <a href='{safe_url}' rel='noreferrer'>{safe_url}</a>"
            md_lines.append(f"- **{c_title}** ({c_meta}) {c_url}".strip())
            cit_items.append(f"<li><strong>{html.escape(str(c_title))}</strong> <small>{html.escape(c_meta)}</small>{link}</li>")
        html_sections.append(f"<section class='card'><h2>OceanGraph Literature Citations</h2><ul>{''.join(cit_items)}</ul></section>")

    if code_evidence:
        md_lines.extend(["", "## Reproducible Code Evidence", ""])
        code_cards_html: list[str] = []
        for idx_c, ce in enumerate(code_evidence, 1):
            lang = ce["language"]
            md_lines.extend([f"### {idx_c}. {ce['title']}", "", f"```{lang}", ce["code"], "```", ""])
            code_cards_html.append(
                f"<div class='code-block'><div class='code-head'><span>{html.escape(ce['title'])}</span>"
                f"<span class='badge'>{html.escape(lang.upper())}</span></div>"
                f"<pre><code>{html.escape(ce['code'])}</code></pre></div>"
            )
        html_sections.append(
            f"<section class='card'><h2>Reproducible Code Evidence <span>{len(code_evidence)} script(s)</span></h2>"
            f"{''.join(code_cards_html)}</section>"
        )

    md_path = run_dir / "report.md"
    md_path.write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>{html.escape(title)}</title>
<style>
  body {{ font-family: "Avenir Next Rounded", "Nunito", "PingFang SC", "Microsoft YaHei UI", -apple-system, sans-serif; color: #0b334f; background-color: #f2f9fb; background-image: radial-gradient(rgba(11, 51, 79, 0.11) 1.3px, transparent 1.3px); background-size: 24px 24px; margin: 0; padding: 32px; line-height: 1.58; }}
  td {{ overflow-wrap: anywhere; }}
  .wrap {{ max-width: 980px; margin: 0 auto; }}
  header {{ background: #ffffff; border: 2px solid #0b334f; border-radius: 18px; box-shadow: 4px 4px 0 #0b334f; padding: 20px 24px; margin-bottom: 22px; }}
  h1 {{ margin: 0 0 8px; font-size: 24px; color: #0b334f; }}
  .meta {{ font-size: 13px; color: #3a607a; }}
  .card {{ background: #ffffff; border: 2px solid #0b334f; border-radius: 16px; box-shadow: 3px 3px 0 #0b334f; padding: 20px; margin-bottom: 20px; }}
  .card h2 {{ margin: 0 0 12px; font-size: 17px; display: flex; justify-content: space-between; align-items: center; }}
  .card h2 span {{ font-size: 12px; font-family: monospace; color: #0b334f; font-weight: normal; background: #d5f0fa; padding: 2px 8px; border-radius: 999px; border: 1.2px solid #0b334f; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 14px; }}
  th {{ text-align: left; background: #e8f5fa; color: #0b334f; font-weight: 700; padding: 7px 8px; border-bottom: 1.5px solid #0b334f; font-size: 12px; }}
  td {{ border-bottom: 1px solid #cce3ec; padding: 6px 8px; vertical-align: top; }}
  td:first-child {{ width: 32%; color: #3a607a; font-weight: 600; }}
  .data-table td:first-child {{ width: auto; color: #0b334f; }}
  .run-meta {{ margin: 0 0 10px; font-size: 11.5px; color: #4e748f; font-family: monospace; }}
  h3 {{ margin: 14px 0 6px; font-size: 14px; color: #0b334f; }}
  .raw-appendix {{ margin-top: 12px; border: 1.2px dashed #8cb8ca; border-radius: 10px; padding: 6px 10px; background: #f5fbfd; }}
  .raw-appendix summary {{ cursor: pointer; font-size: 12px; font-weight: 700; color: #3a607a; }}
  .raw-appendix pre {{ margin-top: 8px; border-radius: 8px; max-height: 260px; overflow: auto; }}
  figure {{ margin: 14px 0 0; }}
  figure img {{ max-width: 100%; border-radius: 10px; border: 1.5px solid #0b334f; }}
  figcaption {{ font-size: 12px; color: #3a607a; margin-top: 4px; }}
  .caveats {{ margin-top: 12px; padding: 10px 12px; background: #ffe1d6; border: 1.5px solid #0b334f; border-radius: 10px; font-size: 13px; color: #0b334f; }}
  .caveats p {{ margin: 2px 0; }}
  .code-block {{ border: 1.5px solid #0b334f; border-radius: 12px; overflow: hidden; margin-top: 10px; }}
  .code-head {{ display: flex; justify-content: space-between; align-items: center; padding: 6px 12px; background: #d5f0fa; border-bottom: 1.5px solid #0b334f; font-size: 12px; font-weight: 700; }}
  .badge {{ background: #7fe0d8; border: 1px solid #0b334f; border-radius: 999px; padding: 1px 8px; font-size: 11px; font-family: monospace; }}
  pre {{ margin: 0; padding: 12px 14px; background: #0f172a; color: #e2e8f0; overflow-x: auto; font-size: 12px; line-height: 1.5; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>{html.escape(title)}</h1>
    <div class="meta">Compiled by OceanDSH v{html.escape(_oceandsh_version())} | Analyses: {len(verified_entries)} | Figures: {figure_count} | Code Evidence: {len(code_evidence)} | Integrity: {'Verified' if all_verified else 'Check caveats'}</div>
    {f'<p>{html.escape(notes)}</p>' if notes else ''}
  </header>
  {''.join(html_sections)}
</div>
</body>
</html>
"""
    html_path = run_dir / "report.html"
    html_path.write_text(html_doc, encoding="utf-8")

    summary = {
        "title": title,
        "manifest_count": len(verified_entries),
        "figure_count": figure_count,
        "code_evidence_count": len(code_evidence),
        "all_verified": all_verified,
        "report_md": str(md_path.resolve()),
        "report_html": str(html_path.resolve()),
    }
    manifest = write_manifest(
        run_dir,
        "report",
        params,
        inputs=manifest_paths,
        outputs=[md_path, html_path],
        summary=summary,
        warnings=warnings,
    )
    return {
        "action": "report",
        "status": "ok",
        "summary": summary,
        "artifacts": {
            "report_md": str(md_path.resolve()),
            "report_html": str(html_path.resolve()),
        },
        "warnings": warnings,
        "manifest": manifest,
    }
