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

import public  # noqa: E402
from BTPanel import app  # noqa: E402
from projectModel.nodejsModel import main as nodejs_model  # noqa: E402


PROJECT_NAME = "seefactory_backend"
PROJECT_PATH = "/opt/seeFactoryMiniApp/backend"
NODE_VERSION = "v22.23.2"
PORT = 31087


def project_args():
    args = public.dict_obj()
    args.project_name = PROJECT_NAME
    args.project_cwd = PROJECT_PATH
    args.project_script = "start"
    args.project_ps = "seeFactory API backend"
    args.bind_extranet = 0
    args.domains = []
    args.is_power_on = 1
    args.run_user = "www"
    args.max_memory_limit = 768
    args.nodejs_version = NODE_VERSION
    args.pkg_manager = "pnpm"
    args.port = PORT
    return args


def ensure_ok(action, result):
    if not isinstance(result, dict) or result.get("status") is not True:
        raise RuntimeError("{} failed: {}".format(action, result))


def main():
    manager = nodejs_model()
    args = project_args()
    existing = manager.get_project_find(PROJECT_NAME)
    if existing:
        ensure_ok("modify project", manager.modify_project(args))
        action = "updated"
    else:
        ensure_ok("create project", manager.create_project(args))
        action = "created"

    start_args = public.dict_obj()
    start_args.project_name = PROJECT_NAME
    ensure_ok("start project", manager.start_project(start_args))
    state = manager.get_project_state(PROJECT_NAME)
    print(json.dumps({
        "status": True,
        "action": action,
        "project": PROJECT_NAME,
        "path": PROJECT_PATH,
        "node": NODE_VERSION,
        "port": PORT,
        "state": state,
    }, ensure_ascii=False, indent=2, default=str))


if __name__ == "__main__":
    with app.test_request_context("/"):
        main()
