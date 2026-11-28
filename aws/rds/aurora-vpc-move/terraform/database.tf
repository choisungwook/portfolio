data "aws_rds_engine_version" "postgres" {
  engine       = "aurora-postgresql"
  default_only = true
}

resource "aws_db_subnet_group" "source" {
  name       = "${var.project_name}-source"
  subnet_ids = [for az in local.azs : local.source_subnets[az]]
}

resource "aws_db_subnet_group" "target" {
  name       = "${var.project_name}-target"
  subnet_ids = module.target.private_subnets
}

resource "aws_rds_cluster" "database" {
  cluster_identifier          = var.project_name
  engine                      = "aurora-postgresql"
  engine_version              = data.aws_rds_engine_version.postgres.version_actual
  engine_lifecycle_support    = "open-source-rds-extended-support-disabled"
  database_name               = "migration_lab"
  master_username             = "labadmin"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.source.name
  vpc_security_group_ids      = [aws_security_group.db_source.id]
  storage_encrypted           = true
  skip_final_snapshot         = true
  copy_tags_to_snapshot       = true
  backup_retention_period     = 1

  serverlessv2_scaling_configuration {
    min_capacity = 0.5
    max_capacity = 1
  }

  lifecycle {
    ignore_changes = [db_subnet_group_name, vpc_security_group_ids]
  }

  depends_on = [aws_db_subnet_group.target, aws_vpc_security_group_ingress_rule.db_target]
}

resource "aws_rds_cluster_instance" "writer" {
  identifier           = "${var.project_name}-writer"
  cluster_identifier   = aws_rds_cluster.database.id
  engine               = aws_rds_cluster.database.engine
  engine_version       = aws_rds_cluster.database.engine_version
  instance_class       = "db.serverless"
  availability_zone    = local.azs[0]
  db_subnet_group_name = aws_db_subnet_group.source.name
  publicly_accessible  = false

  lifecycle {
    ignore_changes = [db_subnet_group_name]
  }
}
