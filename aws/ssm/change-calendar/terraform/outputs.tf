output "calendar_arn" {
  description = "EventBridge rule과 gate가 참조하는 Change Calendar ARN"
  value       = local.calendar_arn
}

output "cluster_name" {
  description = "EKS 클러스터 이름"
  value       = module.eks.cluster_name
}

output "prescale_function" {
  description = "replica를 조정하는 Lambda 함수 이름"
  value       = aws_lambda_function.prescale.function_name
}

output "codebuild_project" {
  description = "이벤트 대상이자 gate 예제인 CodeBuild 프로젝트"
  value       = aws_codebuild_project.calendar_job.name
}

output "automation_role_arn" {
  description = "Automation runbook을 수동 실행할 때 넘길 AutomationAssumeRole"
  value       = aws_iam_role.automation.arn
}

output "event_log_group" {
  description = "Calendar State Change 이벤트 원문이 쌓이는 log group"
  value       = aws_cloudwatch_log_group.calendar_events.name
}
