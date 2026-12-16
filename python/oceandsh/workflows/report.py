"""Verified Markdown and self-contained HTML oceanographic dossier generator."""

from __future__ import annotations

import base64
import html
from importlib.metadata import PackageNotFoundError, version as pkg_version
import json
from pathlib import Path
from typing import Any

from ..core.provenance import create_run_dir, verify_manifest, write_manifest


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
    manifest_paths = [Path(p) for p in (params.get("manifests") or []) if str(p).strip()]
    if not manifest_paths:
        raise ValueError("Provide at least one run manifest path in 'manifests' to compile a report.")

    title = str(params.get("title") or "Oceanographic Analysis & Evidence Dossier").strip()
    notes = str(params.get("notes") or "").strip()
    citations = params.get("citations") or []

    run_dir = create_run_dir(cwd=cwd)
    verified_entries: list[dict[str, Any]] = []
    warnings: list[str] = []
    all_verified = True

    for mp in manifest_paths:
        res = verify_manifest(mp)
        if not res["verified"]:
            all_verified = False
            warnings.append(f"Artifact integrity check failed for manifest {mp.name}.")
        verified_entries.append(res)

    md_lines = [
        f"# {title}",
        "",
        f"- **Manifests verified**: {len(verified_entries)} ({'ALL SHA-256 VERIFIED' if all_verified else 'HASH MISMATCH DETECTED'})",
    ]
    if notes:
        md_lines.extend(["", "## Research Notes", "", notes])

    html_sections: list[str] = []
    figure_count = 0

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
            f"- **UTC Timestamp**: {m.get('created_utc')}",
            f"- **Reproducibility**: {'Verified' if entry['verified'] else 'Source files modified'}",
            "",
            "| Parameter | Value |",
            "|---|---|",
        ])
        rows_html = []
        for k, v in summary.items():
            if k in {"figure_png", "figure_pdf", "overlay_png", "python_path", "matlab_path", "report_md", "report_html"}:
                continue
            val_str = json.dumps(v) if isinstance(v, (dict, list)) else str(v)
            md_lines.append(f"| `{k}` | `{val_str[:160]}` |")
            rows_html.append(f"<tr><td>{html.escape(str(k).replace('_', ' ').title())}</td><td>{html.escape(val_str[:220])}</td></tr>")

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

        html_sections.append(
            f"<section class='card'><h2>{idx}. {html.escape(heading)} <span>{html.escape(m.get('created_utc', '')[:19])}</span></h2>"
            f"<table><tbody>{''.join(rows_html)}</tbody></table>"
            f"{''.join(figs_html)}{warn_html}</section>"
        )

    if citations:
        md_lines.extend(["", "## Literature & Evidence Citations (OceanGraph)", ""])
        cit_items = []
        for c in citations:
            c_title = c.get("title") or c.get("id") or "Untitled source"
            c_meta = f"{c.get('year', '')} {c.get('source', '')}".strip()
            c_url = c.get("url") or ""
            md_lines.append(f"- **{c_title}** ({c_meta}) {c_url}".strip())
            cit_items.append(f"<li><strong>{html.escape(str(c_title))}</strong> <small>{html.escape(c_meta)}</small></li>")
        html_sections.append(f"<section class='card'><h2>OceanGraph Literature Citations</h2><ul>{''.join(cit_items)}</ul></section>")

    md_path = run_dir / "report.md"
    md_path.write_text("\n".join(md_lines) + "\n", encoding="utf-8")

    html_doc = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<title>{html.escape(title)}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; color: #0F172A; background: #F8FAFC; margin: 0; padding: 32px; line-height: 1.55; }}
  .wrap {{ max-width: 980px; margin: 0 auto; }}
  header {{ border-bottom: 2px solid #0B4F6C; padding-bottom: 16px; margin-bottom: 24px; }}
  h1 {{ margin: 0 0 6px; font-size: 24px; color: #0B4F6C; }}
  .meta {{ font-size: 13px; color: #475569; }}
  .card {{ background: #FFFFFF; border: 1px solid #E2E8F0; border-radius: 12px; padding: 20px; margin-bottom: 20px; }}
  .card h2 {{ margin: 0 0 12px; font-size: 17px; display: flex; justify-content: space-between; align-items: center; }}
  .card h2 span {{ font-size: 12px; font-family: monospace; color: #64748B; font-weight: normal; }}
  table {{ width: 100%; border-collapse: collapse; font-size: 13px; margin-bottom: 14px; }}
  td {{ border-bottom: 1px solid #F1F5F9; padding: 6px 8px; vertical-align: top; }}
  td:first-child {{ width: 32%; color: #475569; }}
  figure {{ margin: 14px 0 0; }}
  figure img {{ max-width: 100%; border-radius: 8px; border: 1px solid #E2E8F0; }}
  figcaption {{ font-size: 12px; color: #64748B; margin-top: 4px; }}
  .caveats {{ margin-top: 12px; padding: 10px 12px; background: #FFFBEB; border-left: 3px solid #D97706; font-size: 13px; color: #92400E; }}
  .caveats p {{ margin: 2px 0; }}
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>{html.escape(title)}</h1>
    <div class="meta">Compiled by OceanDSH v{html.escape(_oceandsh_version())} | Analyses: {len(verified_entries)} | Figures: {figure_count} | Integrity: {'Verified' if all_verified else 'Check caveats'}</div>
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
