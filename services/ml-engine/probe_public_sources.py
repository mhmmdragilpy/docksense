"""Cek endpoint/portal apakah melayani publik tanpa login (HTTP probe ringan, tanpa bypass).

Hanya GET/HEAD ke URL publik + endpoint yang lazim untuk open data. Tidak mengirim
kredensial, tidak menebak token, tidak mengakses data pribadi. Hasil untuk
docs/DATASET-RESEARCH.md §2E (jalur 'benar-benar publik').
"""

from __future__ import annotations

import json
import urllib.error
import urllib.request

TARGETS = [
    ("SIRUSA BPS - Indikator Dwelling Time", "https://sirusa.web.bps.go.id/metadata/indikator/048f5d10-8496-1f7b-f3f0-75d9e6cdb4a9"),
    ("SIRUSA BPS - API metadata", "https://sirusa.web.bps.go.id/api/metadata/indikator/048f5d10-8496-1f7b-f3f0-75d9e6cdb4a9"),
    ("BPS Web API (vars)", "https://webapi.bps.go.id/v1/api/list/model/var/lang/ind/domain/0000"),
    ("HUBNET Kemenhub - halaman dataset", "https://hubnet.kemenhub.go.id/dataset/content/dataset/61"),
    ("HUBNET Kemenhub - API dataset", "https://hubnet.kemenhub.go.id/api/dataset/61"),
    ("Inaportnet (layanan)", "https://inaportnet.dephub.go.id/"),
    ("MARITIMHUB Kemenhub", "https://maritimhub.kemenhub.go.id"),
    ("Pelindo - customer portal", "https://pelindo.co.id/"),
    ("Pelindo - PPID", "https://pelindo.co.id/ppid"),
    ("Pelindo TPKS webaccess (tracking)", "https://ibstpks.pelindo.co.id/webaccess/"),
    ("Pelindo TPK - investor report", "https://www.pelindotpk.co.id/investor-report"),
    ("HDX PortWatch Indonesia - API", "https://data.humdata.org/api/3/action/package_show?id=indonesia-daily-port-activity-data-and-shipment-estimates"),
    ("HDX PortWatch Indonesia - CSV", "https://data.humdata.org/dataset/2c0f31be-3561-41c8-acce-b868ef40c868/resource/a7e64ed3-14b0-4ba9-9d6a-b593ba0ab14b/download/indonesia-daily-port-activity-data-and-shipment-estimates.csv"),
    ("BTS/data.transportation.gov - container vessel dwell CSV", "https://data.transportation.gov/api/v3/views/nfsh-p62e/export.csv?accessType=DOWNLOAD"),
    ("Katalog Satu Data Indonesia - CKAN search", "https://katalog.data.go.id/api/3/action/package_search?q=pelabuhan&rows=20"),
]

UA = "Mozilla/5.0 (compatible; docksense-research-check/1.0)"


def probe(url: str) -> dict:
    req = urllib.request.Request(url, method="GET", headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=45) as r:  # nosec - target publik
            data = r.read(2048)
            return {"status": r.status, "ctype": r.headers.get("Content-Type"),
                    "bytes_preview": len(data), "head": data[:120].decode("utf-8", "replace").replace("\n", " ")}
    except urllib.error.HTTPError as e:
        return {"status": e.code, "error": f"HTTP {e.code}"}
    except Exception as e:  # noqa: BLE001 - jaringan bermacam-macam
        return {"status": None, "error": f"{type(e).__name__}: {e}"}


def main() -> None:
    rows = []
    for name, url in TARGETS:
        res = probe(url)
        rows.append({"name": name, "url": url, **res})
        print(f"{str(res.get('status')):>5}  {name}")
    open("artifacts/public_sources_probe.json", "w", encoding="utf-8").write(json.dumps(rows, indent=2, ensure_ascii=False))
    print("\nSaved -> artifacts/public_sources_probe.json")


if __name__ == "__main__":
    main()
