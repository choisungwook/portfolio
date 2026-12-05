module "workload" {
  source = "../modules/workload"
}

output "table_name" {
  value = module.workload.table_name
}

output "function_name" {
  value = module.workload.function_name
}
