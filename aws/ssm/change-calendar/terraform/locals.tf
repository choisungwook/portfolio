locals {
  account_id   = data.aws_caller_identity.current.account_id
  calendar_arn = "arn:aws:ssm:${var.aws_region}:${local.account_id}:document/${var.calendar_name}"

  # Lambda role이 EKS access entry로 매핑되는 Kubernetes group. manifests/rbac의 ClusterRoleBinding이 이 이름을 참조한다
  prescaler_group = "calendar-prescaler"

  state_parameter  = "/${var.project_name}/calendar-state"
  change_parameter = "/${var.project_name}/last-gated-change"
}
