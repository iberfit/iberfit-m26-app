"""Synthetic component reflow and keyboard audit, no network or personal data."""
from pathlib import Path
import json
import os
import re
import subprocess

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
VIEWPORTS = [(320, 320), (390, 390), (768, 700), (1024, 580), (1440, 1100)]
SAMPLE = {
    "completedSessions": 25, "plannedSessions": 30, "scheduledCompletedSessions": 25,
    "adherence": 0.833, "volumeDelta": 25.5, "checkins": 18,
    "latestCheckinAt": "2026-12-26",
    "latestCheckin": {"energy": 8, "sleep": 6, "stress": 0, "motivation": 9},
    "comparableVolumeSeries": [
        {"date": "2026-12-01T12:00:00Z", "volume": 730},
        {"date": "2026-12-10T12:00:00Z", "volume": 1100},
        {"date": "2026-12-22T12:00:00Z", "volume": 960},
        {"date": "2026-12-26T12:00:00Z", "volume": 1300},
    ],
}


def main():
    html = (ROOT / "public/m26/index.html").read_text(encoding="utf-8")
    styles = re.findall(r'data-href="/(src/[^"]+\.css)"', html)
    assert "src/m26/design/iberfit-premium-v3.css" in styles
    css = "\n".join((ROOT / path).read_text(encoding="utf-8") for path in styles)
    markup = subprocess.check_output(
        ["node", "--input-type=module", "-e",
         "import {renderAthleticClientEvidence as render} from "
         "'./src/m26/design/athletic-client-evidence.js';"
         "console.log(render(JSON.parse(process.argv[1])));", json.dumps(SAMPLE)],
        cwd=ROOT, encoding="utf-8",
    )
    with sync_playwright() as playwright:
        opts = {"args": ["--no-sandbox"]}
        if os.environ.get("IBERFIT_CHROMIUM_PATH"):
            opts["executable_path"] = os.environ["IBERFIT_CHROMIUM_PATH"]
        browser = playwright.chromium.launch(**opts)
        for width, available in VIEWPORTS:
            page = browser.new_page(viewport={"width": width, "height": 1000})
            page.route("**/*", lambda route: route.abort())
            page.set_content(
                '<html lang="es"><head><style>' + css + '</style></head><body>'
                '<div class="m26-shell" data-m26-role="client" style="display:block;min-height:0">'
                '<div class="m26-workspace" style="width:' + str(available) +
                'px;max-width:100%;margin:auto;padding:8px;box-sizing:border-box">'
                + markup + '</div></div></body></html>'
            )
            details = page.locator("[data-verified-volume-readings]")
            summary = details.locator("summary")
            summary.focus()
            page.keyboard.press("Enter")
            assert details.get_attribute("open") is not None, width
            assert details.locator("tbody tr").count() == 4, width
            result = page.locator(".m26-athletic-evidence").evaluate("""el => ({
                width:el.clientWidth, scroll:el.scrollWidth,
                chart:el.querySelector('figure').clientWidth,
                chartScroll:el.querySelector('figure').scrollWidth,
                dates:el.querySelectorAll('.m26-athletic-chart-period time').length,
                factOverflow:[...el.querySelectorAll('.m26-athletic-fact')]
                    .some(n=>n.scrollWidth>n.clientWidth+1)
            })""")
            assert result["scroll"] <= result["width"] + 1, (width, result)
            assert result["chartScroll"] <= result["chart"] + 1, (width, result)
            assert result["dates"] == 2 and not result["factOverflow"], (width, result)
            print(f"CLIENT_EVIDENCE_REFLOW_PASS {width}px ({available}px content)")
            page.close()
        browser.close()


if __name__ == "__main__":
    main()
