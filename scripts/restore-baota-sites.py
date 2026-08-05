#!/www/server/panel/pyenv/bin/python
from __future__ import print_function

import json
import os
import sys


PANEL_ROOT = "/www/server/panel"
PANEL_CLASS = os.path.join(PANEL_ROOT, "class")
for entry in (PANEL_ROOT, PANEL_CLASS):
    if entry not in sys.path:
        sys.path.insert(0, entry)
os.chdir(PANEL_ROOT)

import panelSite  # noqa: E402
import public  # noqa: E402


SITES = (
    ("seefactory.xyz", "/www/wwwroot/seefactory.xyz", "seeFactory Dashboard"),
    ("admin.seefactory.xyz", "/www/wwwroot/admin.seefactory.xyz", "seeFactory Admin"),
    ("app.seefactory.xyz", "/www/wwwroot/app.seefactory.xyz", "seeFactory H5"),
    ("tma.seefactory.xyz", "/www/wwwroot/tma.seefactory.xyz", "seeFactory Telegram Mini App"),
    ("api.seefactory.xyz", "/www/wwwroot/api.seefactory.xyz", "seeFactory API"),
    ("seefactory-api.sidcloud.cn", "/www/wwwroot/seefactory-api.sidcloud.cn", "seeFactory Miniapp API"),
)


def request_args(domain, path, description):
    args = public.dict_obj()
    values = {
        "webname": json.dumps({"domain": domain, "domainlist": [], "count": 0}),
        "path": path,
        "port": "80",
        "version": "00",
        "type_id": "0",
        "project_type": "PHP",
        "ps": description,
        "ftp": "false",
        "sql": "false",
        "codeing": "utf8",
        "deploy_type": "manual",
    }
    for key, value in values.items():
        setattr(args, key, value)
    return args


def main():
    restored = []
    for domain, path, description in SITES:
        existing = public.M("sites").where("name=?", (domain,)).find()
        if existing:
            restored.append({"domain": domain, "siteId": existing.get("id"), "status": "existing"})
            continue

        result = panelSite.panelSite().AddSite(request_args(domain, path, description))
        if not isinstance(result, dict) or result.get("status") is False:
            raise RuntimeError("Failed to create {}: {}".format(domain, result))
        restored.append({"domain": domain, "siteId": result.get("siteId"), "status": "created"})

    print(json.dumps({"restored": restored}, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
