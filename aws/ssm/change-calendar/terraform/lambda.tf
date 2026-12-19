data "archive_file" "prescale" {
  type        = "zip"
  source_file = "${path.module}/lambda/prescale.py"
  output_path = "${path.module}/.terraform/prescale.zip"
}

resource "aws_lambda_function" "prescale" {
  function_name    = "${var.project_name}-prescale"
  role             = aws_iam_role.prescale.arn
  runtime          = "python3.13"
  architectures    = ["arm64"]
  handler          = "prescale.handler"
  filename         = data.archive_file.prescale.output_path
  source_code_hash = data.archive_file.prescale.output_base64sha256
  timeout          = 30

  environment {
    variables = {
      CALENDAR_NAME    = var.calendar_name
      CLUSTER_NAME     = module.eks.cluster_name
      CLUSTER_ENDPOINT = module.eks.cluster_endpoint
      CLUSTER_CA       = module.eks.cluster_certificate_authority_data
      SCALE_TARGETS    = jsonencode(var.scale_targets)
    }
  }
}

resource "aws_cloudwatch_log_group" "prescale" {
  name              = "/aws/lambda/${var.project_name}-prescale"
  retention_in_days = 1
}

resource "aws_lambda_permission" "state_change" {
  statement_id  = "calendar-state-change"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.prescale.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.calendar_state_change.arn
}

resource "aws_lambda_permission" "reconcile" {
  statement_id  = "reconcile-schedule"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.prescale.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.reconcile.arn
}

resource "aws_iam_role" "prescale" {
  name = "${var.project_name}-prescale"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

# Kubernetes API 권한은 IAM이 아니라 EKS access entry와 RBAC(manifests/rbac)이 준다
resource "aws_iam_role_policy" "prescale" {
  name = "calendar-state-and-logs"
  role = aws_iam_role.prescale.id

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
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.prescale.arn}:*"
      },
    ]
  })
}
