"""Order pricing rules with a deliberate bug: it multiplies the raw event value."""


def order_total(qty: int, price: str) -> str:
  """Return qty * price. Correct for numbers, but repeats the text when price is a string."""
  return str(qty * price)
