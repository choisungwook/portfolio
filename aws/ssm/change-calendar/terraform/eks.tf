module "eks" {
  source  = "terraform-aws-modules/eks/aws"
  version = "~> 21.30"

  name               = var.project_name
  kubernetes_version = var.kubernetes_version

  endpoint_public_access                   = true
  enable_cluster_creator_admin_permissions = true

  vpc_id     = data.aws_vpc.default.id
  subnet_ids = data.aws_subnets.default.ids

  addons = {
    vpc-cni        = { before_compute = true }
    kube-proxy     = {}
    coredns        = {}
    metrics-server = {}
  }

  eks_managed_node_groups = {
    default = {
      ami_type       = "AL2023_ARM_64_STANDARD"
      instance_types = [var.node_instance_type]
      min_size       = 3
      max_size       = 3
      desired_size   = 3
    }
  }

  # Lambda role을 Kubernetes group에 매핑한다. 이 group이 할 수 있는 일은 manifests/rbac이 정한다
  access_entries = {
    prescaler = {
      principal_arn     = aws_iam_role.prescale.arn
      kubernetes_groups = [local.prescaler_group]
    }
  }
}
