"""Record one SQL request per probe lane during an Aurora VPC move."""

from __future__ import annotations

import datetime as dt
import ipaddress
import json
import socket
import subprocess
import sys
import threading
import time
from pathlib import Path

import psycopg

APP_DIR = Path("/opt/aurora-vpc-lab")
STOP_FILE = APP_DIR / "stop"
LOG_LOCK = threading.Lock()
CHECK = """
  SELECT marker, host(inet_server_addr())
  FROM migration_marker
  WHERE marker = 'before-move'
"""


def log(**fields: object) -> None:
  """Write a UTC JSON line without secrets, IP addresses, or hostnames."""
  record = {"at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="milliseconds"), **fields}
  with LOG_LOCK:
    print(json.dumps(record), flush=True)


def get_credentials(config: dict[str, str]) -> dict[str, str]:
  """Read the DB credentials using the instance's role."""
  return json.loads(
    subprocess.check_output(
      [
        "aws",
        "secretsmanager",
        "get-secret-value",
        "--region",
        config["region"],
        "--secret-id",
        config["secret_arn"],
        "--query",
        "SecretString",
        "--output",
        "text",
      ],
      text=True,
    )
  )


class Database:
  """Resolve the writer endpoint and label addresses by VPC."""

  def __init__(self, config: dict[str, str], credentials: dict[str, str]):
    self.host = config["endpoint"]
    self.networks = {name: ipaddress.ip_network(config[f"{name}_cidr"]) for name in ("source", "target")}
    self.settings = {
      "host": self.host,
      "dbname": config["database"],
      "user": credentials["username"],
      "password": credentials["password"],
      "connect_timeout": 2,
      "tcp_user_timeout": 3000,
      "keepalives_idle": 2,
      "keepalives_interval": 1,
      "keepalives_count": 2,
      "sslmode": "verify-full",
      "sslrootcert": str(APP_DIR / "rds-ca.pem"),
      "autocommit": True,
      "options": "-c statement_timeout=2000",
    }

  def resolve(self) -> str:
    """Resolve the current IPv4 of the writer endpoint."""
    answers = socket.getaddrinfo(self.host, 5432, socket.AF_INET, socket.SOCK_STREAM)
    return answers[0][4][0]

  def network_of(self, address: str) -> str:
    """Return a safe label for an address."""
    parsed = ipaddress.ip_address(address)
    return next((name for name, network in self.networks.items() if parsed in network), "other")

  def connect(self, address: str) -> psycopg.Connection:
    """Connect to a freshly resolved IP while validating TLS against the endpoint hostname."""
    return psycopg.connect(hostaddr=address, **self.settings)


class Probe:
  """Issue requests using a retained connection or a fresh connection each time."""

  def __init__(self, database: Database, lane: str):
    self.database = database
    self.lane = lane
    self.connection: psycopg.Connection | None = None
    self.generation = 0
    self.dns_vpc: str | None = None

  def close(self) -> None:
    """Release the current connection before retrying."""
    if self.connection is not None:
      self.connection.close()
      self.connection = None

  def sample(self, seq: int) -> None:
    """Log the outcome, failure phase and duration of one application request."""
    start = time.monotonic()
    event = {"lane": self.lane, "seq": seq}
    stage = "dns"
    try:
      if self.connection is None:
        self.dns_vpc = None
        address = self.database.resolve()
        self.dns_vpc = self.database.network_of(address)
        stage = "connect"
        self.connection = self.database.connect(address)
        self.generation += 1
      stage = "query"
      row = self.connection.execute(CHECK).fetchone()
      if row is None:
        raise LookupError("Baseline row is missing")
      marker, address = row
      event.update(result="ok", marker=marker, server_vpc=self.database.network_of(address))
    except (psycopg.Error, OSError, LookupError) as error:
      event.update(result="error", stage=stage, error=type(error).__name__)
      if isinstance(error, psycopg.Error) and error.sqlstate:
        event["sqlstate"] = error.sqlstate
      self.close()
    finally:
      if self.lane == "fresh":
        self.close()
      log(**event, dns_vpc=self.dns_vpc, generation=self.generation, elapsed_ms=round((time.monotonic() - start) * 1000))

  def run(self, deadline: float) -> None:
    """Sample about once per second until the lab stops."""
    seq = 0
    try:
      while time.monotonic() < deadline and not STOP_FILE.exists():
        start = time.monotonic()
        seq += 1
        self.sample(seq)
        time.sleep(max(0.0, 1.0 - (time.monotonic() - start)))
    finally:
      self.close()


def prepare(database: Database) -> None:
  """Insert a baseline row before the network change."""
  with database.connect(database.resolve()) as conn:
    conn.execute("CREATE TABLE IF NOT EXISTS migration_marker (marker text PRIMARY KEY)")
    conn.execute("INSERT INTO migration_marker VALUES ('before-move') ON CONFLICT DO NOTHING")


def main() -> None:
  """Prepare the baseline and observe two independent query streams."""
  config = json.loads(Path(sys.argv[1]).read_text())
  database = Database(config, get_credentials(config))
  prepare(database)
  log(event="ready")
  deadline = time.monotonic() + int(sys.argv[2])
  workers = [threading.Thread(target=Probe(database, lane).run, args=(deadline,)) for lane in ("reuse", "fresh")]
  for worker in workers:
    worker.start()
  for worker in workers:
    worker.join()
  log(event="stopped")


if __name__ == "__main__":
  main()
