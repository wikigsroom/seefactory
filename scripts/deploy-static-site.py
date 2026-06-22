from __future__ import annotations

import argparse
import json
from pathlib import Path
import posixpath
import shlex
import sys

import paramiko


def load_host(config_path: Path, host_alias: str) -> dict:
    data = json.loads(config_path.read_text(encoding="utf-8-sig"))
    hosts = data.get("hosts") or {}
    if host_alias not in hosts:
        raise SystemExit(f"Host alias not found in local config: {host_alias}")
    return hosts[host_alias]


def run_sudo(client: paramiko.SSHClient, command: str, sudo_password: str) -> tuple[int, str, str]:
    stdin, stdout, stderr = client.exec_command(
        f"sudo -S bash -lc {shlex.quote(command)}",
        get_pty=True,
    )
    stdin.write(sudo_password + "\n")
    stdin.flush()
    exit_code = stdout.channel.recv_exit_status()
    out = stdout.read().decode("utf-8", errors="replace")
    err = stderr.read().decode("utf-8", errors="replace")
    return exit_code, out, err


def main() -> int:
    parser = argparse.ArgumentParser(description="Deploy a static site archive over password SSH.")
    parser.add_argument("--config", required=True)
    parser.add_argument("--host", required=True)
    parser.add_argument("--archive", required=True)
    parser.add_argument("--remote-root", required=True)
    parser.add_argument("--domain", required=True)
    args = parser.parse_args()

    config_path = Path(args.config)
    archive_path = Path(args.archive)
    host = load_host(config_path, args.host)

    if not archive_path.exists():
        raise SystemExit(f"Archive not found: {archive_path}")

    remote_root = args.remote_root
    allowed_roots = {
        "/www/wwwroot/app.seefactory.xyz": [],
        "/www/wwwroot/tma.seefactory.xyz": [
            "seeFactoryTgLaunchParams",
            "#/pages/index/index?tgLaunch=",
        ],
    }
    if remote_root not in allowed_roots:
        raise SystemExit(f"Refusing unexpected static site remote root: {remote_root}")

    remote_archive = posixpath.join("/tmp", archive_path.name)

    client = paramiko.SSHClient()
    client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    client.connect(
        hostname=host["host"],
        port=int(host.get("port") or 22),
        username=host["user"],
        password=host["password"],
        timeout=20,
        banner_timeout=20,
        auth_timeout=20,
    )

    try:
        sftp = client.open_sftp()
        try:
            sftp.put(str(archive_path), remote_archive)
        finally:
            sftp.close()

        deploy_script = "\n".join(
            [
                "set -e",
                f"target={shlex.quote(remote_root)}",
                f"archive={shlex.quote(remote_archive)}",
                f"test \"$target\" = {shlex.quote(remote_root)}",
                "mkdir -p \"$target\"",
                "find \"$target\" -mindepth 1 ! -name '.user.ini' -exec rm -rf {} +",
                "tar -xzf \"$archive\" -C \"$target\"",
                "rm -f \"$archive\"",
                "find \"$target\" -mindepth 1 ! -name '.user.ini' -exec chown -R www:www {} + 2>/dev/null || true",
            ]
        )
        for marker in allowed_roots[remote_root]:
            deploy_script += f"\ngrep -q {shlex.quote(marker)} \"$target/index.html\""

        exit_code, out, err = run_sudo(
            client,
            deploy_script,
            host.get("sudoPassword") or host["password"],
        )
        if exit_code != 0:
            if out:
                print(out)
            if err:
                print(err, file=sys.stderr)
            return exit_code

        print(
            json.dumps(
                {
                    "deployed": True,
                    "host": args.host,
                    "domain": args.domain,
                    "remoteRoot": remote_root,
                    "archive": str(archive_path),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    finally:
        client.close()


if __name__ == "__main__":
    raise SystemExit(main())
