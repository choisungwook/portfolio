# akbun-taskq 0.42.0

## Changed

- task를 실행하는 세션은 prompt에서 이번 실행의 한도(모델 turn 수, 사용 금액)와 시작 시각을 본다. 한도를 모른 채 일찍 멈추거나 끝낼 수 없는 작업을 시작하지 않게 하려는 변경이다.
- task 세션과 bot은 파일이 없거나 credential이 동작하지 않거나 도구가 오류 없이 실패하면 우회하지 않고 보고한다. task는 alerts로, bot은 taskq에게 보낸다.
- bot의 turn prompt가 현재 시각으로 시작하고, standing orders에 turn 한 번의 모델 turn 한도(`bots.turnMaxTurns`)가 적힌다.
- orchestrator(taskq)는 모든 요청을 task로 나누지 않는다. 다른 bot의 설명에 맞고 task로 뺄 만한 일만 넘기고 작은 일은 직접 한다. 새로 설치할 때 만들어지는 taskq bot에만 적용되고, 이미 있는 taskq bot의 지시문은 그대로다.

## SDK

변화 없음.
