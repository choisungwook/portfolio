#!/bin/bash
set -euo pipefail

app_dir=/opt/aurora-vpc-lab
install -d -m 0700 "$app_dir"
curl -fsSL --retry 3 https://astral.sh/uv/install.sh | env UV_UNMANAGED_INSTALL="$app_dir/bin" sh
"$app_dir/bin/uv" venv --python /usr/bin/python3 "$app_dir/venv"
"$app_dir/bin/uv" pip install --python "$app_dir/venv/bin/python" 'psycopg[binary]==3.2.12'
curl -fsSL --retry 3 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem -o "$app_dir/rds-ca.pem"
touch "$app_dir/ready"
