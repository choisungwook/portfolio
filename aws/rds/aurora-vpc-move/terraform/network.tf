data "aws_vpc" "source" {
  default = true
}

data "aws_internet_gateway" "source" {
  filter {
    name   = "attachment.vpc-id"
    values = [data.aws_vpc.source.id]
  }
}

data "aws_subnets" "source" {
  filter {
    name   = "vpc-id"
    values = [data.aws_vpc.source.id]
  }

  filter {
    name   = "default-for-az"
    values = ["true"]
  }
}

data "aws_subnet" "source" {
  for_each = toset(data.aws_subnets.source.ids)
  id       = each.value
}

locals {
  source_subnets = {
    for subnet in data.aws_subnet.source : subnet.availability_zone => subnet.id
  }
  azs = slice(sort(keys(local.source_subnets)), 0, 2)
}

module "target" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.0"

  name            = "${var.project_name}-target"
  cidr            = var.target_cidr
  azs             = local.azs
  private_subnets = [for index in range(length(local.azs)) : cidrsubnet(var.target_cidr, 2, index)]

  create_igw                    = false
  enable_nat_gateway            = false
  enable_dns_hostnames          = true
  manage_default_network_acl    = false
  manage_default_route_table    = false
  manage_default_security_group = false
}

resource "aws_subnet" "app" {
  vpc_id            = data.aws_vpc.source.id
  availability_zone = local.azs[0]
  cidr_block        = cidrsubnet(data.aws_vpc.source.cidr_block, 12, var.probe_subnet_index)

  tags = { Name = "${var.project_name}-app" }
}

resource "aws_route_table" "app" {
  vpc_id = data.aws_vpc.source.id
  tags   = { Name = "${var.project_name}-app" }
}

resource "aws_route_table_association" "app" {
  subnet_id      = aws_subnet.app.id
  route_table_id = aws_route_table.app.id
}

resource "aws_route" "app_internet" {
  route_table_id         = aws_route_table.app.id
  destination_cidr_block = "0.0.0.0/0"
  gateway_id             = data.aws_internet_gateway.source.id
}

resource "aws_vpc_peering_connection" "target" {
  vpc_id      = data.aws_vpc.source.id
  peer_vpc_id = module.target.vpc_id
  auto_accept = true
  tags        = { Name = var.project_name }
}

resource "aws_route" "app_to_target" {
  route_table_id            = aws_route_table.app.id
  destination_cidr_block    = var.target_cidr
  vpc_peering_connection_id = aws_vpc_peering_connection.target.id
}

resource "aws_route" "target_to_app" {
  count = length(local.azs)

  route_table_id            = module.target.private_route_table_ids[count.index]
  destination_cidr_block    = aws_subnet.app.cidr_block
  vpc_peering_connection_id = aws_vpc_peering_connection.target.id
}

resource "aws_security_group" "app" {
  name   = "${var.project_name}-app"
  vpc_id = data.aws_vpc.source.id
}

resource "aws_vpc_security_group_egress_rule" "app_https" {
  security_group_id = aws_security_group.app.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}

resource "aws_vpc_security_group_egress_rule" "app_db" {
  for_each = {
    source = data.aws_vpc.source.cidr_block
    target = var.target_cidr
  }

  security_group_id = aws_security_group.app.id
  cidr_ipv4         = each.value
  ip_protocol       = "tcp"
  from_port         = 5432
  to_port           = 5432
}

resource "aws_security_group" "db_source" {
  name   = "${var.project_name}-db-source"
  vpc_id = data.aws_vpc.source.id
}

resource "aws_security_group" "db_target" {
  name   = "${var.project_name}-db-target"
  vpc_id = module.target.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "db_source" {
  security_group_id            = aws_security_group.db_source.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
}

resource "aws_vpc_security_group_ingress_rule" "db_target" {
  security_group_id            = aws_security_group.db_target.id
  referenced_security_group_id = aws_security_group.app.id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432

  depends_on = [aws_vpc_peering_connection.target]
}
