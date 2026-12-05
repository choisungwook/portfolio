variable "package_only_app_py" {
  type        = bool
  default     = false
  description = "Set true to reproduce a packaging mistake: the zip misses pricing.py"
}

locals {
  name    = "tf-order-total"
  src_dir = "${path.module}/../../../lambda/src"
}

data "archive_file" "function" {
  type        = "zip"
  source_dir  = var.package_only_app_py ? null : local.src_dir
  source_file = var.package_only_app_py ? "${local.src_dir}/app.py" : null
  excludes    = var.package_only_app_py ? null : ["__pycache__"]
  output_path = "${path.module}/function.zip"
}

resource "aws_dynamodb_table" "orders" {
  name         = local.name
  billing_mode = "PAY_PER_REQUEST"
  hash_key     = "order_id"

  attribute {
    name = "order_id"
    type = "S"
  }
}

resource "aws_iam_role" "function" {
  name = local.name

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "put_order" {
  name = "put-order"
  role = aws_iam_role.function.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "dynamodb:PutItem"
      Resource = aws_dynamodb_table.orders.arn
    }]
  })
}

resource "aws_lambda_function" "order_total" {
  function_name    = local.name
  role             = aws_iam_role.function.arn
  runtime          = "python3.12"
  handler          = "app.handler"
  filename         = data.archive_file.function.output_path
  source_code_hash = data.archive_file.function.output_base64sha256

  environment {
    variables = {
      TABLE_NAME = aws_dynamodb_table.orders.name
    }
  }

  depends_on = [aws_iam_role_policy.put_order]
}

output "function_name" {
  value = aws_lambda_function.order_total.function_name
}

output "table_name" {
  value = aws_dynamodb_table.orders.name
}
