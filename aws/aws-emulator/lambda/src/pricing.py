"""Order pricing rules."""

from decimal import Decimal


def order_total(qty: int, price: str) -> str:
  """Return qty * price as a decimal string. price arrives as a JSON string such as "10.00"."""
  return str(Decimal(price) * qty)
