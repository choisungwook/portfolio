variable "emulator_endpoint" {
  type    = string
  default = "https://127.0.0.1:9297"

  validation {
    condition     = can(regex("^https://127[.]0[.]0[.]1:[0-9]+$", var.emulator_endpoint))
    error_message = "Use the HTTPS endpoint on the emulator's local loopback port."
  }
}

provider "aws" {
  region              = "us-west-2"
  allowed_account_ids = ["000000000000"]

  default_tags {
    tags = {
      ManagedBy = "Terraform"
      Project   = "emulator-order-total"
    }
  }

  endpoints {
    dynamodb = var.emulator_endpoint
    iam      = var.emulator_endpoint
    lambda   = var.emulator_endpoint
    sts      = var.emulator_endpoint
  }
}
