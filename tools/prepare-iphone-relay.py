"""Prepare a private Wi-Fi relay certificate and Flutter development defines."""

import argparse
import base64
import ipaddress
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
from tempfile import TemporaryDirectory, mkdtemp


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", default="en0")
    args = parser.parse_args()
    host = subprocess.check_output(["ipconfig", "getifaddr", args.interface], text=True).strip()
    address = ipaddress.IPv4Address(host)
    if not any(address in ipaddress.IPv4Network(net) for net in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")):
        parser.error("The selected Mac interface must have a private IPv4 address")

    os.umask(0o077)
    folder = Path(__file__).resolve().parent.parent / ".local/dev-17-preview/iphone-bridge"
    folder.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="relay-", dir=folder) as scratch:
        stage = Path(scratch)
        key, pem, der = [stage / filename for filename in ("server-key.pem", "server-cert.pem", "server-cert.der")]
        # Dart on iOS uses this self-signed certificate as the sole trust anchor.
        subprocess.run([
            "openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-sha256", "-days", "5",
            "-keyout", key, "-out", pem, "-subj", "/CN=Soramaru Local Preview",
            "-addext", f"subjectAltName=IP:{host}",
            "-addext", "basicConstraints=critical,CA:TRUE",
            "-addext", "keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign",
            "-addext", "extendedKeyUsage=serverAuth",
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        subprocess.run(["openssl", "x509", "-in", pem, "-outform", "DER", "-out", der], check=True)
        subprocess.run(["openssl", "verify", "-purpose", "sslserver", "-CAfile", pem, pem], check=True, stdout=subprocess.DEVNULL)

        access_key = secrets.token_hex(32)
        (stage / "host.txt").write_text(host + "\n")
        (stage / "access-key.txt").write_text(access_key + "\n")
        defines = {
            "DEV_MEMBERSHIP": "true",
            "DEV_IOS_DEVICE_HOST": host,
            "DEV_IOS_DEVICE_KEY": access_key,
            "DEV_IOS_DEVICE_CERT": base64.b64encode(der.read_bytes()).decode(),
        }
        (stage / "defines.json").write_text(json.dumps(defines) + "\n")
        (stage / "profile-defines.json").write_text(json.dumps({**defines, "DEV_MEMBERSHIP_PROFILE": "true"}) + "\n")

        backups = [folder / item.name for item in stage.iterdir() if (folder / item.name).is_file()]
        if backups:
            previous = Path(mkdtemp(prefix="previous-relay-", dir=folder))
            for item in backups:
                shutil.copyfile(item, previous / item.name)
        for item in stage.iterdir():
            item.replace(folder / item.name)
    print("Local relay trust anchor and build defines prepared")


if __name__ == "__main__":
    main()
