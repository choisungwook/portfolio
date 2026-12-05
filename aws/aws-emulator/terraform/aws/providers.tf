variable "aws_account_id" {
  type = string

  validation {
    condition     = can(regex("^[0-9]{12}$", var.aws_account_id)) && var.aws_account_id != "000000000000"
    error_message = "Specify the 12-digit AWS account ID for this deployment."
  }
}

provider "aws" {
  region              = "ap-northeast-2"
  allowed_account_ids = [var.aws_account_id]

  default_tags {
    tags = {
      ManagedBy = "Terraform"
      Project   = "emulator-ddb-lab"
    }
  }
}
