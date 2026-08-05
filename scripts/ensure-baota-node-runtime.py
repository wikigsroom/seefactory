#!/www/server/panel/pyenv/bin/python
from __future__ import print_function

import json
import os
import re
import sys


PANEL_ROOT = "/www/server/panel"
PANEL_CLASS = os.path.join(PANEL_ROOT, "class")
NODE_PLUGIN = os.path.join(PANEL_ROOT, "plugin", "nodejs")
for entry in (PANEL_ROOT, PANEL_CLASS, NODE_PLUGIN):
    if entry not in sys.path:
        sys.path.insert(0, entry)
os.chdir(PANEL_ROOT)

import public  # noqa: E402
from BTPanel import app  # noqa: E402
from nodejs_main import nodejs_main  # noqa: E402


def version_tuple(value):
    match = re.fullmatch(r"v(\d+)\.(\d+)\.(\d+)", value or "")
    return tuple(int(part) for part in match.groups()) if match else (0, 0, 0)


def result_ok(result, already_message=""):
    if not isinstance(result, dict):
        return False
    if result.get("status") is True:
        return True
    message = str(result.get("error_msg") or result.get("msg") or result.get("data") or "")
    return bool(already_message and already_message in message)


def main():
    manager = nodejs_main()
    list_args = public.dict_obj()
    list_args.force = "1"
    list_args.show_type = "0"
    versions = manager.get_online_version_list(list_args)
    if not isinstance(versions, list):
        raise RuntimeError("Unable to load the Baota Node.js version catalog")

    candidates = [
        item for item in versions
        if version_tuple(item.get("version"))[0] == 22
        and item.get("lts")
        and item.get("compatibility", 1) == 1
    ]
    if not candidates:
        raise RuntimeError("No compatible Node.js 22 LTS release was found")
    selected = max(candidates, key=lambda item: version_tuple(item.get("version")))
    version = selected["version"]

    install_args = public.dict_obj()
    install_args.version = version
    install_result = {"status": True, "data": "already installed"}
    if not selected.get("setup"):
        install_result = manager.install_nodejs(install_args)
        if not result_ok(install_result, "已经安装"):
            raise RuntimeError("Node.js installation failed: {}".format(install_result))

    default_result = manager.set_default_env(install_args)
    if not result_ok(default_result):
        raise RuntimeError("Setting the default Node.js version failed: {}".format(default_result))

    modules = []
    for module in ("pnpm", "pm2"):
        module_args = public.dict_obj()
        module_args.version = version
        module_args.module = module
        module_result = manager.install_module(module_args)
        if not result_ok(module_result, "已经安装"):
            raise RuntimeError("Installing {} failed: {}".format(module, module_result))
        modules.append(module)

    print(json.dumps({
        "status": True,
        "node": version,
        "default": manager.get_default_env(None),
        "modules": modules,
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    with app.test_request_context("/"):
        main()
