# 캘린더 상태가 OPEN <-> CLOSED로 바뀔 때 Systems Manager가 내보내는 이벤트
resource "aws_cloudwatch_event_rule" "calendar_state_change" {
  name        = "${var.project_name}-state-change"
  description = "${var.calendar_name} 캘린더의 Calendar State Change 이벤트"

  event_pattern = jsonencode({
    source        = ["aws.ssm"]
    "detail-type" = ["Calendar State Change"]
    resources     = [local.calendar_arn]
  })
}

# 이벤트 원문 관측용
resource "aws_cloudwatch_log_group" "calendar_events" {
  name              = "/aws/events/${var.project_name}"
  retention_in_days = 1
}

resource "aws_cloudwatch_log_resource_policy" "calendar_events" {
  policy_name = "${var.project_name}-events-to-logs"

  policy_document = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = ["events.amazonaws.com", "delivery.logs.amazonaws.com"] }
      Action    = ["logs:CreateLogStream", "logs:PutLogEvents"]
      Resource  = "${aws_cloudwatch_log_group.calendar_events.arn}:*"
    }]
  })
}

resource "aws_cloudwatch_event_target" "log" {
  rule       = aws_cloudwatch_event_rule.calendar_state_change.name
  target_id  = "raw-event-log"
  arn        = aws_cloudwatch_log_group.calendar_events.arn
  depends_on = [aws_cloudwatch_log_resource_policy.calendar_events]
}

resource "aws_cloudwatch_event_target" "lambda" {
  rule      = aws_cloudwatch_event_rule.calendar_state_change.name
  target_id = "prescale-lambda"
  arn       = aws_lambda_function.prescale.arn
}

# CodeBuild는 이벤트 본문을 StartBuild 파라미터로 받으므로 state를 환경 변수 override로 바꿔 넘긴다
resource "aws_cloudwatch_event_target" "codebuild" {
  rule      = aws_cloudwatch_event_rule.calendar_state_change.name
  target_id = "codebuild"
  arn       = aws_codebuild_project.calendar_job.arn
  role_arn  = aws_iam_role.events_invoke.arn

  input_transformer {
    input_paths    = { state = "$.detail.state" }
    input_template = "{\"environmentVariablesOverride\":[{\"name\":\"TRIGGER_STATE\",\"type\":\"PLAINTEXT\",\"value\":<state>}]}"
  }
}

# Automation runbook은 파라미터를 문자열 배열로 받는다
resource "aws_cloudwatch_event_target" "automation" {
  rule      = aws_cloudwatch_event_rule.calendar_state_change.name
  target_id = "ssm-automation"
  arn       = "arn:aws:ssm:${var.aws_region}:${local.account_id}:automation-definition/${aws_ssm_document.state_recorder.name}:$DEFAULT"
  role_arn  = aws_iam_role.events_invoke.arn

  input_transformer {
    input_paths    = { state = "$.detail.state" }
    input_template = "{\"CalendarState\":[<state>],\"AutomationAssumeRole\":[\"${aws_iam_role.automation.arn}\"]}"
  }
}

# 이벤트는 best-effort로 전달되므로 같은 Lambda를 주기적으로 실행해 놓친 전환을 보정한다
resource "aws_cloudwatch_event_rule" "reconcile" {
  name                = "${var.project_name}-reconcile"
  description         = "GetCalendarState를 주기적으로 조회해 replica를 다시 맞춘다"
  schedule_expression = var.reconcile_schedule
}

resource "aws_cloudwatch_event_target" "reconcile" {
  rule      = aws_cloudwatch_event_rule.reconcile.name
  target_id = "prescale-lambda"
  arn       = aws_lambda_function.prescale.arn
}

resource "aws_iam_role" "events_invoke" {
  name = "${var.project_name}-events-invoke"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "events.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "events_invoke" {
  name = "start-build-and-automation"
  role = aws_iam_role.events_invoke.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "codebuild:StartBuild"
        Resource = aws_codebuild_project.calendar_job.arn
      },
      {
        # EventBridge가 시작하는 실행은 document ARN과 automation-execution ARN으로 인가된다.
        # aws_ssm_document.arn은 Automation 문서에 automation-definition 형식을 돌려주므로 직접 조립한다
        Effect = "Allow"
        Action = "ssm:StartAutomationExecution"
        Resource = [
          "arn:aws:ssm:${var.aws_region}:${local.account_id}:document/${aws_ssm_document.state_recorder.name}",
          "arn:aws:ssm:${var.aws_region}:${local.account_id}:automation-execution/*",
          "arn:aws:ssm:${var.aws_region}:${local.account_id}:automation-definition/${aws_ssm_document.state_recorder.name}:*",
        ]
      },
      {
        Effect    = "Allow"
        Action    = "iam:PassRole"
        Resource  = aws_iam_role.automation.arn
        Condition = { StringEquals = { "iam:PassedToService" = "ssm.amazonaws.com" } }
      },
    ]
  })
}
