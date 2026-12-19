variable "aws_region" {
  description = "실습 리전"
  type        = string
  default     = "ap-northeast-2"
}

variable "project_name" {
  description = "리소스 이름 접두사와 Project 태그 값"
  type        = string
  default     = "change-calendar"
}

variable "calendar_name" {
  description = "이벤트를 받을 Change Calendar 문서 이름. 시나리오 2에서 CLI로 만든다"
  type        = string
  default     = "peak-event-calendar"
}

variable "reconcile_schedule" {
  description = "Lambda가 GetCalendarState를 다시 조회해 replica를 맞추는 주기. 이벤트 전달이 늦거나 빠질 때의 보정용"
  type        = string
  default     = "rate(5 minutes)"
}

variable "kubernetes_version" {
  description = "EKS Kubernetes 버전"
  type        = string
  default     = "1.36"
}

variable "node_instance_type" {
  description = "EKS managed node group 인스턴스 타입 (Graviton)"
  type        = string
  default     = "t4g.medium"
}

variable "scale_targets" {
  description = "캘린더가 CLOSED일 때 scaled, OPEN일 때 baseline으로 맞출 대상. kind는 hpa(minReplicas) 또는 deployment(replicas)"
  type = list(object({
    kind      = string
    namespace = string
    name      = string
    baseline  = number
    scaled    = number
  }))
  default = [
    { kind = "hpa", namespace = "autosync", name = "hpa-podinfo", baseline = 2, scaled = 4 },
    { kind = "deployment", namespace = "autosync", name = "fixed-podinfo", baseline = 2, scaled = 4 },
    { kind = "hpa", namespace = "manual", name = "hpa-podinfo", baseline = 2, scaled = 4 },
    { kind = "deployment", namespace = "manual", name = "fixed-podinfo", baseline = 2, scaled = 4 },
  ]
}
