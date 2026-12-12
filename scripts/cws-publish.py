import json
import os
import re
import sys
import time
import zipfile
from pathlib import Path

from google.auth.transport.requests import AuthorizedSession
from google.oauth2.service_account import Credentials

mode = sys.argv[1]
if mode not in {"check", "publish"}:
    raise SystemExit("Usage: cws-publish.py check|publish [zip]")
publisher = os.environ["CWS_PUBLISHER_ID"].strip()
extension = os.environ["CWS_EXTENSION_ID"].strip()
if not publisher or not re.fullmatch(r"[A-Za-z0-9_-]+", publisher):
    raise SystemExit("Missing/invalid publisher ID")
if not re.fullmatch(r"[a-p]{32}", extension):
    raise SystemExit("Missing/invalid extension ID")

credentials = Credentials.from_service_account_info(
    json.loads(os.environ["CWS_SERVICE_ACCOUNT_JSON"]),
    scopes=["https://www.googleapis.com/auth/chromewebstore" + (".readonly" if mode == "check" else "")],
)
session = AuthorizedSession(credentials)
base = "https://chromewebstore.googleapis.com"
resource = f"publishers/{publisher}/items/{extension}"
status_url = f"{base}/v2/{resource}:fetchStatus"


def request(method, url, **kwargs):
    r = session.request(method, url, timeout=(20, 300), **kwargs)
    if not r.ok:
        # 認証ヘッダーや秘密鍵をログに出力しない。
        print(f"HTTP {r.status_code}: {r.text[:2000]}", file=sys.stderr)
        raise SystemExit("Chrome Web Store API request failed")
    return r.json()


def version_tuple(version):
    parts = tuple(map(int, version.split(".")))
    return parts + (0,) * (4 - len(parts))


status = request("GET", status_url)
if status.get("itemId") != extension:
    raise SystemExit("Unexpected item ID")
print("Connection OK; extension:", extension)
for field in ("publishedItemRevisionStatus", "submittedItemRevisionStatus"):
    print(field, json.dumps(status.get(field, {}), ensure_ascii=False))
if mode == "check":
    sys.exit(0)

if status.get("takenDown") or status.get("warned"):
    raise SystemExit("Check policy warnings in the developer dashboard")
submitted = status.get("submittedItemRevisionStatus") or {}
if submitted.get("state") in {"PENDING_REVIEW", "STAGED"}:
    raise SystemExit("Another submission is pending or staged; check dashboard")
if status.get("lastAsyncUploadState") == "IN_PROGRESS":
    raise SystemExit("Another upload is still processing; check dashboard")

package = Path(sys.argv[2])
with zipfile.ZipFile(package) as z:
    version = json.loads(z.read("manifest.json"))["version"]
for field in ("publishedItemRevisionStatus", "submittedItemRevisionStatus"):
    for channel in (status.get(field) or {}).get("distributionChannels", []):
        previous = channel.get("crxVersion")
        if previous and version_tuple(version) <= version_tuple(previous):
            raise SystemExit(f"Version {version} must exceed {previous}")

# API による書き込みは自動リトライしない。応答不明時はダッシュボードで確認。
with package.open("rb") as data:
    upload = request(
        "POST", f"{base}/upload/v2/{resource}:upload",
        data=data, headers={"Content-Type": "application/zip"},
    )
state = upload.get("uploadState")
print("Upload state:", state)
if upload.get("itemId") != extension:
    raise SystemExit("Unexpected upload item ID")
if upload.get("crxVersion") and upload["crxVersion"] != version:
    raise SystemExit("Unexpected uploaded version")

# 非同期アップロードは最大約5分ポーリングする。
for _ in range(30):
    if state != "IN_PROGRESS":
        break
    time.sleep(10)
    status = request("GET", status_url)
    state = status.get("lastAsyncUploadState")
    print("Upload state:", state)
if state != "SUCCEEDED":
    raise SystemExit(f"Upload not confirmed: {state}; do not publish")

result = request(
    "POST", f"{base}/v2/{resource}:publish",
    json={"publishType": "DEFAULT_PUBLISH", "skipReview": False},
)
print("Publish response:", json.dumps(result, ensure_ascii=False))
if result.get("itemId") != extension or result.get("state") not in {
    "PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS"
}:
    raise SystemExit("Unexpected publish state; inspect dashboard")
print("Submission accepted. Check the developer dashboard for review progress.")
