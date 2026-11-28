output "lab" {
  value = {
    region                = var.aws_region
    cluster               = aws_rds_cluster.database.id
    writer                = aws_rds_cluster_instance.writer.id
    endpoint              = aws_rds_cluster.database.endpoint
    secret_arn            = aws_rds_cluster.database.master_user_secret[0].secret_arn
    database              = aws_rds_cluster.database.database_name
    instance              = aws_instance.app.id
    app_log_group         = aws_cloudwatch_log_group.app.name
    source_cidr           = data.aws_vpc.source.cidr_block
    target_cidr           = var.target_cidr
    target_subnet_group   = aws_db_subnet_group.target.name
    target_security_group = aws_security_group.db_target.id
    source_subnet_group   = aws_db_subnet_group.source.name
    source_vpc            = data.aws_vpc.source.id
    target_vpc            = module.target.vpc_id
    peering               = aws_vpc_peering_connection.target.id
  }
}
