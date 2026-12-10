"""lock_key 배타성 증명: 같은 lock_key를 가진 task 둘이 동시에 active(running, needs_approval, needs_auth)일 수 없다.

테스트는 생성한 명령 열에서만 확인한다. 여기서는 task 수와 명령 순서에 제한 없이, 불변식이 귀납적임을 Z3로 보인다.
  1. 초기 상태(모든 task가 active가 아님)에서 불변식이 성립한다.
  2. 불변식이 성립하는 임의의 상태에서 어떤 단계를 밟아도 불변식이 유지된다.
단계는 src/db/tasks.ts의 claimTask와 releaseTask, src/db/operator.ts의 retryTask가 하는 일을 옮긴 것이고,
같은 단계를 test/property-claim-model.test.ts의 모델이 실제 SQLite 구현과 대조한다.

claimTask의 lock 조건을 뺀 변형(NO_GUARD=1)은 반례가 나와야 한다. 증명이 공허하지 않음을 그것으로 확인한다.
"""

import sys

from z3 import And, Array, Consts, Exists, ForAll, Implies, IntSort, Not, Or, Select, Solver, Store, sat, unsat

Task = IntSort()
ACTIVE, READY, ENDED = 0, 1, 2  # active: 실행 중이거나 승인·로그인 대기. ended: done, failed, review, cancelled, draft
NO_LOCK = 0


def invariant(status: Array, lock: Array) -> ForAll:
  """lock_key가 같은 서로 다른 두 task가 함께 active가 아니다."""
  a, b = Consts("a b", Task)
  both_active = And(Select(status, a) == ACTIVE, Select(status, b) == ACTIVE)
  return ForAll([a, b], Implies(And(a != b, Select(lock, a) != NO_LOCK, Select(lock, a) == Select(lock, b)), Not(both_active)))


def steps(status: Array, lock: Array, t: Consts, guarded: bool) -> list:
  """task t에 일어날 수 있는 단계마다 (전제, 다음 status)를 돌려준다."""
  other = Consts("other", Task)[0]
  lock_free = Not(Exists([other], And(other != t, Select(lock, t) != NO_LOCK, Select(lock, other) == Select(lock, t), Select(status, other) == ACTIVE)))
  claim_guard = And(Select(status, t) == READY, lock_free) if guarded else Select(status, t) == READY
  target = Consts("target", IntSort())[0]
  return [
    (claim_guard, Store(status, t, ACTIVE)),  # claimTask
    (
      And(Select(status, t) == ACTIVE, Or(target == READY, target == ENDED, target == ACTIVE)),
      Store(status, t, target),
    ),  # releaseTask
    (Select(status, t) == ENDED, Store(status, t, READY)),  # retryTask
    (Select(status, t) == ACTIVE, Store(status, t, READY)),  # needs_auth -> ready
  ]


def counterexamples(guarded: bool) -> int:
  """불변식을 깨는 단계의 수. 0이면 귀납 단계가 증명된 것이다."""
  status, lock = Array("status", Task, IntSort()), Array("lock", Task, IntSort())
  t = Consts("t", Task)[0]
  broken = 0
  for precondition, next_status in steps(status, lock, t, guarded):
    solver = Solver()
    solver.add(invariant(status, lock), precondition, Not(invariant(next_status, lock)))
    result = solver.check()
    if result == sat:
      broken += 1
    elif result != unsat:
      raise SystemExit(f"Z3가 판정하지 못함: {result}")
  return broken


def initial_holds() -> bool:
  """모든 task가 ready인 초기 상태에서 불변식이 성립하는지."""
  status, lock = Array("status0", Task, IntSort()), Array("lock0", Task, IntSort())
  x = Consts("x", Task)[0]
  solver = Solver()
  solver.add(ForAll([x], Select(status, x) == READY), Not(invariant(status, lock)))
  return solver.check() == unsat


def main() -> None:
  """증명을 돌리고, 조건을 뺀 변형에서는 반례가 나오는지 확인한다."""
  proven = initial_holds() and counterexamples(guarded=True) == 0
  falsified = counterexamples(guarded=False) > 0
  print(f"lock 배타성: {'증명됨' if proven else '반례 있음'}. lock 조건을 뺀 claim: {'반례 있음(기대대로)' if falsified else '반례 없음(증명이 공허함)'}")
  sys.exit(0 if proven and falsified else 1)


if __name__ == "__main__":
  main()
