#!/www/server/panel/pyenv/bin/python
from __future__ import print_function

import json
import os
import subprocess
import sys


PANEL_ROOT = "/www/server/panel"
PANEL_CLASS = os.path.join(PANEL_ROOT, "class")
for entry in (PANEL_ROOT, PANEL_CLASS):
    if entry not in sys.path:
        sys.path.insert(0, entry)
os.chdir(PANEL_ROOT)

import acme_v2  # noqa: E402
import panelSite  # noqa: E402
import public  # noqa: E402


DOMAINS = (
    "seefactory.xyz",
    "admin.seefactory.xyz",
    "app.seefactory.xyz",
    "tma.seefactory.xyz",
    "api.seefactory.xyz",
    "seefactory-api.sidcloud.cn",
)


def certificate_is_current(domain):
    certificate = os.path.join(PANEL_ROOT, "vhost", "cert", domain, "fullchain.pem")
    if not os.path.isfile(certificate):
        return False
    result = subprocess.call(
        ["openssl", "x509", "-in", certificate, "-checkend", str(30 * 24 * 60 * 60), "-noout"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return result == 0


def main():
    results = []
    for domain in DOMAINS:
        site = public.M("sites").where("name=?", (domain,)).find()
        if not site:
            raise RuntimeError("Baota site is missing: {}".format(domain))
        if certificate_is_current(domain):
            results.append({"domain": domain, "ok": True, "skipped": "certificate is current"})
            continue

        args = public.dict_obj()
        args.id = str(site["id"])
        args.domains = json.dumps([domain])
        args.auth_type = "http"
        args.auth_to = str(site["id"])
        args.cert_algorithm = "ec256"
        certificate = acme_v2.acme_v2().apply_cert_api(args)
        issued = isinstance(certificate, dict) and certificate.get("status") is not False
        if not issued:
            results.append({"domain": domain, "ok": False, "result": certificate})
            print(json.dumps({"certificates": results}, ensure_ascii=False, indent=2))
            raise RuntimeError("Failed to issue certificate for {}".format(domain))

        ssl_args = public.dict_obj()
        ssl_args.siteName = domain
        ssl_args.key = certificate["private_key"]
        ssl_args.csr = certificate["cert"] + certificate["root"]
        deployed = panelSite.panelSite().SetSSL(ssl_args)
        ok = isinstance(deployed, dict) and deployed.get("status") is not False
        results.append({"domain": domain, "ok": ok, "result": deployed})
        if not ok:
            print(json.dumps({"certificates": results}, ensure_ascii=False, indent=2))
            raise RuntimeError("Failed to deploy certificate for {}".format(domain))

    print(json.dumps({"certificates": results}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
