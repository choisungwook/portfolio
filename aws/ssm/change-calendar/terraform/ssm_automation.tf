# 이벤트 대상 runbook: 전달받은 상태를 Parameter Store에 기록한다
resource "aws_ssm_document" "state_recorder" {
  name            = "${var.project_name}-state-recorder"
  document_type   = "Automation"
  document_format = "YAML"

  content = <<-YAML
    schemaVersion: '0.3'
    description: Calendar State Change 이벤트의 state를 Parameter Store에 기록한다
    assumeRole: '{{ AutomationAssumeRole }}'
    parameters:
      CalendarState:
        type: String
        allowedValues: [OPEN, CLOSED]
      AutomationAssumeRole:
        type: String
    mainSteps:
      - name: RecordState
        action: aws:executeAwsApi
        inputs:
          Service: ssm
          Api: PutParameter
          Name: ${local.state_parameter}
          Value: '{{ CalendarState }}'
          Type: String
          Overwrite: true
  YAML
}

# gate runbook: 캘린더가 OPEN일 때만 다음 단계로 넘어간다
resource "aws_ssm_document" "gated_change" {
  name            = "${var.project_name}-gated-change"
  document_type   = "Automation"
  document_format = "YAML"

  content = <<-YAML
    schemaVersion: '0.3'
    description: 캘린더가 OPEN일 때만 변경 작업을 실행한다
    assumeRole: '{{ AutomationAssumeRole }}'
    parameters:
      AutomationAssumeRole:
        type: String
    mainSteps:
      - name: CheckCalendarState
        action: aws:assertAwsResourceProperty
        inputs:
          Service: ssm
          Api: GetCalendarState
          CalendarNames:
            - ${local.calendar_arn}
          PropertySelector: $.State
          DesiredValues:
            - OPEN
      - name: ApplyChange
        action: aws:executeAwsApi
        inputs:
          Service: ssm
          Api: PutParameter
          Name: ${local.change_parameter}
          Value: '{{ automation:EXECUTION_ID }}'
          Type: String
          Overwrite: true
  YAML
}

resource "aws_iam_role" "automation" {
  name = "${var.project_name}-automation"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "ssm.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy" "automation" {
  name = "calendar-state-and-parameters"
  role = aws_iam_role.automation.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = "ssm:GetCalendarState"
        Resource = local.calendar_arn
      },
      {
        Effect   = "Allow"
        Action   = "ssm:PutParameter"
        Resource = "arn:aws:ssm:${var.aws_region}:${local.account_id}:parameter/${var.project_name}/*"
      },
    ]
  })
}
