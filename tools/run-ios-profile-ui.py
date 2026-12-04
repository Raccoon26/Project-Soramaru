"""Run the signed Profile XCTest bundle with optional local synthetic credentials."""

import argparse
from datetime import datetime, timedelta, timezone
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
from tempfile import NamedTemporaryFile


def synthetic_credentials(path):
    fields = dict(line.split(": ", 1) for line in path.read_text().splitlines() if ": " in line)
    email, password = fields.get("Email", ""), fields.get("Password", "")
    if not email.endswith("@example.invalid") or len(password) < 12:
        raise ValueError("Supply a synthetic fixture account from the Firebase emulator")
    return email, password


def configure_runner(plan, variables):
    targets = [
        target
        for configuration in plan.get("TestConfigurations", [])
        for target in configuration["TestTargets"]
        if target.get("BlueprintName") == "RunnerUITests"
    ]
    if "RunnerUITests" in plan:
        targets.append(plan["RunnerUITests"])
    if not targets:
        raise ValueError("The plan does not contain the RunnerUITests target")
    for target in targets:
        target.setdefault("EnvironmentVariables", {}).update(variables)
        target["PreferredScreenCaptureFormat"] = "screenshots"


def capture_microphone_preview(device, bundle, quality, directory):
    container = ["--device", device, "--domain-type", "appDataContainer", "--domain-identifier", bundle]
    listed = subprocess.check_output([
        "xcrun", "devicectl", "device", "info", "files", *container,
        "--subdirectory", "Library/Caches", "--filter", "Name ENDSWITH[c] '.m4a'",
        "--quiet", "--timeout", "5", "--json-output", "-",
    ], stderr=subprocess.PIPE, text=True, timeout=7)
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=12)
    previews = []
    for entry in json.loads(listed)["result"]["files"]:
        filename = entry["relativePath"]
        if not re.fullmatch(r"[0-9a-f-]{36}\.m4a", filename) or entry["resources"]["isSymbolicLink"]:
            continue
        modified = datetime.fromisoformat(entry["metadata"]["lastModDate"].replace("Z", "+00:00"))
        if modified >= cutoff:
            previews.append(filename)
    if len(previews) != 1:
        raise ValueError("Expected one freshly generated synthetic audio preview")
    destination = directory / f"microphone-actual-{quality}.m4a"
    if destination.exists():
        raise ValueError("Use a new directory to preserve the previous recordings")
    subprocess.run([
        "xcrun", "devicectl", "device", "copy", "from", *container,
        "--source", f"Library/Caches/{previews[0]}", "--destination", destination,
        "--quiet", "--timeout", "5",
    ], stderr=subprocess.PIPE, check=True, timeout=7)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("xctestrun", type=Path)
    parser.add_argument("--device", required=True, help="iOS hardware ID used by Xcode")
    parser.add_argument("--result", required=True, type=Path, help="new, ignored .xcresult path")
    parser.add_argument("--credentials", type=Path, help="ignored synthetic email/password file")
    parser.add_argument("--alternate-credentials", type=Path, help="second synthetic account for the isolation test")
    parser.add_argument("--studio-credentials", type=Path, help="ignored synthetic official account file")
    parser.add_argument("--camera-ready", action="store_true", help="the device is facing only the approved synthetic target")
    parser.add_argument("--microphone-tone", type=Path, help="approved synthetic tone to play on the Mac")
    parser.add_argument("--capture-preview-dir", type=Path, help="new directory under .local for synthetic AAC evidence")
    parser.add_argument("--app-bundle", help="development app bundle ID for --capture-preview-dir")
    parser.add_argument("--radio-endurance-seconds", type=int, help="run the synthetic RADIO test for 30–1800 seconds")
    parser.add_argument("--only-testing", action="append", default=[])
    args = parser.parse_args()

    xctestrun = args.xctestrun.resolve(strict=True)
    result = args.result.resolve()
    result.parent.mkdir(parents=True, exist_ok=True)
    if result.exists():
        parser.error("Use a new .xcresult path to preserve the previous result")

    def run(plan):
        command = [
            "xcrun", "xcodebuild", "test-without-building", "-xctestrun", str(plan),
            "-destination", f"platform=iOS,id={args.device}", "-resultBundlePath", str(result),
            "-parallel-testing-enabled", "NO",
            *(f"-only-testing:{test}" for test in args.only_testing),
        ]
        if args.radio_endurance_seconds is not None:
            allowance = str(args.radio_endurance_seconds + 240)
            command += ["-test-timeouts-enabled", "YES",
                        "-default-test-execution-time-allowance", allowance,
                        "-maximum-test-execution-time-allowance", allowance]
        if args.microphone_tone is None:
            return subprocess.call(command)
        tone = args.microphone_tone.resolve(strict=True)
        capture_failed = False
        with subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1) as test:
            for line in test.stdout:
                print(line, end="", flush=True)
                if "SORAMARU_MIC_SAMPLE_READY" in line:
                    subprocess.run(["/usr/bin/afplay", tone], check=True)
                marker = re.search(r"SORAMARU_STUDIO_PREVIEW_READY_(96|128)", line)
                if marker and args.capture_preview_dir:
                    try:
                        capture_microphone_preview(args.device, args.app_bundle, marker[1], args.capture_preview_dir)
                        print(f"Captured the {marker[1]} kbps synthetic preview", flush=True)
                    except (ValueError, OSError, subprocess.SubprocessError):
                        capture_failed = True
                        print(f"Could not copy the {marker[1]} kbps synthetic preview", flush=True)
            return test.wait() or int(capture_failed)

    variables = {}
    if args.credentials:
        email, password = synthetic_credentials(args.credentials)
        variables.update(SORAMARU_TEST_EMAIL=email, SORAMARU_TEST_PASSWORD=password)
    if args.alternate_credentials:
        alternate_email, alternate_password = synthetic_credentials(args.alternate_credentials)
        if not args.credentials or alternate_email == email:
            parser.error("Account isolation needs two distinct synthetic member accounts")
        variables.update(SORAMARU_ALTERNATE_EMAIL=alternate_email, SORAMARU_ALTERNATE_PASSWORD=alternate_password)
    if args.studio_credentials:
        email, password = synthetic_credentials(args.studio_credentials)
        variables.update(SORAMARU_STUDIO_EMAIL=email, SORAMARU_STUDIO_PASSWORD=password)
    if args.camera_ready:
        variables["SORAMARU_CAMERA_READY"] = "1"
    if args.microphone_tone:
        if not args.credentials or not args.studio_credentials:
            parser.error("Microphone automation requires the test member and synthetic studio accounts")
        variables["SORAMARU_MICROPHONE_READY"] = "1"
    if args.capture_preview_dir:
        local = Path(__file__).resolve().parent.parent / ".local"
        args.capture_preview_dir = args.capture_preview_dir.resolve()
        if not args.microphone_tone or not args.app_bundle or not args.capture_preview_dir.is_relative_to(local):
            parser.error("Synthetic evidence requires --microphone-tone, --app-bundle, and a directory under .local")
        args.capture_preview_dir.mkdir(mode=0o700, parents=True)
        variables["SORAMARU_STUDIO_CAPTURE_PREVIEW"] = "1"
    if args.radio_endurance_seconds is not None:
        if not 30 <= args.radio_endurance_seconds <= 1800:
            parser.error("The synthetic RADIO duration must be between 30 and 1800 seconds")
        variables["SORAMARU_RADIO_ENDURANCE_SECONDS"] = str(args.radio_endurance_seconds)
    plan = plistlib.loads(xctestrun.read_bytes())
    configure_runner(plan, variables)
    # The relative paths in the plan are resolved beside the generated file.
    os.umask(0o077)
    with NamedTemporaryFile(dir=xctestrun.parent, suffix=".xctestrun") as private:
        plistlib.dump(plan, private)
        private.flush()
        return run(private.name)


if __name__ == "__main__":
    raise SystemExit(main())
